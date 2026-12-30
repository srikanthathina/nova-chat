// js/llm.js — streaming chat completion client.
// Default provider is Pollinations (free, keyless, 30 replies/day).
// If the user saves a free Groq API key (14,400/day), use Groq instead.

const POLLINATIONS_ENDPOINT = 'https://text.pollinations.ai/openai';
const POLLINATIONS_MODEL = 'openai-fast';

const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'llama-3.1-8b-instant';

function getKey() {
  try { return (typeof localStorage !== 'undefined' && localStorage.getItem('nova.groqKey')) || ''; }
  catch { return ''; }
}

async function runStream(endpoint, model, messages, { signal, onDelta, maxTokens, key }) {
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers['Authorization'] = `Bearer ${key}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model,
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

export async function streamChat(messages, { signal, onDelta, maxTokens = 300 } = {}) {
  const key = getKey();
  if (key) {
    try {
      await runStream(GROQ_ENDPOINT, GROQ_MODEL, messages, { signal, onDelta, maxTokens, key });
      return;
    } catch (err) {
      // Fall back to Pollinations on auth/rate errors.
      if (err?.status !== 401 && err?.status !== 429) throw err;
    }
  }
  await runStream(POLLINATIONS_ENDPOINT, POLLINATIONS_MODEL, messages, { signal, onDelta, maxTokens, key: '' });
}
