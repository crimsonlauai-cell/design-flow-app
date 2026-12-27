import axios from 'axios';
import { StorageProvider } from './StorageProvider';
import { useStore } from '../../store/useStore';
import { checkSession, isLoginRequired, loginAgain } from '../access';

// ---------------------------------------------------------------------------
// ApiProvider — the Design Flow API (server/): state documents in MySQL, files
// in Nextcloud. The browser only ever talks to /designapi on its own site; the
// database and Nextcloud logins stay on the server.
// ---------------------------------------------------------------------------

export const API_BASE = '/designapi';

const http = axios.create({ baseURL: API_BASE, timeout: 30000 });
http.interceptors.response.use(undefined, async (e) => {
  let body = e?.response?.data;
  // A file is fetched as bytes, so its error answer arrives as bytes too.
  if (body instanceof ArrayBuffer || body instanceof Blob) {
    try {
      body = JSON.parse(await new Response(body).text());
      e.response.data = body;
    } catch {
      /* not ours: leave it */
    }
  }
  if (!isLoginRequired(e?.response?.status, body)) throw e;
  await loginAgain();
  return http.request(e.config);
});

/** The API answers {status:'error', message}; surface that, not "Request failed with status code 502". */
function reason(e) {
  // From the proxy in front of the API, not from the API, so it has no message.
  if (e?.response?.status === 413) return 'the file is larger than this server accepts (檔案超過伺服器的上載上限)';
  return e?.response?.data?.message || e?.message || String(e);
}

function bytesToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export class ApiProvider extends StorageProvider {
  constructor() {
    super();
    /** key -> in-flight loadState promise, so duplicates share one request. */
    this._inflight = new Map();
  }

  get name() {
    return 'Design Flow API';
  }

  get isRemote() {
    return true;
  }

  async uploadDocument({ file, base64, fileName, mimeType, folderPath = [], onProgress }) {
    const body = file || new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: mimeType });
    try {
      // Refusing a 130 MB upload after it was sent wastes minutes and can reach
      // the browser as a bare network error, so ask first.
      if (!(await checkSession())) await loginAgain();
      const res = await http.put('/files', body, {
        params: { folder: JSON.stringify(folderPath), name: fileName },
        headers: { 'Content-Type': mimeType || 'application/octet-stream' },
        timeout: 0, // a large drawing set over a slow line can take minutes; progress shows it is alive
        onUploadProgress: (e) => {
          if (e.total) onProgress?.(Math.min(99, Math.round((e.loaded / e.total) * 100)), 1);
        },
      });
      onProgress?.(100, 1);
      return { fileUrl: res.data.fileUrl, fileId: res.data.fileId };
    } catch (e) {
      throw new Error(`Could not upload "${fileName}": ${reason(e)}. Nothing was saved — the file is still staged.`);
    }
  }

  async fetchDocument(ref) {
    try {
      // `ref` is the fileUrl the API handed out: /designapi/files?path=[…]
      const res = await http.get(ref, { baseURL: '', responseType: 'arraybuffer', timeout: 0 });
      const path = JSON.parse(new URL(ref, window.location.origin).searchParams.get('path') || '[]');
      return {
        base64: bytesToBase64(res.data),
        fileName: path[path.length - 1] || 'download',
        mimeType: res.headers['content-type'] || 'application/octet-stream',
      };
    } catch (e) {
      throw new Error(`Could not fetch the file: ${reason(e)}`);
    }
  }

  /**
   * A stored PDF as a Blob, reporting bytes as they arrive (`total` is 0 when
   * the server did not say). Typed as PDF whatever the server answered: the
   * viewer shows it on our own origin, where an HTML file could run scripts.
   */
  async fetchPdfBlob(ref, { onProgress, signal } = {}) {
    try {
      const res = await http.get(ref, {
        baseURL: '',
        responseType: 'blob',
        timeout: 0,
        signal,
        onDownloadProgress: (e) => onProgress?.({ loaded: e.loaded, total: e.total || 0 }),
      });
      return new Blob([res.data], { type: 'application/pdf' });
    } catch (e) {
      throw new Error(`Could not open the file: ${reason(e)}`);
    }
  }

  /**
   * A public read-only Nextcloud link to a stored file — the same link every
   * time for the same file. Design Team only; the API checks the role.
   * @returns {Promise<string>} the URL
   */
  async shareLink(ref, { name, role, title } = {}) {
    if (!String(ref || '').startsWith(`${API_BASE}/files?`)) throw new Error('This file is not stored in Nextcloud');
    const path = JSON.parse(new URL(ref, window.location.origin).searchParams.get('path') || '[]');
    try {
      // `title` is what the recipient sees as the page title (the file's friendly name).
      const res = await http.post('/files/share', { path, by: { name, role }, title });
      return res.data.url;
    } catch (e) {
      throw new Error(`Could not make a share link: ${reason(e)}`);
    }
  }

  async deleteDocument(ref) {
    // Only files this API handed out can be deleted through it.
    if (!String(ref || '').startsWith(`${API_BASE}/files?`)) return;
    const path = new URL(ref, window.location.origin).searchParams.get('path');
    try {
      await http.delete('/files', { params: { path } });
    } catch (e) {
      throw new Error(`Could not delete the file from Nextcloud: ${reason(e)}`);
    }
  }

  async deleteState(key) {
    try {
      await http.delete('/state', { params: { key } });
    } catch (e) {
      throw new Error(`Could not delete (${key}): ${reason(e)}`);
    }
  }

  async saveState(key, stateData) {
    try {
      const author = useStore.getState().currentUser || '';
      const res = await http.put('/state', { key, stateData, author });
      return res.data;
    } catch (e) {
      throw new Error(`Could not save (${key}): ${reason(e)}`);
    }
  }

  async loadStates(keys) {
    const wanted = [...new Set(keys.filter(Boolean))];
    if (!wanted.length) return {};
    try {
      const res = await http.post('/states', { keys: wanted });
      return res.data.states || {};
    } catch (e) {
      throw new Error(`Could not load ${wanted.length} records: ${reason(e)}`);
    }
  }

  async loadState(key) {
    const pending = this._inflight.get(key);
    if (pending) return pending;
    const p = http
      .get('/state', { params: { key } })
      .then((res) => {
        if (res.data.status === 'success') return res.data.stateData ?? null;
        if (res.data.status === 'not_found') return null;
        // Anything else is not an answer. Reading it as "empty" would let the next
        // save write that emptiness over real data.
        throw new Error('unrecognisable response');
      })
      .catch((e) => {
        throw new Error(`Could not load (${key}): ${reason(e)}`);
      })
      .finally(() => this._inflight.delete(key));
    this._inflight.set(key, p);
    return p;
  }
}
