import axios from 'axios';
import { StorageProvider } from './StorageProvider';
import { isDirectUploadConfigured, resumableUpload } from './driveDirect';

// ---------------------------------------------------------------------------
// GoogleDriveProvider — dev backend via a Google Apps Script Web App.
// Uses the proven patterns from the legacy project: text/plain POST to dodge
// the CORS preflight, base64 up, base64-blob down, and getOrCreateFolder path
// building on the GAS side.
// ---------------------------------------------------------------------------

// POST as text/plain so the browser skips the OPTIONS preflight GAS can't answer.
function postGAS(url, data, timeout, onUploadProgress) {
  return axios.post(url, JSON.stringify(data), {
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    ...(timeout ? { timeout } : {}),
    ...(onUploadProgress ? { onUploadProgress } : {}),
  });
}


// ---------------------------------------------------------------------------
// Apps Script stalls. Measured against the live deployment: 15 state reads gave
// 6 outright failures, and the failures were not refusals — the request simply
// hung for 35 to 55 seconds before erroring. A retry then succeeded every time
// (8/8, zero permanent failures).
//
// So the fix is not "try harder", it is "do not wait for a request that has
// already lost": cut it off, try again. That turns a 40-second failure into an
// ~11-second success, and a 40% failure rate into none.
// ---------------------------------------------------------------------------

/**
 * Successful calls usually land in 2-3s. After 12s a call has probably hung, so
 * a fresh one is started alongside it — but the original is NOT abandoned, and
 * has until READ_DEADLINE to come good. A healthy read has been measured at
 * 39s during a slow spell.
 */
const HEDGE_EVERY = 12000;
/**
 * Five, not three. Measured within one second on the live script: one read
 * returned 200 in 11.2s while another 404'd after 42.4s. Failures hit
 * individual requests rather than the endpoint, and a late one can still fail
 * at 42s — so three attempts spread over 24s left too much of the window
 * uncovered.
 */
const HEDGE_TRIES = 5;
const READ_DEADLINE = 60000;
const CALL_TIMEOUT = 12000;
/**
 * Upload timeout, scaled to the payload. Measured against the live script:
 * 500KB took 4.1s and 2MB took 6.4s, so a flat 60s meant a stalled request
 * kept the user waiting a full minute — three times over — before admitting
 * defeat. Failing sooner and retrying sooner is strictly better, because a
 * stalled Apps Script call does not recover.
 */
const uploadTimeout = (base64) => 20000 + Math.ceil(base64.length / (1024 * 1024)) * 10000;

/**
 * Apps Script uploads do not fail one request at a time — they go out for
 * MINUTES and then come back. Measured within one session: every size from
 * 11 bytes to 13MB failing in a burst, then the identical 3-level real path
 * succeeding in 3 seconds once the window passed.
 *
 * Three attempts over four seconds could not survive that, which is why a file
 * had to be picked again and again. The retry now rides out roughly three
 * minutes, backing off as it goes, and reports each wait so the user can see it
 * is still working rather than frozen.
 */
const UPLOAD_ATTEMPTS = 7;
const UPLOAD_BACKOFF = [2000, 5000, 10000, 20000, 40000, 60000];
const ATTEMPTS = 3;

/** Wait between upload attempts, counting down so the UI can show it. */
async function waitBeforeRetry(attempt, onProgress) {
  const ms = UPLOAD_BACKOFF[Math.min(attempt - 1, UPLOAD_BACKOFF.length - 1)];
  const until = Date.now() + ms;
  while (Date.now() < until) {
    onProgress?.(0, attempt + 1, Math.ceil((until - Date.now()) / 1000));
    // eslint-disable-next-line no-await-in-loop
    await new Promise((r) => setTimeout(r, 500));
  }
}

/**
 * Run `fn` again every HEDGE_EVERY ms without cancelling the earlier calls, and
 * settle on the first one that answers. Reads are idempotent, so an extra
 * in-flight GET costs nothing but a request.
 */
async function hedge(fn, label, tries = HEDGE_TRIES) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let live = 0;
    let started = 0;
    let last;
    let timer;

    const finish = (fnc, v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fnc(v);
    };

    const start = () => {
      started += 1;
      live += 1;
      fn()
        .then((v) => finish(resolve, v))
        .catch((e) => {
          last = e;
          live -= 1;
          // Everything launched has now failed and there is nothing left to
          // launch: this is a real failure, not just slowness.
          if (started >= tries && live === 0) {
            finish(reject, new Error(`${label} failed after ${started} attempts: ${last?.message || last}`));
          }
        });
      if (started < tries) timer = setTimeout(start, HEDGE_EVERY);
    };

    start();
  });
}

async function withRetry(label, fn) {
  let last;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      // Back off a little so a struggling script is not hammered.
      if (attempt < ATTEMPTS) await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
  throw new Error(`${label} failed after ${ATTEMPTS} attempts: ${last?.message || last}`);
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = (e) => resolve(String(e.target.result).split(',')[1]);
    r.onerror = () => reject(r.error || new Error('File read failed'));
    r.readAsDataURL(file);
  });
}

export class GoogleDriveProvider extends StorageProvider {
  constructor({ apiUrl, rootFolderId }) {
    super();
    this.apiUrl = apiUrl;
    this.rootFolderId = rootFolderId || '';
    /** key -> in-flight loadState promise, so duplicates share one request. */
    this._inflight = new Map();
  }

  get name() {
    return 'Google Drive';
  }

  get isRemote() {
    return true;
  }

  /**
   * Uploads stall the same way reads do — a probe returned 404 after 30 seconds
   * — and losing an upload is far more annoying than losing a read, because the
   * file has to be picked again. So this retries too.
   *
   * The retry is deliberately narrow: only when the request never produced a
   * usable response. If Apps Script answered and SAID it failed, that is an
   * answer, and repeating it would just create a second copy of the file.
   */
  async uploadDocument({ file, base64, fileName, mimeType, folderPath = [], onProgress }) {
    // Preferred route: the browser talks to Drive itself, in chunks. No
    // base64, no whole file in memory, no single giant request for Apps Script
    // to drop — which is the whole reason large uploads never worked.
    // Say which pipe carried the file. The two fail in completely different
    // ways, and working that out from the symptoms alone has already cost an
    // evening.
    console.info(
      `[upload] ${fileName} -> ${
        isDirectUploadConfigured() && file ? 'DIRECT to Drive' : 'Apps Script (legacy)'
      }`
    );

    if (isDirectUploadConfigured() && file) {
      // Apps Script resolves the folder, not the browser. The browser's
      // `drive.file` scope only sees files it created itself, so it cannot find
      // the existing project tree and would duplicate it on every upload. This
      // call is small metadata work — it is the file BODY that Apps Script
      // cannot carry.
      const { folderId } = await withRetry('resolveFolder', async () => {
        const res = await postGAS(this.apiUrl, {
          action: 'resolveFolder',
          rootFolderId: this.rootFolderId,
          folderPath,
        });
        if (res.data?.status === 'success') return res.data;
        throw new Error(res.data?.message || 'Could not resolve the Drive folder.');
      });
      if (!folderId) throw new Error('Could not resolve the Drive folder for this upload.');

      const { fileId } = await resumableUpload({
        file,
        name: fileName,
        parentId: folderId,
        onProgress: (pct) => onProgress?.(pct, 1, 0, 'uploading'),
      });

      // The file now belongs to whoever uploaded it. Ask the script to make it
      // link-viewable so everyone else can open it, exactly as before. A
      // failure here is not worth losing the upload over.
      try {
        const shared = (await postGAS(this.apiUrl, { action: 'shareFile', fileId }))?.data;
        if (shared?.fileUrl) return { fileId, fileUrl: shared.fileUrl };
      } catch {
        /* the file is uploaded; sharing can be fixed in Drive */
      }
      return { fileId, fileUrl: `https://drive.google.com/file/d/${fileId}/view` };
    }

    // Fallback: the original Apps Script pipe, kept for deployments with no
    // OAuth client configured. It still has to encode the file in full.
    if (!base64) base64 = await fileToBase64(file);
    const payload = {
      type: 'upload',
      rootFolderId: this.rootFolderId,
      folderPath, // GAS getOrCreateFolder walks this under the root
      fileName,
      mimeType,
      fileBase64: base64,
    };

    let transport;
    for (let attempt = 1; attempt <= UPLOAD_ATTEMPTS; attempt += 1) {
      let res;
      try {
        res = await postGAS(this.apiUrl, payload, uploadTimeout(base64), (e) => {
          // Real bytes on the wire, not a guess. Each retry restarts at 0,
          // which is honest — the previous attempt sent nothing usable.
          if (e.total) onProgress?.(Math.min(99, Math.round((e.loaded / e.total) * 100)), attempt);
        });
      } catch (e) {
        transport = e;
        if (attempt < UPLOAD_ATTEMPTS) {
          await waitBeforeRetry(attempt, onProgress);
          continue;
        }
        break;
      }
      if (res.data?.status === 'success' && res.data.fileUrl) {
        return { fileUrl: res.data.fileUrl, fileId: res.data.fileId };
      }
      // `connected` is doGet's ping reply. Getting it back from a POST means
      // Apps Script served the request as a GET — the body never arrived, so
      // doPost never ran and nothing was written. Measured on a 13MB upload:
      // HTTP 200, {"status":"connected"}, after 207 seconds. Reporting that as
      // "Drive rejected your file" was wrong twice over: Drive never saw it,
      // and it is precisely the case that SHOULD be retried.
      const bodyLost = res.data?.status === 'connected';

      // Only a recognisable envelope counts as an answer. A stalling script
      // eventually returns something that is not our JSON at all — an HTML
      // error page — and treating that as "Drive refused this" stopped the
      // retry on what was really a transport failure.
      if (bodyLost || !res.data || typeof res.data.status !== 'string') {
        transport = new Error(
          bodyLost
            ? 'Apps Script dropped the request body (answered as if it were a GET)'
            : 'Apps Script returned an unrecognisable response'
        );
        if (attempt < UPLOAD_ATTEMPTS) {
          await waitBeforeRetry(attempt, onProgress);
          continue;
        }
        break;
      }
      // A real answer that says no. Report it as-is and stop.
      throw new Error(
        res.data.message ||
          `Google Drive rejected "${fileName}". Nothing was saved — try again.`
      );
    }
    throw new Error(
      `Google Drive did not accept "${fileName}" after ${UPLOAD_ATTEMPTS} attempts over about three ` +
        `minutes (${transport?.message || 'no response'}). Apps Script goes out for minutes at a time; ` +
        `nothing was saved and the file is still staged, so press Save again in a little while.`
    );
  }

  async fetchDocument(ref) {
    // ref may be a full Drive URL or a bare id.
    const idMatch = ref.match(/\/d\/([a-zA-Z0-9_-]+)/);
    const fileId = idMatch ? idMatch[1] : ref;
    const res = await axios.get(this.apiUrl, { params: { action: 'getFile', fileId } });
    if (res.data?.status === 'success') {
      return {
        base64: res.data.base64Content,
        fileName: res.data.fileName,
        mimeType: res.data.mimeType,
      };
    }
    throw new Error(res.data?.message || 'Drive fetch failed');
  }

  async saveState(key, stateData) {
    // Hedged like reads. Writes are usually the wrong thing to duplicate, but
    // this one is not an increment or an append — it overwrites the whole
    // document under `key` with the same payload, so a second copy landing
    // changes nothing. Given that a request can 404 after 42 seconds, refusing
    // to hedge here just means losing the user's work instead.
    return hedge(
      async () => {
        const res = await postGAS(this.apiUrl, { action: 'saveState', key, stateData });
        if (res.data?.status === 'success') return res.data;
        throw new Error(res.data?.message || 'saveState failed');
      },
      `saveState ${key}`
    );
  }

  /**
   * Read many keys in ONE request.
   *
   * The board asks for a document per submission, and every extra request is
   * both a queue slot on a script that answers in seconds and another
   * independent chance of drawing one of its error pages. Returns a map; a key
   * the script does not know about is absent, which callers read as empty.
   *
   * Anything already in flight or resolved singly is left alone — this is an
   * addition to loadState, not a replacement.
   */
  /** One request per key — the old behaviour, kept as the fallback. */
  async _loadStatesOneByOne(keys) {
    const out = {};
    await Promise.all(
      keys.map(async (k) => {
        const v = await this.loadState(k);
        if (v != null) out[k] = v;
      })
    );
    return out;
  }

  async loadStates(keys) {
    const wanted = [...new Set(keys.filter(Boolean))];
    if (!wanted.length) return {};

    // If the deployed script predates this action, fall back to reading the keys
    // one at a time. Without this, deploying the front end before redeploying
    // Apps Script would turn every board into "Not loaded" — the two are
    // deployed by different people, at different moments, by hand.
    if (this._noBatch) return this._loadStatesOneByOne(wanted);

    return hedge(async () => {
      const res = await postGAS(this.apiUrl, { action: 'getStates', keys: wanted });
      if (res.data?.status === 'success' && res.data.states) return res.data.states;
      if (/unknown post action/i.test(res.data?.message || '')) {
        this._noBatch = true;
        return this._loadStatesOneByOne(wanted);
      }
      // Same rule as the single read: only `success` is an answer. `connected`
      // is doGet's ping and an unrecognisable body is an error page, and
      // treating either as "all of these are empty" is how live projects got
      // reported as blank.
      throw new Error(
        res.data?.status === 'connected'
          ? 'Apps Script answered a batch read with its ping response'
          : 'Apps Script returned an unrecognisable response to a batch read'
      );
    }, `loadStates (${wanted.length} keys)`);
  }

  async loadState(key) {
    // Two components asking for the same document at the same moment — which is
    // what an audit page does on mount — should cost ONE round trip, not two.
    const pending = this._inflight.get(key);
    if (pending) return pending;

    // HEDGED, not retried. Both failure modes are real and they want opposite
    // things: a hung request never answers, so waiting on it is wasted time —
    // but a merely SLOW script does answer, and 39s has been measured on a read
    // that was perfectly healthy. Abandoning it at 12s reported a live project
    // as unloadable.
    //
    // So a fresh attempt starts every 12s while the earlier ones stay running,
    // and the first real answer wins. Fast recovery from a hang, and patience
    // with a slow script, without having to guess which one is happening.
    const attempt = async () => {
      const res = await axios.get(this.apiUrl, {
        params: { action: 'getState', key },
        timeout: READ_DEADLINE,
      });
      if (res.data?.status === 'success') return res.data.stateData ?? null;
      // The script knows this key and says there is nothing under it. That is
      // an answer, and an empty project is the correct reading of it.
      if (res.data?.status === 'not_found') return null;
      // Anything else is NOT an answer. `connected` is doGet's ping, returned
      // when Apps Script is confused about the request; an unrecognisable body
      // is usually an HTML error page. Returning null for these was the bug
      // that made a live project look empty — and worse, marked it as
      // successfully loaded, so the next write could save that emptiness over
      // real data.
      throw new Error(
        res.data?.status === 'connected'
          ? 'Apps Script answered a state read with its ping response'
          : 'Apps Script returned an unrecognisable response to a state read'
      );
    };

    const p = hedge(attempt, `loadState ${key}`).finally(() => this._inflight.delete(key));

    this._inflight.set(key, p);
    return p;
  }
}
