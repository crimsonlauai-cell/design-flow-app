// ---------------------------------------------------------------------------
// IT's language model (vLLM serving Qwen) — an OpenAI-compatible endpoint.
// The API key lives only in server/.env: the browser never sees it, so any
// screen that wants the model has to come through this API.
//
// Every AI feature in the app comes through here (POST /designapi/ai/generate):
// summarising incoming material, and reading title blocks / report covers off
// scanned PDFs. One model does both — Qwen3.5-9b reads images as well as text
// (verified 2026-12-18).
// ---------------------------------------------------------------------------

const TIMEOUT_MS = 10_000;
const GENERATE_TIMEOUT_MS = 120_000;

/** base64 without a data: prefix → data URL. JPEG starts /9j/, PNG starts iVBOR. */
const dataUrl = (b64) => `data:${b64.startsWith('/9j/') ? 'image/jpeg' : 'image/png'};base64,${b64}`;

export function createLlm({ baseUrl, model, apiKey }, fetchImpl = fetch) {
  const base = baseUrl.replace(/\/+$/, '');

  return {
    model,

    /** true when the endpoint answers and serves the configured model. */
    async ping() {
      let res;
      try {
        res = await fetchImpl(`${base}/models`, {
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (e) {
        throw new Error(e.name === 'TimeoutError' ? 'no answer in 10 s' : 'unreachable');
      }
      if (res.status === 401 || res.status === 403) throw new Error('API key refused');
      if (!res.ok) throw new Error(`endpoint answered HTTP ${res.status}`);
      const body = await res.json().catch(() => ({}));
      const served = (body.data || []).map((m) => m.id);
      if (!served.includes(model)) throw new Error(`model ${model} not served (has: ${served.join(', ') || 'none'})`);
      return true;
    },

    /**
     * One completion. `images` are base64 PNG/JPEG strings WITHOUT a data: prefix.
     * Returns the reply text.
     */
    async generate({ prompt, images = [], maxTokens = 256, temperature = 0, signal } = {}) {
      const content = images.length
        ? [...images.map((b64) => ({ type: 'image_url', image_url: { url: dataUrl(b64) } })), { type: 'text', text: prompt }]
        : prompt;
      let res;
      try {
        res = await fetchImpl(`${base}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content }],
            max_tokens: maxTokens,
            temperature,
            // Qwen3.5 thinks before answering, and IT's vLLM has no reasoning
            // parser, so the "Thinking Process: …" text lands IN the answer and
            // uses up max_tokens before the real reply starts. Nothing we ask
            // needs reasoning.
            chat_template_kwargs: { enable_thinking: false },
          }),
          signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(GENERATE_TIMEOUT_MS)]) : AbortSignal.timeout(GENERATE_TIMEOUT_MS),
        });
      } catch (e) {
        throw new Error(e.name === 'TimeoutError' ? 'the model did not answer in 120 s' : 'the model is unreachable');
      }
      if (res.status === 401 || res.status === 403) throw new Error('API key refused');
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`the model answered HTTP ${res.status}${body?.message ? `: ${body.message}` : ''}`);
      // Belt and braces: drop any <think> block a template might still emit.
      return String(body.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    },
  };
}
