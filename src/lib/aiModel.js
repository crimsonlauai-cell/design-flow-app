// ---------------------------------------------------------------------------
// The one place that knows how to reach the language model. All three callers
// use it: summarising incoming materials (lib/summarise.js), reading title
// blocks off scanned drawings (lib/drawingExtract.js) and reading scanned report
// covers (lib/reportCover.js).
//
// The model is IT's Qwen3.5-9b (vLLM), and the browser never talks to it: it
// asks our own API (/designapi/ai/…), which holds the key in server/.env. There
// is deliberately no browser-side endpoint setting any more — the earlier
// design pointed the browser at Ollama on one person's PC, which colleagues on
// 用家體驗場 could never reach (decision 2026-12-17).
// ---------------------------------------------------------------------------

import { isLoginRequired, loginAgain } from '../services/access';

const AI_PATH = '/designapi/ai';

/** One call to the API; if the session has ended, waits for the password and asks again. */
async function ask(path, init) {
  const res = await fetch(`${AI_PATH}${path}`, init());
  const data = await res.json().catch(() => ({}));
  if (!isLoginRequired(res.status, data)) return { res, data };
  await loginAgain();
  return ask(path, init);
}

/** Shown in the UI as the model's name. */
export const MODEL_LABEL = 'Qwen (IT)';

let statusCache = null; // { at, available }
const STATUS_TTL_MS = 30_000;

/** True when the API answers and its model is up. Cached briefly: a read of 40 pages asks once. */
export async function modelAvailable() {
  if (statusCache && Date.now() - statusCache.at < STATUS_TTL_MS) return statusCache.available;
  let available = false;
  try {
    const { res, data } = await ask('/status', () => ({ signal: AbortSignal.timeout(15_000) }));
    available = res.ok && data.available === true;
  } catch {
    available = false;
  }
  statusCache = { at: Date.now(), available };
  return available;
}

/**
 * One completion. `images` are base64 PNG/JPEG strings WITHOUT the data: prefix.
 * `options.num_predict` / `options.temperature` keep the names the callers were
 * written with; they map to the API's maxTokens / temperature.
 * @returns {Promise<string>} the reply text
 */
export async function generate({ prompt, images, options = {}, signal } = {}) {
  const { res, data } = await ask('/generate', () => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt,
      ...(images?.length ? { images } : {}),
      maxTokens: options.num_predict ?? 256,
      temperature: options.temperature ?? 0,
    }),
    signal,
  }));
  if (!res.ok || data.status !== 'success') {
    statusCache = null; // re-check next time rather than trusting a stale "up"
    throw new Error(data.message || `The AI request failed (HTTP ${res.status})`);
  }
  return String(data.text || '');
}

/** Pull the first JSON object out of a reply that may be fenced or chatty. */
export function parseJson(text) {
  let t = String(text || '').trim();
  if (t.includes('```')) {
    t = t.split('```')[1] || '';
    if (t.toLowerCase().startsWith('json')) t = t.slice(4);
  }
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(t.slice(a, b + 1));
  } catch {
    return null;
  }
}
