// ---------------------------------------------------------------------------
// Summarise an incoming design material into the one short phrase the Design
// Change page wants, using the LOCAL model. Nothing leaves the machine.
//
// The browser talks to Ollama directly — it serves permissive CORS on
// 127.0.0.1, so no sidecar process is needed.
//
// WHERE Ollama lives is configurable, because a browser on an https:// origin
// cannot reach http://127.0.0.1 at all — the request is blocked before it is
// sent. A deployed build therefore needs a tunnelled https endpoint pointing
// back at the same machine. Resolution order:
//
//   1. localStorage 'designflow.aiEndpoint'  — per-browser override, no rebuild
//   2. VITE_AI_ENDPOINT                      — set per deployment at build time
//   3. http://127.0.0.1:11434                — local development
//
// This is a SEPARATE knob from VITE_GAS_API_URL. Pointing the app at a remote
// model does not, and must not, also point it at the real Drive and Sheet.
// ---------------------------------------------------------------------------

const DEFAULT_OLLAMA = 'http://127.0.0.1:11434';

function endpoint() {
  try {
    const override = localStorage.getItem('designflow.aiEndpoint');
    if (override) return override.replace(/\/$/, '');
  } catch {
    // Private mode with storage disabled — fall through to the build-time value.
  }
  return (import.meta.env.VITE_AI_ENDPOINT || DEFAULT_OLLAMA).replace(/\/$/, '');
}

const MODEL = 'gemma4:12b';

/** How much of a document to send. Enough to characterise it, small enough to stay fast. */
const MAX_CHARS = 6000;

export async function modelAvailable() {
  try {
    const r = await fetch(`${endpoint()}/api/tags`, { signal: AbortSignal.timeout(3000) });
    const d = await r.json();
    return (d.models || []).some((m) => m.name === MODEL);
  } catch {
    return false;
  }
}

function buildPrompt({ text, fileName, provider, channel, receivedDate, remark }) {
  const context = [
    `File name: ${fileName}`,
    provider && `Received from: ${provider}`,
    channel && `Received via: ${channel}`,
    receivedDate && `Received on: ${receivedDate}`,
    remark && `Remark logged by the engineer: ${remark}`,
  ]
    .filter(Boolean)
    .join('\n');

  return `You are helping a Hong Kong foundation engineering team fill in the "Description of Change" column of a Design Quality Plan.

That column says, in a few words, WHAT this incoming material is and WHY it caused the design submission to be made.

CONTEXT ABOUT THE MATERIAL
${context}

CONTENT OF THE MATERIAL
"""
${text.slice(0, MAX_CHARS)}
"""

Write ONE short phrase, 3 to 10 words, in the clipped register an engineer would write on a form.
Good examples of the register:
  Change in Col/Wall Layout & Loading Schedule
  New col/wall layout & loading
  Change Sheet Pile to Pipe Pile Scheme
  Change Final Excavation Levels
  Revised architectural layout issued by consultant

Rules:
- Name the actual subject of the document, not its file type.
- No full sentence, no trailing full stop, no quotation marks.
- If the content does not say what changed, describe what the document IS.
- Reply with the phrase ONLY — no preamble, no explanation.`;
}

/**
 * @returns {Promise<string>} the short phrase
 */
export async function summariseMaterial(input, { signal } = {}) {
  const res = await fetch(`${endpoint()}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      prompt: buildPrompt(input),
      stream: false,
      // This model reasons before answering; left on, a short answer budget is
      // spent entirely on hidden thinking and the reply comes back EMPTY
      // (done_reason "length"). The task needs no reasoning, so switch it off.
      think: false,
      options: { num_ctx: 8192, num_predict: 80, temperature: 0.2 },
    }),
    signal,
  });
  const data = await res.json();
  if (data.error) throw new Error(data.error);

  return String(data.response || '')
    .replace(/<\/?think>[\s\S]*?<\/think>/gi, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .pop()
    ?.replace(/^["'\-–•\s]+|["'.\s]+$/g, '')
    .slice(0, 120) || '';
}
