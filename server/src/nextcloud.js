// ---------------------------------------------------------------------------
// Nextcloud over WebDAV. The Nextcloud login lives here, on the server, and
// never reaches the browser: the browser streams the file to the API, and the
// API streams it on to Nextcloud.
//
// Every path is relative to NEXTCLOUD_ROOT, given as an array of segments, so a
// segment can never smuggle in "/" or ".." and climb out of that folder.
// ---------------------------------------------------------------------------

export class DmsError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

export function checkSegments(segments) {
  if (!Array.isArray(segments) || !segments.length) throw new DmsError('Empty path', 400);
  for (const s of segments) {
    if (typeof s !== 'string' || !s.trim() || s === '.' || s === '..' || /[\\/\0]/.test(s)) {
      throw new DmsError(`Invalid path segment: ${JSON.stringify(s)}`, 400);
    }
  }
  return segments;
}

export function createNextcloud({ url, user, password, root }, fetchImpl = fetch) {
  const auth = `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
  const base = `${url}/remote.php/dav/files/${encodeURIComponent(user)}`;
  const rootSegments = root.split('/').filter(Boolean);
  const davUrl = (segments) =>
    `${base}/${[...rootSegments, ...segments].map(encodeURIComponent).join('/')}`;

  /** Folders already known to exist, so a busy project does not MKCOL every time. */
  const known = new Set();

  async function call(method, segments, init = {}) {
    const res = await fetchImpl(davUrl(segments), {
      method,
      ...init,
      headers: { Authorization: auth, ...(init.headers || {}) },
    });
    if (res.status === 401) throw new DmsError('Nextcloud refused the API login (check server/.env)', 502);
    return res;
  }

  async function ensureFolders(segments) {
    // The root itself is created too, so a fresh account needs no manual setup.
    const all = [];
    for (let i = 0; i <= segments.length; i += 1) all.push(segments.slice(0, i));
    for (const seg of all) {
      const id = seg.join('/');
      if (known.has(id)) continue;
      // eslint-disable-next-line no-await-in-loop
      const res = await call('MKCOL', seg);
      // 201 created; 405 already exists.
      if (res.status !== 201 && res.status !== 405) {
        throw new DmsError(`Nextcloud could not create folder "${id || root}" (HTTP ${res.status})`);
      }
      known.add(id);
    }
  }

  return {
    async ping() {
      const res = await call('PROPFIND', [], { headers: { Depth: '0' } });
      if (res.status === 404) return 'root folder not created yet';
      if (res.status !== 207) throw new DmsError(`Nextcloud answered HTTP ${res.status}`);
      return true;
    },

    /**
     * Stream `body` into folder/name. Refuses to overwrite: an upload that
     * lands on an existing name is a bug in naming, and silently replacing a
     * controlled document is the one thing a DMS must never do.
     */
    async upload(folder, name, body, { contentType, contentLength } = {}) {
      checkSegments(folder);
      checkSegments([name]);
      await ensureFolders(folder);
      const res = await call('PUT', [...folder, name], {
        body,
        duplex: 'half',
        headers: {
          'If-None-Match': '*',
          ...(contentType ? { 'Content-Type': contentType } : {}),
          ...(contentLength ? { 'Content-Length': String(contentLength) } : {}),
        },
      });
      if (res.status === 412) throw new DmsError(`"${name}" already exists in that folder`, 409);
      if (res.status !== 201 && res.status !== 204) {
        throw new DmsError(`Nextcloud did not accept "${name}" (HTTP ${res.status})`);
      }
      return [...folder, name];
    },

    /** @returns {Promise<Response>} the Nextcloud response, body unread. */
    async download(path) {
      checkSegments(path);
      const res = await call('GET', path);
      if (res.status === 404) throw new DmsError('File not found', 404);
      if (!res.ok) throw new DmsError(`Nextcloud answered HTTP ${res.status}`);
      return res;
    },
  };
}
