import express from 'express';
import { Readable } from 'node:stream';
import { API_PATH } from './config.js';
import { DmsError } from './nextcloud.js';

// ---------------------------------------------------------------------------
// Routes, all under /designapi. The answers keep the envelope the front end
// already understood from the Apps Script days ({status:'success'|…}), so the
// storage provider is the only front-end file that had to change.
//
//   GET  /designapi/health                    API, MySQL, Nextcloud and language-model reachability
//   GET  /designapi/session                   is this browser signed in?
//   POST /designapi/session  {password}       sign in   ·   DELETE signs out
//   -- everything below needs the session cookie (access.js) --
//   GET  /designapi/state?key=K               one state document
//   POST /designapi/states   {keys:[…]}        many state documents
//   PUT  /designapi/state    {key,stateData}   write one state document
//   PUT  /designapi/files?folder=[…]&name=N   stream a file into Nextcloud
//   GET  /designapi/files?path=[…]            stream a file back out
//   DELETE /designapi/files?path=[…]          delete a file for good (+ empty folders)
//   DELETE /designapi/state?key=K             delete a state document for good
//   GET  /designapi/ai/status                 is the language model there?
//   POST /designapi/ai/generate {prompt, images?, maxTokens?, temperature?}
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

/** Roles allowed to create public share links. Kept in step with src/lib/permissions.js. */
const SHARE_ROLES = ['Design Team', 'System Admin'];

/** Today in Hong Kong as YYYY-MM-DD (toISOString would give the UTC day). */
const hkDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong' }).format(new Date());

export function createApp({ stateStore, dms, access, llm = null, version = '' }) {
  // Fail closed: an API wired up without the password check must not start.
  if (!access) throw new Error('createApp needs access (see access.js)');
  const app = express();
  // The proxy on this machine names the real client; needed to count wrong passwords per address.
  app.set('trust proxy', 'loopback');
  app.disable('x-powered-by');
  const api = express.Router();
  const json = express.json({ limit: '25mb' });

  // Open to all, so the reason for a failure (it can name hosts and accounts)
  // goes to the API log, and to the caller only once signed in.
  api.get('/health', async (req, res) => {
    const detailed = access.isOpen(req);
    const check = async (fn) => {
      try {
        return await fn();
      } catch (e) {
        console.error('[health]', e.message);
        return detailed ? `error: ${e.message}` : 'error (see the API log)';
      }
    };
    const [db, dmsState, llmState] = await Promise.all([
      check(() => stateStore.ping()),
      check(() => dms.ping()),
      llm ? check(() => llm.ping()) : 'not configured',
    ]);
    res.json({ status: 'ok', version, db, dms: dmsState, llm: llmState });
  });

  api.get('/session', (req, res) => res.json({ status: 'success', open: access.isOpen(req) }));
  api.post('/session', express.json({ limit: '2kb' }), access.login);
  api.delete('/session', access.logout);

  api.use(access.guard);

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

  // Deletes are real: the row leaves MySQL, the file leaves Nextcloud. There
  // is no bin and no backup (decision 2026-12-18) — the confirm dialog in the
  // app is the only safeguard.
  api.delete('/state', async (req, res) => {
    const key = String(req.query.key || '');
    if (!key) return res.status(400).json({ status: 'error', message: 'key is required' });
    const deleted = await stateStore.remove(key);
    res.json({ status: 'success', deleted });
  });

  api.delete('/files', async (req, res) => {
    const path = segmentsParam(req.query.path, 'path');
    const result = await dms.remove(path);
    res.json({ status: 'success', ...result });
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

  // A public read-only Nextcloud link to one file. Design Team and Admin
  // only (SCL, 2026-12-21). The role is the one the browser reports — there is
  // no login yet — so this stops mistakes, not a determined user.
  api.post('/files/share', json, async (req, res) => {
    const { path, by, title } = req.body || {};
    const segments = segmentsParam(JSON.stringify(path || []), 'path');
    if (!SHARE_ROLES.includes(by?.role)) {
      return res.status(403).json({ status: 'error', message: 'Only the Design Team can share files' });
    }
    const who = String(by?.name || 'Unknown').slice(0, 60);
    const result = await dms.shareLink(segments, {
      title: String(title || segments[segments.length - 1]).slice(0, 200),
      audit: `Public link made through Design Flow by ${who} (${by.role}) on ${hkDate()}.`,
    });
    return res.json({ status: 'success', ...result });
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

  // --- Language model. The key never leaves the server; the browser only
  // sends the prompt (and, for scanned PDFs, cropped page images).
  api.get('/ai/status', async (_req, res) => {
    if (!llm) return res.json({ available: false, reason: 'not configured' });
    try {
      await llm.ping();
      res.json({ available: true, model: llm.model });
    } catch (e) {
      res.json({ available: false, reason: e.message });
    }
  });

  api.post('/ai/generate', json, async (req, res) => {
    if (!llm) return res.status(503).json({ status: 'error', message: 'No language model is configured on this server' });
    const { prompt, images = [], maxTokens, temperature } = req.body || {};
    if (typeof prompt !== 'string' || !prompt.trim()) {
      return res.status(400).json({ status: 'error', message: 'prompt is required' });
    }
    if (!Array.isArray(images) || images.length > 4 || images.some((i) => typeof i !== 'string')) {
      return res.status(400).json({ status: 'error', message: 'images must be at most 4 base64 strings' });
    }
    const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
    try {
      const text = await llm.generate({
        prompt,
        images,
        maxTokens: clamp(maxTokens, 1, 2048, 256),
        temperature: clamp(temperature, 0, 1.5, 0),
      });
      res.json({ status: 'success', text });
    } catch (e) {
      res.status(502).json({ status: 'error', message: e.message });
    }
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
