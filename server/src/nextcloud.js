import { randomUUID } from 'node:crypto';
import { HttpError } from './http.js';

// ---------------------------------------------------------------------------
// Nextcloud over WebDAV + the OCS share API. The service account's credentials
// live only here, on the server — the browser never sees them.
//
// Folder layout is decided by the frontend (src/lib/naming.js buildFolderPath);
// this module just creates whatever path it is given, one segment at a time,
// because WebDAV has no "create the whole path" call.
// ---------------------------------------------------------------------------

/** Largest single request body the API accepts for a file or a chunk. */
export const MAX_PART_BYTES = 16 * 1024 * 1024;

const UPLOAD_ID = /^[a-f0-9-]{36}$/i;
const SHARE_PATH = /^\/(?:index\.php\/)?s\/([A-Za-z0-9]+)\/?$/;

/** One folder or file name. Anything that could climb out of its folder is refused. */
export function cleanSegment(value, what = 'path segment') {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s || s.length > 200 || s === '.' || s === '..' || /[\\/\u0000-\u001f]/.test(s)) {
    throw new HttpError(400, `Invalid ${what}.`);
  }
  return s;
}

export function cleanFolderPath(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) {
    throw new HttpError(400, 'folderPath must be 1 to 8 folder names.');
  }
  return value.map((s) => cleanSegment(s, 'folder name'));
}

const encodePath = (segments) => segments.map(encodeURIComponent).join('/');

/** Accept the site address, or a full WebDAV address copied from Nextcloud's settings. */
export function normaliseBaseUrl(url) {
  return String(url || '')
    .trim()
    .replace(/\/(?:remote\.php|index\.php|ocs)\b.*$/i, '')
    .replace(/\/+$/, '');
}

export function createNextcloud({ url, user, password, root = 'DesignFlow' }) {
  const base = normaliseBaseUrl(url);
  const baseOrigin = new URL(base).host;
  const authorization = `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
  const filesRoot = `${base}/remote.php/dav/files/${encodeURIComponent(user)}`;
  const uploadsRoot = `${base}/remote.php/dav/uploads/${encodeURIComponent(user)}`;
  const rootSegments = String(root).split('/').map((s) => s.trim()).filter(Boolean);

  async function request(method, target, { headers = {}, body } = {}) {
    try {
      return await fetch(target, {
        method,
        body,
        redirect: 'manual',
        headers: { Authorization: authorization, ...headers },
        signal: AbortSignal.timeout(120_000),
      });
    } catch (error) {
      console.error(`[nextcloud] ${method} failed:`, error.message);
      throw new HttpError(502, 'Could not reach the file server. Try again in a moment.');
    }
  }

  function refused(what, res) {
    console.error(`[nextcloud] ${what}: HTTP ${res.status}`);
    return new HttpError(502, `The file server refused ${what} (HTTP ${res.status}).`);
  }

  /** MKCOL each level in turn. 405 means it is already there, which is fine. */
  async function ensureFolders(folderPath) {
    const walked = [];
    for (const segment of [...rootSegments, ...folderPath]) {
      walked.push(segment);
      const res = await request('MKCOL', `${filesRoot}/${encodePath(walked)}`);
      if (res.status !== 201 && res.status !== 405) throw refused('to create the folder', res);
    }
  }

  const destinationOf = (folderPath, fileName) =>
    `${filesRoot}/${encodePath([...rootSegments, ...folderPath, fileName])}`;

  /** A public view link, the same "anyone with the link" access the Drive files had. */
  async function createShare(folderPath, fileName) {
    const path = `/${[...rootSegments, ...folderPath, fileName].join('/')}`;
    const res = await request('POST', `${base}/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json`, {
      headers: {
        'OCS-APIRequest': 'true',
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ path, shareType: '3', permissions: '1' }).toString(),
    });
    if (!res.ok) throw refused('to create the share link', res);
    const data = await res.json().catch(() => null);
    const link = data?.ocs?.data?.url;
    if (!link) throw new HttpError(502, 'The file server did not return a share link.');
    return link;
  }

  return {
    /** A whole file in one request. */
    async putFile(folderPath, fileName, buffer) {
      await ensureFolders(folderPath);
      const res = await request('PUT', destinationOf(folderPath, fileName), {
        headers: { 'Content-Type': 'application/octet-stream' },
        body: buffer,
      });
      if (res.status !== 201 && res.status !== 204) throw refused('the upload', res);
      return { fileUrl: await createShare(folderPath, fileName) };
    },

    /** Open a chunked upload. The returned id belongs to Nextcloud's upload area. */
    async startChunked(folderPath, fileName, size) {
      await ensureFolders(folderPath);
      const uploadId = randomUUID();
      const res = await request('MKCOL', `${uploadsRoot}/${uploadId}`, {
        headers: { Destination: destinationOf(folderPath, fileName), 'OC-Total-Length': String(size) },
      });
      if (res.status !== 201) throw refused('to start the upload', res);
      return { uploadId };
    },

    async putChunk(uploadId, index, buffer) {
      if (!UPLOAD_ID.test(uploadId)) throw new HttpError(400, 'Invalid upload id.');
      if (!Number.isInteger(index) || index < 1 || index > 10000) throw new HttpError(400, 'Invalid chunk number.');
      const res = await request('PUT', `${uploadsRoot}/${uploadId}/${String(index).padStart(5, '0')}`, {
        headers: { 'Content-Type': 'application/octet-stream' },
        body: buffer,
      });
      if (res.status !== 201 && res.status !== 204) throw refused('a chunk', res);
    },

    /** Stitch the chunks into the real file, then share it. */
    async finishChunked(uploadId, folderPath, fileName, size) {
      if (!UPLOAD_ID.test(uploadId)) throw new HttpError(400, 'Invalid upload id.');
      const res = await request('MOVE', `${uploadsRoot}/${uploadId}/.file`, {
        headers: { Destination: destinationOf(folderPath, fileName), 'OC-Total-Length': String(size) },
      });
      if (res.status !== 201 && res.status !== 204) throw refused('to assemble the file', res);
      return { fileUrl: await createShare(folderPath, fileName) };
    },

    /**
     * Open a file by the share link that was stored on its record. Only links
     * on this Nextcloud are honoured, so the API cannot be pointed at any other
     * address.
     */
    async openShare(ref) {
      let link;
      try {
        link = new URL(ref);
      } catch {
        throw new HttpError(400, 'Not a file link.');
      }
      const token = SHARE_PATH.exec(link.pathname)?.[1];
      if (link.host !== baseOrigin || !token) throw new HttpError(400, 'Not a link to this file server.');
      const res = await fetch(`${base}/s/${token}/download`, { redirect: 'manual' }).catch(() => null);
      if (!res) throw new HttpError(502, 'Could not reach the file server. Try again in a moment.');
      if (res.status === 404) throw new HttpError(404, 'That file no longer exists on the file server.');
      if (!res.ok) throw refused('the download', res);
      return res;
    },
  };
}
