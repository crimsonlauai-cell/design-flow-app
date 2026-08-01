// ---------------------------------------------------------------------------
// Summarise an incoming design material into the one short phrase the Design
// Change page wants, using the LOCAL model. Nothing leaves the machine.
//
// The browser talks to Ollama directly — it serves permissive CORS on
// 127.0.0.1, so no sidecar process is needed.
//
// Endpoint resolution and the raw call live in lib/localModel.js, shared with
// the drawing title-block reader.
// ---------------------------------------------------------------------------

import { generate } from './localModel';

export { modelAvailable } from './localModel';

/** How much of a document to send. Enough to characterise it, small enough to stay fast. */
const MAX_CHARS = 6000;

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
  const response = await generate({
    prompt: buildPrompt(input),
    options: { num_predict: 80, temperature: 0.2 },
    signal,
  });

  return String(response)
    .replace(/<\/?think>[\s\S]*?<\/think>/gi, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .pop()
    ?.replace(/^["'\-–•\s]+|["'.\s]+$/g, '')
    .slice(0, 120) || '';
}
