import express from 'express';
import { Readable } from 'node:stream';
import { API_PATH } from './config.js';
import { DmsError } from './nextcloud.js';

// ---------------------------------------------------------------------------
// Routes, all under /designapi. The answers keep the envelope the front end
// already understood from the Apps Script days ({status:'success'|…}), so the
// storage provider is the only front-end file that had to change.
//
//   GET  /designapi/health                    API, MySQL and Nextcloud reachability
//   GET  /designapi/state?key=K               one state document
//   POST /designapi/states   {keys:[…]}        many state documents
//   PUT  /designapi/state    {key,stateData}   write one state document
//   PUT  /designapi/files?folder=[…]&name=N   stream a file into Nextcloud
//   GET  /designapi/files?path=[…]            stream a file back out
// ---------------------------------------------------------------------------

const MAX_KEYS = 500;

/** Path params travel as a JSON array of segments: unambiguous, no escaping games. */
function segmentsParam(value, label) {
  let parsed;
  try {
    parsed = JSON.parse(String(value ?? ''));
  } catch {
    throw new DmsError(`${label} must be a JSON array of folder names`, 400);
  }
  if (!Array.isArray(parsed)) throw new DmsError(`${label} must be a JSON array of folder names`, 400);
  return parsed;
}

export const fileUrlFor = (path) => `${API_PATH}/files?path=${encodeURIComponent(JSON.stringify(path))}`;

export function createApp({ stateStore, dms, version = '' }) {
  const app = express();
  app.disable('x-powered-by');
  const api = express.Router();
  const json = express.json({ limit: '25mb' });

  api.get('/health', async (_req, res) => {
    const check = async (fn) => {
      try {
        return await fn();
      } catch (e) {
        return `error: ${e.message}`;
      }
    };
    const [db, dmsState] = await Promise.all([check(() => stateStore.ping()), check(() => dms.ping())]);
    res.json({ status: 'ok', version, db, dms: dmsState });
  });

  api.get('/state', async (req, res) => {
    const key = String(req.query.key || '');
    if (!key) return res.status(400).json({ status: 'error', message: 'key is required' });
    const stateData = await stateStore.get(key);
    if (stateData == null) return res.json({ status: 'not_found' });
    res.json({ status: 'success', stateData });
  });

  api.post('/states', json, async (req, res) => {
    const keys = [...new Set((req.body?.keys || []).filter((k) => typeof k === 'string' && k))];
    if (keys.length > MAX_KEYS) {
      return res.status(400).json({ status: 'error', message: `At most ${MAX_KEYS} keys per request` });
    }
    res.json({ status: 'success', states: await stateStore.getMany(keys) });
  });

  api.put('/state', json, async (req, res) => {
    const { key, stateData, author } = req.body || {};
    if (typeof key !== 'string' || !key) {
      return res.status(400).json({ status: 'error', message: 'key is required' });
    }
    if (stateData === undefined) {
      return res.status(400).json({ status: 'error', message: 'stateData is required' });
    }
    await stateStore.put(key, stateData, typeof author === 'string' ? author.slice(0, 120) : null);
    res.json({ status: 'success' });
  });

  // The body is the raw file, streamed straight through — never held in memory.
  api.put('/files', async (req, res) => {
    const folder = segmentsParam(req.query.folder, 'folder');
    const name = String(req.query.name || '');
    const path = await dms.upload(folder, name, req, {
      contentType: req.get('content-type'),
      contentLength: req.get('content-length'),
    });
    res.status(201).json({ status: 'success', fileId: JSON.stringify(path), fileUrl: fileUrlFor(path) });
  });

  api.get('/files', async (req, res) => {
    const path = segmentsParam(req.query.path, 'path');
    const upstream = await dms.download(path);
    const name = path[path.length - 1];
    res.set('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
    const len = upstream.headers.get('content-length');
    if (len) res.set('Content-Length', len);
    // inline: a PDF opens in the browser tab, as the Drive links used to.
    res.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(name)}`);
    Readable.fromWeb(upstream.body).pipe(res);
  });

  app.use(API_PATH, api);

  app.use((_req, res) => res.status(404).json({ status: 'error', message: 'Not found' }));

  // Express 5 forwards rejected promises here.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error('[api]', err);
    res.status(status).json({ status: 'error', message: status >= 500 && !(err instanceof DmsError) ? 'Server error' : err.message });
  });

  return app;
}
