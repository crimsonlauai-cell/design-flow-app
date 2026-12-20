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

    /**
     * Delete one file for good, then remove each parent folder the delete left
     * empty, walking up — so deleting the last file of a submission also takes
     * away its Stage folder and its "Package Submission" folder. The root is
     * never removed. A file that is already gone counts as deleted.
     * @returns {Promise<{deleted:boolean, prunedFolders:string[]}>}
     */
    async remove(path) {
      checkSegments(path);
      const res = await call('DELETE', path);
      if (res.status !== 204 && res.status !== 200 && res.status !== 404) {
        throw new DmsError(`Nextcloud could not delete "${path[path.length - 1]}" (HTTP ${res.status})`);
      }
      const prunedFolders = [];
      for (let depth = path.length - 1; depth >= 1; depth -= 1) {
        const folder = path.slice(0, depth);
        // eslint-disable-next-line no-await-in-loop
        const list = await call('PROPFIND', folder, { headers: { Depth: '1' } });
        if (list.status === 404) continue; // already gone; keep walking up
        if (list.status !== 207) break;
        // eslint-disable-next-line no-await-in-loop
        const xml = await list.text();
        const entries = (xml.match(/<d:response>/gi) || []).length;
        if (entries > 1) break; // the folder itself plus at least one child
        // eslint-disable-next-line no-await-in-loop
        const del = await call('DELETE', folder);
        if (del.status !== 204 && del.status !== 200) break;
        const id = folder.join('/');
        // Forget it (and anything under it), or the next upload would skip MKCOL.
        for (const k of [...known]) if (k === id || k.startsWith(`${id}/`)) known.delete(k);
        prunedFolders.push(id);
      }
      return { deleted: res.status !== 404, prunedFolders };
    },

    /**
     * The public, read-only link to one file (SCL, 2026-12-21): no password,
     * no expiry. One link per file — an existing public link is handed back
     * rather than a second one made, so everyone who copies the link of a file
     * shares the same URL. Deleting the file kills the link.
     *
     * `title` becomes the link's label, which Nextcloud shows the RECIPIENT
     * as the page title — so it is the file's friendly name, nothing else.
     * `audit` (who shared it, when) is written as a comment on the file when
     * a NEW link is made: comments are seen only by users signed in to the
     * account, never on the public page. (A first build put the audit line in
     * the label and the recipient saw it — 2026-12-21.)
     * @returns {Promise<{url:string, created:boolean}>}
     */
    async shareLink(path, { title, audit } = {}) {
      checkSegments(path);
      const ocs = `${url}/ocs/v2.php/apps/files_sharing/api/v1/shares`;
      const filePath = `/${[...rootSegments, ...path].join('/')}`;
      const headers = { Authorization: auth, 'OCS-APIRequest': 'true', Accept: 'application/json' };
      const read = async (res) => {
        if (res.status === 401) throw new DmsError('Nextcloud refused the API login (check server/.env)', 502);
        const body = await res.json().catch(() => null);
        const code = body?.ocs?.meta?.statuscode;
        if (res.status === 404 || code === 404) throw new DmsError('File not found', 404);
        if (!res.ok || (code && code !== 200 && code !== 100)) {
          throw new DmsError(`Nextcloud could not share the file (${body?.ocs?.meta?.message || `HTTP ${res.status}`})`);
        }
        return body.ocs.data;
      };

      const existing = await read(
        await fetchImpl(`${ocs}?format=json&path=${encodeURIComponent(filePath)}`, { headers })
      );
      const link = (Array.isArray(existing) ? existing : []).find((s) => Number(s.share_type) === 3 && s.url);
      if (link) return { url: link.url, created: false };

      const made = await read(
        await fetchImpl(`${ocs}?format=json`, {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            path: filePath,
            shareType: '3', // public link
            permissions: '1', // read only
            ...(title ? { label: String(title).slice(0, 250) } : {}),
          }),
        })
      );
      if (!made?.url) throw new DmsError('Nextcloud made the share but returned no link');
      if (audit) await this.comment(path, audit).catch(() => {}); // the link stands even if the note fails
      return { url: made.url, created: true };
    },

    /** Leave a comment on a file, visible only to signed-in users of the account. */
    async comment(path, message) {
      checkSegments(path);
      const prop = await call('PROPFIND', path, {
        headers: { Depth: '0', 'Content-Type': 'application/xml' },
        body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/></d:prop></d:propfind>',
      });
      const fileId = (await prop.text()).match(/<oc:fileid>(\d+)<\/oc:fileid>/)?.[1];
      if (!fileId) throw new DmsError('Could not find the file id for the comment');
      const res = await fetchImpl(`${url}/remote.php/dav/comments/files/${fileId}`, {
        method: 'POST',
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ actorType: 'users', verb: 'comment', message: String(message).slice(0, 1000) }),
      });
      if (res.status !== 201) throw new DmsError(`Nextcloud did not take the comment (HTTP ${res.status})`);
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
