// ---------------------------------------------------------------------------
// Uploading straight from the browser to Google Drive, bypassing Apps Script.
//
// WHY this exists. The Apps Script route reads the whole file into memory,
// base64s it (+33%), and POSTs it in ONE request. Measured on the live
// deployment, that route goes out for MINUTES at a time — an 11-byte file
// failed in the same window a 3-level real path succeeded in 3 seconds — and a
// 500MB report would become a 660MB string in a single request no Apps Script
// will take. See the upload-pipe-limits note.
//
// This route instead streams the File object itself in chunks through Drive's
// RESUMABLE upload protocol:
//
//   1. POST …/upload/drive/v3/files?uploadType=resumable  -> a session URI
//   2. PUT the file in chunks to that URI, each with a Content-Range header
//   3. Drive replies 308 while it wants more, 200/201 when it has the lot
//
// Nothing is held in memory but the current chunk, progress is the real byte
// count, and an interrupted upload can resume rather than start again.
// ---------------------------------------------------------------------------

const GIS_SRC = 'https://accounts.google.com/gsi/client';
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true';
const FILES_URL = 'https://www.googleapis.com/drive/v3/files';

// Drive requires every chunk except the last to be a multiple of 256KB.
const CHUNK = 8 * 1024 * 1024;

/**
 * `drive.file` is per-file access: this app can only touch what it creates or
 * the user hands it. That is the right amount of power for an upload tool —
 * asking colleagues to grant access to their whole Drive to file a drawing
 * would be disproportionate.
 */
const SCOPE = 'https://www.googleapis.com/auth/drive.file';

export const clientId = () => import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
export const isDirectUploadConfigured = () => !!clientId();

let gisPromise = null;
function loadGIS() {
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve();
    const el = document.createElement('script');
    el.src = GIS_SRC;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error('Could not load Google sign-in. Check the network.'));
    document.head.appendChild(el);
  });
  return gisPromise;
}

let token = null; // { value, expiresAt }
let pendingToken = null;

/**
 * An access token, asking the user to authorise only when there isn't a live
 * one. Kept in memory only — a token in localStorage is a token that outlives
 * the tab that earned it.
 */
export async function getAccessToken({ interactive = true } = {}) {
  if (token && token.expiresAt - 60_000 > Date.now()) return token.value;
  if (pendingToken) return pendingToken;

  await loadGIS();
  pendingToken = new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId(),
      scope: SCOPE,
      callback: (res) => {
        pendingToken = null;
        if (res.error) return reject(new Error(res.error_description || res.error));
        token = { value: res.access_token, expiresAt: Date.now() + res.expires_in * 1000 };
        resolve(token.value);
      },
      error_callback: (err) => {
        pendingToken = null;
        // The usual cause is the browser refusing the popup because too long
        // passed since the click — a browser only allows one for a few seconds
        // after a real user action. Say what to do rather than the raw message.
        const raw = err?.message || '';
        reject(
          new Error(
            /popup/i.test(raw)
              ? 'Google could not open its sign-in window. Press Save again — and if it still will not open, allow pop-ups for this site. · Google 授權視窗無法開啟，請再按一次 Save；若仍無法開啟，請允許本網站的彈出式視窗。'
              : raw || 'Google sign-in was dismissed.'
          )
        );
      },
    });
    // '' reuses an existing grant silently; 'consent' forces the dialog.
    client.requestAccessToken({ prompt: interactive ? '' : 'none' });
  });
  return pendingToken;
}

/** Is there a usable token already? Lets the UI ask for one up front. */
export function hasAccess() {
  return !!token && token.expiresAt - 60_000 > Date.now();
}

export function forgetToken() {
  token = null;
}

async function driveFetch(url, init, tries = 3) {
  let last;
  for (let i = 1; i <= tries; i += 1) {
    const access = await getAccessToken();
    const res = await fetch(url, {
      ...init,
      headers: { ...(init.headers || {}), Authorization: `Bearer ${access}` },
    });
    if (res.status === 401) {
      // Token went stale mid-flight; drop it and let the next pass re-ask.
      forgetToken();
      last = new Error('Google authorisation expired');
      continue;
    }
    if (res.ok) return res;
    last = new Error(`Drive said ${res.status}: ${(await res.text()).slice(0, 200)}`);
    if (res.status < 500) break; // 4xx is an answer, not a hiccup
    await new Promise((r) => setTimeout(r, 1000 * i));
  }
  throw last;
}

/** Find a folder by name under a parent, creating it if it is not there. */
export async function findOrCreateFolder(parentId, name) {
  const q = [
    `name = '${name.replace(/'/g, "\\'")}'`,
    "mimeType = 'application/vnd.google-apps.folder'",
    `'${parentId}' in parents`,
    'trashed = false',
  ].join(' and ');
  const res = await driveFetch(
    `${FILES_URL}?q=${encodeURIComponent(q)}&fields=files(id,name)&supportsAllDrives=true`,
    { method: 'GET' }
  );
  const found = (await res.json()).files?.[0];
  if (found) return found.id;

  const made = await driveFetch(`${FILES_URL}?supportsAllDrives=true`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
    }),
  });
  return (await made.json()).id;
}

/** Walk (and create) a folder path under a root, returning the deepest id. */
export async function resolveFolderPath(rootId, folderPath = []) {
  let id = rootId;
  for (const segment of folderPath) {
    if (!segment) continue;
    // eslint-disable-next-line no-await-in-loop
    id = await findOrCreateFolder(id, String(segment));
  }
  return id;
}

/**
 * Upload a File in chunks. `onProgress(percent)` reports bytes actually
 * acknowledged by Drive, not bytes handed to the browser.
 */
export async function resumableUpload({ file, name, parentId, onProgress, signal }) {
  const access = await getAccessToken();

  const start = await fetch(UPLOAD_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${access}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': file.type || 'application/octet-stream',
      'X-Upload-Content-Length': String(file.size),
    },
    body: JSON.stringify({ name, parents: [parentId] }),
    signal,
  });
  if (!start.ok) {
    throw new Error(`Drive would not start the upload (${start.status}): ${(await start.text()).slice(0, 200)}`);
  }
  const session = start.headers.get('Location');
  if (!session) throw new Error('Drive did not return an upload session.');

  const done = async (res) => {
    onProgress?.(100);
    const info = await res.json();
    return { fileId: info.id, fileUrl: `https://drive.google.com/file/d/${info.id}/view` };
  };

  // An empty file still has to be finalised, and the chunk loop below would
  // never run for one — `bytes */0` is how Drive is told "that is all of it".
  // A zero-byte attachment is a perfectly ordinary thing for someone to upload,
  // and it was failing with a baffling message about Drive not confirming.
  if (file.size === 0) {
    const res = await fetch(session, {
      method: 'PUT',
      headers: { 'Content-Range': 'bytes */0' },
      signal,
    });
    if (res.ok) return done(res);
    throw new Error(`Drive would not accept the empty file (${res.status}).`);
  }

  let offset = 0;
  while (offset < file.size) {
    const end = Math.min(offset + CHUNK, file.size);
    const chunk = file.slice(offset, end);

    // eslint-disable-next-line no-await-in-loop
    const res = await fetch(session, {
      method: 'PUT',
      headers: {
        'Content-Range': `bytes ${offset}-${end - 1}/${file.size}`,
      },
      body: chunk,
      signal,
    });

    if (res.status === 308) {
      // Drive states how much it kept; trust that over our own count.
      const range = res.headers.get('Range');
      offset = range ? Number(range.split('-')[1]) + 1 : end;
      onProgress?.(Math.min(99, Math.round((offset / file.size) * 100)));
      continue;
    }
    if (res.ok) return done(res);
    throw new Error(`Chunk upload failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  }

  // Every byte has been sent and acknowledged, but the last reply was a 308
  // rather than the final 200 — Drive has the file and has not yet said so.
  // Asking for the session's status with an empty `bytes */size` PUT settles
  // it. Treating this as a failure meant discarding a complete upload.
  const confirm = await fetch(session, {
    method: 'PUT',
    headers: { 'Content-Range': `bytes */${file.size}` },
    signal,
  });
  if (confirm.ok) return done(confirm);
  throw new Error(
    `Upload ended without Drive confirming the file (status ${confirm.status}).`
  );
}
