// js/web.js — live web search + page reading, all from the browser.
// Free and keyless:
//   • Bing results       → https://r.jina.ai (CORS-aware reader proxy)
//   • Page content       → https://r.jina.ai/<url> (clean markdown text)
//   • DuckDuckGo Instant Answer API (CORS: *)
//   • Wikipedia search + REST summary (CORS: *)
// Works in any modern browser and in Node 18+ (for smoke tests).

const JINA = 'https://r.jina.ai/';

const STOP_WORDS = new Set([
  'the','a','an','is','are','was','were','be','been','being','to','of','in','on','at','for','with','by','from','as','it','its','this','that','these','those','what','who','whom','which','when','where','why','how','do','does','did','can','could','should','would','will','shall','may','might','must','i','you','he','she','we','they','me','him','her','us','them','my','your','his','our','their','and','or','but','if','then','than','so','such','no','not','only','just','also','very','too','about','into','over','after','before','between','through','during','without','under','around','among','up','down','out','off','any','all','some','each','every','both','few','more','most','other','another','same','own','here','there','now','then','once','again','further','once','please','explain','simple','simply','terms','tell','know',
  'won','win','wins','winning','how','what','who','when','where','why','which',
]);

function abortError() {
  try { return new DOMException('Aborted', 'AbortError'); } catch { const e = new Error('Aborted'); e.name = 'AbortError'; return e; }
}
function throwIfAborted(signal) { if (signal && signal.aborted) throw abortError(); }

export function domainOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

/** GET a URL as text with a hard timeout that also follows an external AbortSignal. */
async function fetchText(url, { timeout = 10000, signal } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    const body = await res.text();
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return body;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/* ---------------- Bing (via r.jina.ai) ---------------- */

function decodeBingUrl(href) {
  let h = String(href || '').replace(/&amp;/g, '&').trim();
  try {
    const u = new URL(h, 'https://www.bing.com');
    const p = u.searchParams.get('u');
    if (p && p.startsWith('a1')) {
      const b64 = p.slice(2).replace(/-/g, '+').replace(/_/g, '/');
      const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      const out = new TextDecoder().decode(bytes);
      if (/^https?:\/\//.test(out)) return out;
    }
    if (p && /^https?:\/\//.test(p)) return p;
  } catch { /* fall through */ }
  return /^https?:\/\//.test(h) ? h : '';
}

function cleanTitle(t) {
  return String(t || '')
    .replace(/\*\*|__/g, '')
    .replace(/\\([\\`*_{}\[\]()#+\-.!])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Parse Bing results from r.jina.ai markdown output. */
export function parseBingMarkdown(md) {
  const lines = String(md || '').split('\n');
  const results = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*(?:\d+\.\s+)?##\s+\[(.+?)\]\((.+?)\)\s*$/);
    if (!m) continue;
    const title = cleanTitle(m[1]);
    const url = decodeBingUrl(m[2]);
    if (!title || !url) continue;
    let snippet = '';
    for (let j = i + 1; j < lines.length && j < i + 9; j++) {
      const s = lines[j].trim();
      if (!s) continue;
      if (/^(?:\d+\.\s+)?##\s+\[/.test(s)) break;
      if (/^\d+\.\s+\[/.test(s)) break;
      snippet = s
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\*\*|__/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (snippet) break;
    }
    results.push({ title, url, snippet });
  }
  return results;
}

async function searchBing(query, signal) {
  const target = `https://www.bing.com/search?q=${encodeURIComponent(query)}&cc=US&setlang=en&count=10`;
  const md = await fetchText(JINA + target, { timeout: 11000, signal });
  const results = parseBingMarkdown(md);
  if (!results.length) throw new Error('No search results');
  return results.slice(0, 3);
}

/* ---------------- DuckDuckGo Instant Answer ---------------- */

async function searchDuckDuckGo(query, signal) {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
  const data = JSON.parse(await fetchText(url, { timeout: 2000, signal }));
  const out = [];
  if (data?.AbstractText) {
    out.push({
      title: data.Heading || 'DuckDuckGo',
      url: data.AbstractURL || `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
      snippet: String(data.AbstractText),
      content: String(data.AbstractText),
    });
  }
  return out;
}

/* ---------------- Wikipedia ---------------- */

async function searchWikipedia(query, signal) {
  const api = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&origin=*&srlimit=2`;
  const data = JSON.parse(await fetchText(api, { timeout: 2000, signal }));
  const hits = (data?.query?.search || []).slice(0, 2);
  const out = [];
  await Promise.allSettled(hits.map(async (h) => {
    const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(String(h.title).replace(/ /g, '_'))}`;
    try {
      const sum = JSON.parse(await fetchText(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(String(h.title).replace(/ /g, '_'))}`, { timeout: 2000, signal }));
      const extract = sum?.extract || '';
      out.push({
        title: sum?.title || h.title,
        url: sum?.content_urls?.desktop?.page || pageUrl,
        snippet: extract ? extract.slice(0, 320) : String(h.snippet || '').replace(/<[^>]+>/g, ''),
        content: extract,
      });
    } catch {
      out.push({ title: h.title, url: pageUrl, snippet: String(h.snippet || '').replace(/<[^>]+>/g, '') });
    }
  }));
  return out;
}

/* ---------------- Page reading (via r.jina.ai) ---------------- */

function cleanPageText(raw) {
  let text = String(raw || '');
  const idx = text.indexOf('Markdown Content:');
  if (idx >= 0) text = text.slice(idx + 'Markdown Content:'.length);
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[|>#*_`~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function readPage(url, signal) {
  if (/\.(pdf|zip|rar|7z|png|jpe?g|gif|webp|svg|mp4|mp3|wav|exe|dmg)(\?|#|$)/i.test(url)) {
    throw new Error('Unsupported page type');
  }
  const raw = await fetchText(JINA + url, { timeout: 2000, signal });
  const text = cleanPageText(raw);
  if (text.length < 60) throw new Error('Empty page');
  return text.slice(0, 2600);
}

/* ---------------- Query rewriting ---------------- */

/** Rewrite a natural-language question into concise search keywords.
 *  Uses the free Pollinations LLM (4s timeout); falls back to a heuristic. */
export async function rewriteQuery(query, { signal } = {}) {
  const q = String(query || '').replace(/\s+/g, ' ').trim();
  if (!q) return q;
  // Heuristic rewrite: drop question/filler words, keep substantive terms.
  // (LLM rewriting was removed: Pollinations serves one request at a time per
  // network, so an extra call here would block the answer stream.)
  const tokens = q.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter((t) => t && t.length > 2 && !STOP_WORDS.has(t));
  const seen = new Set();
  const out = [];
  for (const t of tokens) { if (seen.has(t)) continue; seen.add(t); out.push(t); }
  const r = out.join(' ');
  return r || q;
}

/* ---------------- Orchestrator ---------------- */

/**
 * Search the web for a query, read the top pages, and return numbered sources.
 * @param {string} query
 * @param {{signal?: AbortSignal, onProgress?: (phase: 'searching'|'reading', count?: number) => void}} opts
 * @returns {Promise<Array<{title:string,url:string,snippet:string,content:string}>>}
 */
const _cache = new Map();
export async function webSearch(query, { signal, onProgress } = {}) {
  const original = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!original) return [];
  const cached = _cache.get(original);
  if (cached && Date.now() - cached.t < 300000) return cached.v.map((s) => ({ ...s }));
  onProgress?.('searching');
  const rewritten = await rewriteQuery(original, { signal });
  const q = (rewritten || original).slice(0, 300);

  // Fast path: DuckDuckGo is quick. Use it alone if it has an answer.
  let out = [];
  const seen = new Set();
  const add = (r) => {
    if (!r || !r.url || !/^https?:\/\//.test(r.url)) return;
    let key;
    try { key = new URL(r.url); } catch { return; }
    const k = (key.hostname.replace(/^www\./, '') + key.pathname.replace(/\/+$/, '')).toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push(r);
  };
  try {
    const ddg = await searchDuckDuckGo(q, signal);
    ddg.forEach(add);
  } catch { /* fall through */ }
  throwIfAborted(signal);
  // Fall back to Wikipedia only if DuckDuckGo returned nothing.
  if (!out.length) {
    try {
      const wiki = await searchWikipedia(q, signal);
      wiki.forEach(add);
    } catch { /* ignore */ }
  }

  let sources = out.slice(0, 2);
  if (!sources.length) return [];

  // Skip full-page reads for speed; snippets/extracts are enough.
  const toRead = [];
  if (toRead.length) {
    onProgress?.('reading', toRead.length);
    const reads = await Promise.allSettled(toRead.map((s) => readPage(s.url, signal)));
    reads.forEach((r, i) => {
      if (r.status === 'fulfilled' && r.value) toRead[i].content = r.value;
    });
  }
  throwIfAborted(signal);

  sources = sources.map((s) => ({
    title: s.title || domainOf(s.url) || 'Source',
    url: s.url,
    snippet: (s.snippet || '').replace(/\s+/g, ' ').trim(),
    content: (s.content || '').replace(/\s+/g, ' ').trim(),
  }));
  if (_cache.size > 50) _cache.delete(_cache.keys().next().value);
  _cache.set(original, { t: Date.now(), v: sources.map((s) => ({ ...s })) });
  return sources;
}

/** Format sources into a numbered context block for the model. */
export function buildSourcesBlock(sources) {
  return (sources || [])
    .map((s, i) => {
      const body = (s.content || s.snippet || '').replace(/\s+/g, ' ').trim().slice(0, 300);
      return `[${i + 1}] ${s.title} — ${s.url}\n${body}`;
    })
    .join('\n\n');
}
