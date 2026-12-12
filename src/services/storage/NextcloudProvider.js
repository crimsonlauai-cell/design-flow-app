import axios from 'axios';
import { GoogleDriveProvider } from './GoogleDriveProvider';
import { apiUrl, authHeaders } from '../../lib/api';

// ---------------------------------------------------------------------------
// NextcloudProvider — files go to Nextcloud through the Design Flow API, which
// holds the Nextcloud credentials. State documents are untouched: they still
// use the Apps Script backend, so this class extends the Drive provider and
// overrides only the two file methods.
//
// Files already stored in Google Drive keep working. A stored reference is the
// link its record was saved with, so anything pointing at Drive is read the old
// way and everything else is read from Nextcloud.
// ---------------------------------------------------------------------------

/** Big enough to be efficient, small enough to fit under any proxy's body limit. */
const CHUNK = 8 * 1024 * 1024;
const ATTEMPTS = 4;
const BACKOFF = [1500, 4000, 10000];

/** Anything that is not a link, or is a Google link, was stored by the Drive provider. */
function isDriveRef(ref) {
  try {
    const host = new URL(ref).hostname.toLowerCase();
    return host === 'google.com' || host.endsWith('.google.com') || host.endsWith('.googleusercontent.com');
  } catch {
    return true; // a bare Drive file id, or a local-mode id
  }
}

function messageOf(error) {
  return error?.response?.data?.error || error?.message || 'Upload failed.';
}

/** A 4xx is an answer (refused, read-only, bad name); only a dropped or 5xx request is worth repeating. */
const transient = (error) => !error.response || error.response.status >= 500;

async function withRetry(fn, onWait) {
  let last;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      return await fn(attempt);
    } catch (error) {
      last = error;
      if (!transient(error) || attempt === ATTEMPTS) break;
      const secs = Math.round(BACKOFF[Math.min(attempt - 1, BACKOFF.length - 1)] / 1000);
      onWait?.(attempt + 1, secs);
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => setTimeout(r, secs * 1000));
    }
  }
  throw new Error(messageOf(last));
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = (e) => resolve(String(e.target.result).split(',')[1] || '');
    r.onerror = () => reject(r.error || new Error('File read failed'));
    r.readAsDataURL(blob);
  });
}

function fileNameFrom(disposition, fallback) {
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition || '');
  if (star) {
    try {
      return decodeURIComponent(star[1]);
    } catch {
      /* fall through */
    }
  }
  return /filename="?([^";]+)"?/i.exec(disposition || '')?.[1] || fallback;
}

export class NextcloudProvider extends GoogleDriveProvider {
  get name() {
    return 'Nextcloud';
  }

  // Nextcloud needs no Google sign-in and has no Apps Script size ceiling.
  get needsGoogleSignIn() {
    return false;
  }

  get limitsUploadSize() {
    return false;
  }

  async uploadDocument({ file, fileName, folderPath = [], onProgress }) {
    if (!file) throw new Error('No file to upload.');
    console.info(`[upload] ${fileName} -> Nextcloud (${file.size <= CHUNK ? 'one request' : 'chunked'})`);
    const headers = () => authHeaders();
    const wait = (attempt, secs) => onProgress?.(0, attempt, secs);

    if (file.size <= CHUNK) {
      const { fileUrl } = await withRetry(async (attempt) => {
        const res = await axios.put(
          apiUrl(`/files/upload?folder=${encodeURIComponent(JSON.stringify(folderPath))}&name=${encodeURIComponent(fileName)}`),
          file,
          {
            headers: { ...headers(), 'Content-Type': 'application/octet-stream' },
            onUploadProgress: (e) => e.total && onProgress?.(Math.min(99, Math.round((e.loaded / e.total) * 100)), attempt),
          }
        );
        return res.data;
      }, wait);
      onProgress?.(100, 1);
      return { fileUrl, fileId: fileUrl };
    }

    const json = { ...headers(), 'Content-Type': 'application/json' };
    const meta = { folderPath, fileName, size: file.size };
    const { uploadId } = await withRetry(() => axios.post(apiUrl('/files/chunked'), meta, { headers: json }).then((r) => r.data), wait);

    const chunks = Math.ceil(file.size / CHUNK);
    for (let n = 1; n <= chunks; n += 1) {
      const start = (n - 1) * CHUNK;
      const part = file.slice(start, Math.min(file.size, start + CHUNK));
      // Progress counts bytes Nextcloud has confirmed, plus the part in flight.
      // eslint-disable-next-line no-await-in-loop
      await withRetry(
        (attempt) =>
          axios.put(apiUrl(`/files/chunked/${uploadId}/${n}`), part, {
            headers: { ...headers(), 'Content-Type': 'application/octet-stream' },
            onUploadProgress: (e) =>
              onProgress?.(Math.min(99, Math.round(((start + (e.loaded || 0)) / file.size) * 100)), attempt),
          }),
        wait
      );
    }

    const { fileUrl } = await withRetry(
      () => axios.post(apiUrl(`/files/chunked/${uploadId}/finish`), meta, { headers: json }).then((r) => r.data),
      wait
    );
    onProgress?.(100, 1);
    return { fileUrl, fileId: fileUrl };
  }

  /** The file as a Blob plus its name, straight from the API. */
  async _download(ref, fallbackName) {
    const res = await axios.get(apiUrl('/files/download'), {
      params: { ref },
      headers: authHeaders(),
      responseType: 'blob',
    });
    return { blob: res.data, fileName: fileNameFrom(res.headers['content-disposition'], fallbackName) };
  }

  async fetchDocument(ref) {
    if (isDriveRef(ref)) return super.fetchDocument(ref);
    try {
      const { blob, fileName } = await this._download(ref, 'download');
      return { base64: await blobToBase64(blob), fileName, mimeType: blob.type || 'application/octet-stream' };
    } catch (error) {
      throw new Error(error?.response?.status === 404 ? 'That file no longer exists on the file server.' : messageOf(error));
    }
  }

  /** Save to disk without the base64 detour, which matters for reports of hundreds of MB. */
  async saveDocument(ref, fallbackName) {
    if (isDriveRef(ref)) return false;
    const { blob, fileName } = await this._download(ref, fallbackName || 'download');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return true;
  }
}
