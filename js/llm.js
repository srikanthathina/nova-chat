// js/llm.js — streaming chat completion client.
// Default provider is Pollinations' free, keyless OpenAI-compatible endpoint
// (CORS enabled, no API key needed). Swap ENDPOINT/MODEL to use any OpenAI-compatible API.

const ENDPOINT = 'https://text.pollinations.ai/openai';
const MODEL = 'openai-fast';

/**
 * Stream a chat completion. Calls onDelta(textChunk) for each token chunk.
 * Throws on HTTP errors, model errors, or abort (err.name === 'AbortError').
 */
export async function streamChat(messages, { signal, onDelta, maxTokens = 500 } = {}) {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      model: MODEL,
      stream: true,
      temperature: 0.35,
      max_tokens: maxTokens,
      messages,
    }),
  });

  if (!res.ok) {
    let detail = '';
    try { detail = (await res.text()).replace(/\s+/g, ' ').slice(0, 200); } catch { /* ignore */ }
    const err = new Error(`Model request failed (${res.status})${detail ? ': ' + detail : ''}`);
    err.status = res.status;
    throw err;
  }

  const type = res.headers.get('content-type') || '';

  // Some gateways answer with a plain JSON completion even when stream=true.
  if (!type.includes('event-stream')) {
    const raw = await res.text();
    let out = '';
    try {
      const j = JSON.parse(raw);
      out = j?.choices?.[0]?.message?.content || '';
      if (!out && j?.error) throw new Error(j.error.message || 'Model error');
    } catch (e) {
      if (e && /Model error/.test(e.message)) throw e;
      out = raw;
    }
    if (out) onDelta?.(out);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        let j;
        try { j = JSON.parse(data); } catch { continue; }
        if (j.error) throw new Error(j.error.message || 'Model error');
        const delta = j?.choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta) onDelta?.(delta);
      }
    }
  } finally {
    try { reader.releaseLock(); } catch { /* ignore */ }
  }
}
