import express, { Router } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { HttpError } from '../http.js';
import { READ_ONLY_ROLE } from '../roles.js';
import { MAX_PART_BYTES, cleanFolderPath, cleanSegment } from '../nextcloud.js';

// File storage on Nextcloud. The browser sends bytes here and this API relays
// them, so the Nextcloud credentials never leave the server. Small files go up
// in one request; large ones go up in chunks that Nextcloud stitches together,
// which also keeps every request under any proxy's body-size limit.

const raw = express.raw({ type: () => true, limit: MAX_PART_BYTES });
const bodyOf = (req) => (Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));

function sizeOf(value) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new HttpError(400, 'Invalid file size.');
  return n;
}

export function fileRoutes({ nextcloud }) {
  const r = Router();

  r.use('/files', (req, res, next) => {
    if (!nextcloud) throw new HttpError(503, 'File storage is not configured on this server.');
    if (req.method !== 'GET' && req.user.role === READ_ONLY_ROLE) throw new HttpError(403, 'Your role is read-only.');
    next();
  });

  // One request: ?folder=<JSON array of folder names>&name=<file name>
  r.put('/files/upload', raw, async (req, res) => {
    let folder;
    try {
      folder = JSON.parse(String(req.query.folder || ''));
    } catch {
      throw new HttpError(400, 'folder must be a JSON array.');
    }
    const folderPath = cleanFolderPath(folder);
    const fileName = cleanSegment(req.query.name, 'file name');
    res.json(await nextcloud.putFile(folderPath, fileName, bodyOf(req)));
  });

  r.post('/files/chunked', async (req, res) => {
    const { folderPath, fileName, size } = req.body || {};
    res.json(await nextcloud.startChunked(cleanFolderPath(folderPath), cleanSegment(fileName, 'file name'), sizeOf(size)));
  });

  r.put('/files/chunked/:id/:n', raw, async (req, res) => {
    await nextcloud.putChunk(req.params.id, Number(req.params.n), bodyOf(req));
    res.json({ ok: true });
  });

  r.post('/files/chunked/:id/finish', async (req, res) => {
    const { folderPath, fileName, size } = req.body || {};
    res.json(
      await nextcloud.finishChunked(req.params.id, cleanFolderPath(folderPath), cleanSegment(fileName, 'file name'), sizeOf(size))
    );
  });

  // Streams a stored file back, by the share link on its record.
  r.get('/files/download', async (req, res) => {
    const upstream = await nextcloud.openShare(String(req.query.ref || ''));
    for (const h of ['content-type', 'content-length', 'content-disposition']) {
      const v = upstream.headers.get(h);
      if (v) res.set(h, v);
    }
    await pipeline(Readable.fromWeb(upstream.body), res);
  });

  return r;
}
