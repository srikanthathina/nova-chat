// js/markdown.js — small, dependency-free, XSS-safe Markdown → HTML renderer.
// Supports: fenced code blocks (with copy button), headings, lists, blockquotes,
// tables, hr, links, bold/italic/strikethrough, inline code, bare URLs,
// and inline numeric citations like [1] that link to the sources list.

const HTML_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => HTML_ESC[c]);
}

function safeHref(url) {
  try {
    const u = new URL(String(url).replace(/&amp;/g, '&'));
    if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:') return escapeHtml(String(url));
  } catch { /* invalid */ }
  return '#';
}

function renderInline(raw, sources) {
  const out = [];
  const parts = String(raw ?? '').split(/(`+[^`]+`+)/g);
  for (const part of parts) {
    const cm = part.match(/^(`+)([\s\S]+?)\1$/);
    if (cm) {
      out.push(`<code>${escapeHtml(cm[2].replace(/^ | $/g, ''))}</code>`);
      continue;
    }
    let s = escapeHtml(part);

    // Markdown links [text](url)
    s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (m, text, url) =>
      `<a href="${safeHref(url)}" target="_blank" rel="noopener noreferrer">${text}</a>`);

    // Numeric citations [1], [2] → source chips (only when a source exists)
    if (sources && sources.length) {
      s = s.replace(/\[(\d{1,2})\]/g, (m, n) => {
        const idx = Number(n);
        const src = sources[idx - 1];
        if (!src || !src.url) return m;
        return `<a class="cite" href="${safeHref(src.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(src.title || src.url)}">${idx}</a>`;
      });
    }

    // Emphasis
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s).,!?:;])/g, '$1<em>$2</em>');
    s = s.replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,!?:;])/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');

    // Bare URLs
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (m, pre, url) =>
      `${pre}<a href="${safeHref(url)}" target="_blank" rel="noopener noreferrer">${url}</a>`);

    out.push(s);
  }
  return out.join('');
}

const RE_HR = /^\s{0,3}([-*_])\s*(?:\1\s*){2,}$/;
const RE_FENCE_OPEN = /^\s*```\s*([\w.+#-]*)\s*$/;
const RE_FENCE_CLOSE = /^\s*```\s*$/;
const RE_HEADING = /^\s{0,3}(#{1,4})\s+(.+?)\s*#*\s*$/;
const RE_BQ = /^\s{0,3}>\s?/;
const RE_UL = /^\s{0,3}[-*+]\s+(.*)$/;
const RE_OL = /^\s{0,3}\d{1,3}[.)]\s+(.*)$/;
const RE_TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/;

function isTableStart(lines, i) {
  return (
    i + 1 < lines.length &&
    lines[i].includes('|') &&
    RE_TABLE_SEP.test(lines[i + 1])
  );
}

/**
 * Render markdown text to HTML.
 * @param {string} text
 * @param {{sources?: Array<{title:string,url:string}>}} opts
 */
export function renderMarkdown(text, { sources = [] } = {}) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const html = [];
  const isBlank = (l) => /^\s*$/.test(l);
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    const fence = line.match(RE_FENCE_OPEN);
    if (fence) {
      const lang = fence[1] || '';
      const code = [];
      i++;
      while (i < lines.length && !RE_FENCE_CLOSE.test(lines[i])) { code.push(lines[i]); i++; }
      if (i < lines.length) i++; // closing fence
      html.push(
        `<div class="code-block"><div class="code-head"><span>${escapeHtml(lang || 'code')}</span>` +
        `<button class="copy-code" type="button" aria-label="Copy code">Copy</button></div>` +
        `<pre><code>${escapeHtml(code.join('\n'))}</code></pre></div>`
      );
      continue;
    }

    if (isBlank(line)) { i++; continue; }

    // Heading
    const h = line.match(RE_HEADING);
    if (h) {
      const lvl = h[1].length;
      html.push(`<h${lvl}>${renderInline(h[2], sources)}</h${lvl}>`);
      i++;
      continue;
    }

    // Horizontal rule
    if (RE_HR.test(line)) { html.push('<hr>'); i++; continue; }

    // Blockquote
    if (RE_BQ.test(line)) {
      const buf = [];
      while (i < lines.length && RE_BQ.test(lines[i])) { buf.push(lines[i].replace(RE_BQ, '')); i++; }
      html.push(`<blockquote>${renderInline(buf.join('\n').trim(), sources).replace(/\n/g, '<br>')}</blockquote>`);
      continue;
    }

    // Table
    if (isTableStart(lines, i)) {
      const splitRow = (r) => r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const header = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && !isBlank(lines[i]) && lines[i].includes('|')) { rows.push(splitRow(lines[i])); i++; }
      html.push(
        `<div class="table-wrap"><table><thead><tr>${header.map((c) => `<th>${renderInline(c, sources)}</th>`).join('')}</tr></thead>` +
        `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${renderInline(c, sources)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
      );
      continue;
    }

    // Lists
    if (RE_UL.test(line) || RE_OL.test(line)) {
      const ordered = RE_OL.test(line);
      const re = ordered ? RE_OL : RE_UL;
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(re);
        if (m) { items.push(m[1]); i++; continue; }
        // indented or lazy continuation of the previous item
        if (!isBlank(lines[i]) && /^\s{2,}/.test(lines[i]) && items.length) {
          items[items.length - 1] += ' ' + lines[i].trim();
          i++;
          continue;
        }
        break;
      }
      const tag = ordered ? 'ol' : 'ul';
      html.push(`<${tag}>${items.map((it) => `<li>${renderInline(it, sources)}</li>`).join('')}</${tag}>`);
      continue;
    }

    // Paragraph
    const para = [];
    while (
      i < lines.length &&
      !isBlank(lines[i]) &&
      !RE_FENCE_OPEN.test(lines[i]) &&
      !RE_HEADING.test(lines[i]) &&
      !RE_BQ.test(lines[i]) &&
      !RE_HR.test(lines[i]) &&
      !RE_UL.test(lines[i]) &&
      !RE_OL.test(lines[i]) &&
      !isTableStart(lines, i)
    ) {
      para.push(lines[i]);
      i++;
    }
    html.push(`<p>${renderInline(para.join('\n').trim(), sources).replace(/\n/g, '<br>')}</p>`);
  }

  return html.join('\n');
}
