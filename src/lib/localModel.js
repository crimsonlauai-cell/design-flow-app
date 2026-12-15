// ---------------------------------------------------------------------------
// The one place that knows where the local model lives and how to call it.
// Both callers use it: summarising incoming materials (lib/summarise.js) and
// reading title blocks off scanned drawings (lib/drawingExtract.js).
//
// WHERE it lives is configurable, because a browser on an https:// origin
// cannot reach http://127.0.0.1 at all — the request is blocked before it is
// sent. A deployed build therefore needs a tunnelled https endpoint pointing
// back at the machine running Ollama. Resolution order:
//
//   1. localStorage 'designflow.aiEndpoint'  — per-browser override, no rebuild
//   2. VITE_AI_ENDPOINT                      — set per deployment at build time
//   3. http://127.0.0.1:11434                — local development
//
// This is a SEPARATE knob from the storage backend. Pointing the app at a remote
// model does not, and must not, also point it at the real Drive and Sheet.
// ---------------------------------------------------------------------------

const DEFAULT_ENDPOINT = 'http://127.0.0.1:11434';

export const MODEL = 'gemma4:12b';

export function endpoint() {
  try {
    const override = localStorage.getItem('designflow.aiEndpoint');
    if (override) return override.replace(/\/$/, '');
  } catch {
    // Private mode with storage disabled — fall through to the build-time value.
  }
  return (import.meta.env.VITE_AI_ENDPOINT || DEFAULT_ENDPOINT).replace(/\/$/, '');
}

export async function modelAvailable() {
  try {
    const r = await fetch(`${endpoint()}/api/tags`, { signal: AbortSignal.timeout(3000) });
    const d = await r.json();
    return (d.models || []).some((m) => m.name === MODEL);
  } catch {
    return false;
  }
}

/**
 * One completion. `images` are base64 PNG/JPEG strings WITHOUT the data: prefix.
 * @returns {Promise<string>} the raw response text
 */
export async function generate({ prompt, images, options = {}, signal } = {}) {
  const res = await fetch(`${endpoint()}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      prompt,
      ...(images?.length ? { images } : {}),
      stream: false,
      // This model reasons before answering; left on, a short answer budget is
      // spent entirely on hidden thinking and the reply comes back EMPTY
      // (done_reason "length"). None of our tasks need reasoning.
      think: false,
      options: { num_ctx: 8192, temperature: 0, ...options },
    }),
    signal,
  });
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return String(data.response || '');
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
