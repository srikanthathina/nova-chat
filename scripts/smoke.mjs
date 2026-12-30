// scripts/smoke.mjs — quick end-to-end check of the web search + streaming pipeline.
// Run: node scripts/smoke.mjs "your question"

import { webSearch, buildSourcesBlock } from '../js/web.js';
import { streamChat } from '../js/llm.js';
import { renderMarkdown } from '../js/markdown.js';

const q = process.argv[2] || 'Who won the 2022 FIFA World Cup final and how?';
const t0 = Date.now();

console.log('Q:', q);
const sources = await webSearch(q, { onProgress: (p, n) => console.log('  progress:', p, n ?? '') });
console.log(`Search took ${Date.now() - t0} ms, ${sources.length} sources`);
for (const [i, s] of sources.entries()) {
  console.log(`  [${i + 1}] ${s.title} — ${s.url} (content ${s.content.length} chars, snippet ${s.snippet.length} chars)`);
}
if (!sources.length) process.exitCode = 1;

const messages = [
  { role: 'system', content: 'You are Nova, an accurate AI assistant. Cite web sources with [1], [2]. Be concise.' },
  { role: 'user', content: `Web search results:\n\n${buildSourcesBlock(sources)}\n\n---\nUser question: ${q}` },
];

let answer = '';
let first = 0;
const t1 = Date.now();
await streamChat(messages, {
  onDelta(c) {
    if (!first) { first = Date.now() - t1; console.log(`Time to first token: ${first} ms`); }
    answer += c;
  },
});
console.log(`Stream done in ${Date.now() - t1} ms\n`);
console.log('ANSWER:\n' + answer);
console.log('\nCitations used:', [...new Set(answer.match(/\[(\d+)\]/g) || [])].join(' ') || '(none)');

const html = renderMarkdown(answer, { sources });
console.log('\nRendered HTML length:', html.length, '| cite chips:', (html.match(/class="cite"/g) || []).length);
