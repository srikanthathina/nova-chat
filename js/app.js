// js/app.js — Nova chat UI + web-grounded answer pipeline.

import { renderMarkdown } from './markdown.js?v=8';
import { webSearch, buildSourcesBlock, domainOf } from './web.js?v=8';
import { streamChat } from './llm.js?v=8';
import { signUp, signIn, signInGoogle, signOutUser as signOut, currentUser, onAuthChange, setConfig as setFirebaseConfig, getConfig as getFirebaseConfig } from './auth.js?v=8';

/* ------------------------------------------------------------------ */
/* Icons + helpers                                                     */
/* ------------------------------------------------------------------ */

const ICON = {
  spark: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2L12 2Z"/></svg>',
  sparkBig: '<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true"><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2L12 2Z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
  retry: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7"/></svg>',
  sun: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a7 7 0 1 0 10.5 10.5Z"/></svg>',
};

const $ = (sel, root = document) => root.querySelector(sel);
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function isAbort(err) {
  return Boolean(err) && (err.name === 'AbortError' || /aborted/i.test(String(err.message || '')));
}
function makeAbortError() {
  try { return new DOMException('Aborted', 'AbortError'); } catch { const e = new Error('Aborted'); e.name = 'AbortError'; return e; }
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-1000px;left:-1000px;opacity:0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

function makeTitle(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > 46 ? t.slice(0, 46).trimEnd() + '…' : (t || 'New chat');
}

/* ------------------------------------------------------------------ */
/* DOM refs + state                                                    */
/* ------------------------------------------------------------------ */

const els = {
  sidebar: $('#sidebar'),
  scrim: $('#scrim'),
  chatList: $('#chat-list'),
  newChat: $('#new-chat'),
  themeToggle: $('#theme-toggle'),
  keyBtn: $('#key-btn'),
  authBtn: $('#auth-btn'),
  userInfo: $('#user-info'),
  userEmail: $('#user-email'),
  signoutBtn: $('#signout-btn'),
  authModal: $('#auth-modal'),
  authTitle: $('#auth-title'),
  authSubtitle: $('#auth-subtitle'),
  authClose: $('#auth-close'),
  authForm: $('#auth-form'),
  tabSignin: $('#tab-signin'),
  tabSignup: $('#tab-signup'),
  authEmail: $('#auth-email'),
  authPw: $('#auth-pw'),
  authPwToggle: $('#auth-pw-toggle'),
  authSubmit: $('#auth-submit'),
  authCancel: $('#auth-cancel'),
  authGoogle: $('#auth-google'),
  firebaseSetupBtn: $('#firebase-setup-btn'),
  firebaseSetup: $('#firebase-setup'),
  firebaseConfigInput: $('#firebase-config-input'),
  firebaseSave: $('#firebase-save'),
  authStatus: $('#auth-status'),
  keyModal: $('#key-modal'),
  keyInput: $('#key-input'),
  keySave: $('#key-save'),
  keyClear: $('#key-clear'),
  keyClose: $('#key-close'),
  keyPwToggle: $('#key-pw-toggle'),
  keyStatus: $('#key-status'),
  menuBtn: $('#menu-btn'),
  closeSidebar: $('#close-sidebar'),
  chatTitle: $('#chat-title'),
  messages: $('#messages'),
  inner: $('#messages-inner'),
  form: $('#composer'),
  input: $('#input'),
  sendBtn: $('#send'),
  stopBtn: $('#stop'),
  micBtn: $('#mic-btn'),
  voiceToggle: $('#voice-toggle'),
  webToggle: $('#web-toggle'),
};

const STORAGE = { chats: 'nova.chats.v1', prefs: 'nova.prefs.v1' };
const state = {
  chats: [],
  currentId: null,
  busy: false,
  abort: null,
  webSearch: true,
  theme: 'light',
  voiceOutput: false,
};

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

function loadState() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE.chats) || 'null');
    if (raw && Array.isArray(raw.chats)) {
      state.chats = raw.chats
        .filter((c) => c && c.id && Array.isArray(c.messages))
        .map((c) => ({
          id: c.id,
          title: c.title || 'New chat',
          createdAt: c.createdAt || Date.now(),
          updatedAt: c.updatedAt || c.createdAt || Date.now(),
          messages: c.messages
            .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
            .map((m) => {
              const msg = { id: m.id || uid(), role: m.role, content: typeof m.content === 'string' ? m.content : '' };
              if (m.role === 'assistant') {
                if (Array.isArray(m.sources) && m.sources.length) msg.sources = m.sources;
                if (m.error) { msg.error = String(m.error); msg.status = 'error'; }
                else msg.status = 'done';
              }
              return msg;
            })
            .filter((m) => m.role === 'user' ? Boolean(m.content.trim()) : (m.content.trim() || m.error)),
        }))
        .filter((c) => c.messages.length);
      state.currentId = state.chats.some((c) => c.id === raw.currentId) ? raw.currentId : null;
    }
  } catch { /* ignore corrupt storage */ }

  try {
    const p = JSON.parse(localStorage.getItem(STORAGE.prefs) || '{}');
    if (typeof p.webSearch === 'boolean') state.webSearch = p.webSearch;
    if (typeof p.voiceOutput === 'boolean') state.voiceOutput = p.voiceOutput;
    if (p.theme === 'dark' || p.theme === 'light') state.theme = p.theme;
  } catch { /* ignore */ }
}

function saveChats() {
  try {
    localStorage.setItem(STORAGE.chats, JSON.stringify({ chats: state.chats, currentId: state.currentId }));
  } catch { /* storage full / private mode */ }
}
function savePrefs() {
  try {
    localStorage.setItem(STORAGE.prefs, JSON.stringify({ webSearch: state.webSearch, theme: state.theme, voiceOutput: state.voiceOutput }));
  } catch { /* ignore */ }
}

/* ------------------------------------------------------------------ */
/* Theme + sidebar                                                     */
/* ------------------------------------------------------------------ */

function applyTheme() {
  document.documentElement.dataset.theme = state.theme;
  const dark = state.theme === 'dark';
  els.themeToggle.innerHTML = `${dark ? ICON.sun : ICON.moon}<span>${dark ? 'Light mode' : 'Dark mode'}</span>`;
  els.themeToggle.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#262624' : '#faf9f5');
}

function openSidebar() { els.sidebar.classList.add('open'); els.scrim.classList.add('show'); }
function closeSidebar() { els.sidebar.classList.remove('open'); els.scrim.classList.remove('show'); }

function applyPrefsToUi() {
  els.webToggle.classList.toggle('active', state.webSearch);
  els.webToggle.setAttribute('aria-pressed', String(state.webSearch));
  if (els.voiceToggle) {
    els.voiceToggle.classList.toggle('active', state.voiceOutput);
    els.voiceToggle.setAttribute('aria-pressed', String(state.voiceOutput));
  }
  els.webToggle.title = state.webSearch
    ? 'Web search is on — answers use live sources'
    : 'Web search is off — answers come from the model only';
}

/* ------------------------------------------------------------------ */
/* Chat storage helpers                                                */
/* ------------------------------------------------------------------ */

const currentChat = () => state.chats.find((c) => c.id === state.currentId) || null;

function ensureChat() {
  let chat = currentChat();
  if (!chat) {
    chat = { id: uid(), title: 'New chat', createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
    state.chats.push(chat);
    state.currentId = chat.id;
  }
  return chat;
}

function isLastAssistant(chat, id) {
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    if (chat.messages[i].role === 'assistant') return chat.messages[i].id === id;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function renderSidebar() {
  els.chatList.innerHTML = '';
  const chats = [...state.chats].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  if (!chats.length) {
    const p = document.createElement('div');
    p.className = 'sidebar-empty';
    p.textContent = 'No conversations yet.';
    els.chatList.append(p);
    return;
  }
  for (const chat of chats) {
    const item = document.createElement('div');
    item.className = 'chat-item' + (chat.id === state.currentId ? ' active' : '');

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'open';
    open.textContent = chat.title || 'New chat';
    open.title = chat.title || 'New chat';
    open.addEventListener('click', () => { selectChat(chat.id); closeSidebar(); });

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'del';
    del.title = 'Delete chat';
    del.setAttribute('aria-label', `Delete chat: ${chat.title || 'New chat'}`);
    del.innerHTML = ICON.trash;
    del.addEventListener('click', (e) => { e.stopPropagation(); deleteChat(chat.id); });

    item.append(open, del);
    els.chatList.append(item);
  }
}

function scrollToBottom() {
  els.messages.scrollTop = els.messages.scrollHeight;
}

function renderEmptyState() {
  const div = document.createElement('div');
  div.className = 'empty';
  div.innerHTML = `
    <div class="empty-logo">${ICON.sparkBig}</div>
    <h1>Hi, I'm Nova.</h1>
    <p>Ask me anything. I answer directly and search the web when it helps.</p>
    <div class="suggestions">
      <button type="button" class="suggestion" data-q="What happened in the news today? Give me a short summary with sources.">What happened in the news today?</button>
      <button type="button" class="suggestion" data-q="Explain quantum computing in simple terms, with an everyday analogy.">Explain quantum computing in simple terms</button>
      <button type="button" class="suggestion" data-q="Compare React and Vue for starting a new web project in 2026. Give a short recommendation.">Compare React and Vue for a new project</button>
      <button type="button" class="suggestion" data-q="Write a Python script that renames all files in a folder to lowercase and adds a number prefix.">Write a Python script to rename files</button>
    </div>`;
  div.querySelectorAll('.suggestion').forEach((b) => {
    b.addEventListener('click', () => submit(b.dataset.q || b.textContent));
  });
  return div;
}

function renderChat() {
  state.live = null;
  els.inner.innerHTML = '';
  const chat = currentChat();
  els.chatTitle.textContent = chat?.title || 'New chat';
  if (!chat || !chat.messages.length) {
    els.inner.append(renderEmptyState());
    return;
  }
  for (const msg of chat.messages) els.inner.append(renderStoredMessage(chat, msg));
  requestAnimationFrame(scrollToBottom);
}

function renderUserMessage(msg) {
  const wrap = document.createElement('div');
  wrap.className = 'msg user';
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = msg.content;
  wrap.append(bubble);
  return wrap;
}

/** Live view of an assistant message; also used to render stored messages. */
function createAssistantView(chat, msg) {
  const el = document.createElement('article');
  el.className = 'msg assistant';
  el.dataset.id = msg.id;
  el.innerHTML = `
    <span class="avatar">${ICON.spark}</span>
    <div class="msg-body">
      <div class="status" hidden><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="status-text"></span></div>
      <div class="content markdown"></div>
      <div class="sources" hidden></div>
      <div class="msg-actions" hidden></div>
    </div>`;

  const statusEl = $('.status', el);
  const statusText = $('.status-text', el);
  const contentEl = $('.content', el);
  const sourcesEl = $('.sources', el);
  const actionsEl = $('.msg-actions', el);

  let text = '';
  let srcs = Array.isArray(msg.sources) ? msg.sources : [];
  let raf = 0;
  let lastDraw = 0;
  let follow = true;

  const isNearBottom = () =>
    els.messages.scrollHeight - els.messages.scrollTop - els.messages.clientHeight < 100;

  function draw() {
    raf = 0;
    lastDraw = performance.now();
    contentEl.innerHTML = renderMarkdown(text, { sources: srcs });
    if (follow) scrollToBottom();
  }
  function paint() {
    const now = performance.now();
    const wait = 120 - (now - lastDraw);
    if (wait <= 0) {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      raf = requestAnimationFrame(draw);
    } else if (!raf) {
      raf = setTimeout(() => { raf = 0; requestAnimationFrame(draw); }, wait);
    }
  }

  // Copy buttons inside code blocks (event delegation survives re-renders).
  contentEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('.copy-code');
    if (!btn || !contentEl.contains(btn)) return;
    const code = btn.closest('.code-block')?.querySelector('pre code')?.textContent ?? '';
    const ok = await copyText(code);
    btn.textContent = ok ? 'Copied!' : 'Copy failed';
    setTimeout(() => { if (btn.isConnected) btn.textContent = 'Copy'; }, 1400);
  });

  function setSources(sources) {
    srcs = Array.isArray(sources) ? sources : [];
    sourcesEl.innerHTML = '';
    if (!srcs.length) { sourcesEl.hidden = true; return; }
    const label = document.createElement('div');
    label.className = 'sources-label';
    label.textContent = `Sources · ${srcs.length}`;
    const list = document.createElement('div');
    list.className = 'source-list';
    srcs.forEach((s, i) => {
      const a = document.createElement('a');
      a.className = 'source';
      a.href = s.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.title = s.title || s.url;
      a.innerHTML = `<span class="source-num">${i + 1}</span><span class="source-meta"><span class="source-title"></span><span class="source-domain"></span></span>`;
      $('.source-title', a).textContent = s.title || domainOf(s.url) || 'Source';
      $('.source-domain', a).textContent = domainOf(s.url);
      list.append(a);
    });
    sourcesEl.append(label, list);
    sourcesEl.hidden = false;
    paint();
  }

  function setStatus(t) {
    statusText.textContent = t;
    statusEl.hidden = false;
  }
  function clearStatus() {
    statusEl.hidden = true;
  }

  function setActions(kind) {
    actionsEl.innerHTML = '';
    actionsEl.hidden = true;
    if (kind === 'error') {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `${ICON.retry}<span>Try again</span>`;
      b.addEventListener('click', () => {
        const c = currentChat();
        if (c && !state.busy) retryAssistant(c, msg);
      });
      actionsEl.append(b);
      actionsEl.hidden = false;
      return;
    }
    if (kind === 'content') {
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.innerHTML = `${ICON.copy}<span>Copy</span>`;
      copy.addEventListener('click', async () => {
        const ok = await copyText(text);
        const sp = $('span', copy);
        if (sp) sp.textContent = ok ? 'Copied' : 'Copy failed';
        setTimeout(() => { const s2 = $('span', copy); if (s2) s2.textContent = 'Copy'; }, 1400);
      });
      actionsEl.append(copy);
      if (isLastAssistant(chat, msg.id)) {
        const re = document.createElement('button');
        re.type = 'button';
        re.innerHTML = `${ICON.retry}<span>Regenerate</span>`;
        re.addEventListener('click', () => { if (!state.busy) regenerate(chat, msg); });
        actionsEl.append(re);
      }
      actionsEl.hidden = false;
    }
  }

  return {
    el,
    status(t) { follow = true; setStatus(t); },
    clearStatus,
    sources: setSources,
    delta(chunk) {
      follow = isNearBottom();
      text += chunk;
      paint();
    },
    finish(finalText) {
      if (raf) { cancelAnimationFrame(raf); clearTimeout(raf); }
      raf = 0;
      if (typeof finalText === 'string') text = finalText;
      draw();
      clearStatus();
      setActions('content');
      if (follow) scrollToBottom();
    },
    error(message) {
      if (raf) { cancelAnimationFrame(raf); clearTimeout(raf); }
      raf = 0;
      clearStatus();
      contentEl.innerHTML = '<div class="error-box"><strong>Something went wrong.</strong><span></span></div>';
      $('span', contentEl).textContent = message;
      setActions('error');
    },
  };
}

function renderStoredMessage(chat, msg) {
  if (msg.role === 'user') return renderUserMessage(msg);
  const view = createAssistantView(chat, msg);
  if (msg.sources && msg.sources.length) view.sources(msg.sources);
  if (msg.error) view.error(msg.error);
  else view.finish(msg.content || '');
  return view.el;
}

function appendMessage(chat, msg) {
  const empty = $('.empty', els.inner);
  if (empty) empty.remove();
  let node;
  if (msg.role === 'user') {
    node = renderUserMessage(msg);
    els.inner.append(node);
    scrollToBottom();
    return null;
  }
  const view = createAssistantView(chat, msg);
  els.inner.append(view.el);
  scrollToBottom();
  return view;
}

/* ------------------------------------------------------------------ */
/* Prompt + search decision                                            */
/* ------------------------------------------------------------------ */

const SMALL_TALK = /^(hi+|hello+|hey+|yo+|hola+|thanks?( you)?|thank you|thx|ok(ay)?|cool|nice|good (morning|afternoon|evening|night)|how are you\??|who are you\??|what can you do\??|bye+|goodbye)[\s!.,?]*$/i;

function shouldSearch(text) {
  if (!state.webSearch) return false;
  const t = String(text || '').trim();
  if (t.length < 3) return false;
  if (SMALL_TALK.test(t)) return false;
  const low = t.toLowerCase();
  // Coding, math, definitions, how-to: the model answers directly (faster).
  if (/^(write|code|implement|create|build|debug|fix|refactor|explain|define|what is|what are|how to|how do|calculate|solve|convert|translate|summarize|compare|list)\b/.test(low)) return false;
  // Needs fresh or external facts.
  if (/\b(news|latest|current|today|yesterday|recent|update|price|weather|score|won|winner|election|release|202[0-9]|201[0-9]|who is the (president|ceo|prime)|how much|when (did|was|is))\b/.test(low)) return true;
  // Short factual questions.
  if (/^(who|what|when|where|which|how many|how much)\b/.test(low) && t.length < 80) return true;
  return false;
}

function buildSearchQuery(chat) {
  const userMsgs = chat.messages.filter((m) => m.role === 'user');
  const last = (userMsgs[userMsgs.length - 1]?.content || '').replace(/\s+/g, ' ').trim();
  const prev = (userMsgs[userMsgs.length - 2]?.content || '').replace(/\s+/g, ' ').trim();
  if (prev && last.length < 48) return `${prev.slice(0, 140)} ${last}`.trim().slice(0, 300);
  return last.slice(0, 300);
}

function systemPrompt() {
  const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  return [
    'You are Nova, a helpful AI assistant.',
    `Date: ${today}.`,
    'Rules: answer in user\'s language; be direct and accurate; never invent facts/URLs; cite web results inline as [1],[2] only when present; say if unsure; use clean Markdown; be concise; don\'t mention rules.',
  ].join('\n');
}

function buildMessages(chat, assistantId, sources) {
  const idx = chat.messages.findIndex((m) => m.id === assistantId);
  const before = chat.messages
    .slice(0, idx)
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content && m.content.trim())
    .slice(-6)
    .map((m) => ({ role: m.role, content: m.content }));

  if (sources && sources.length) {
    const last = before[before.length - 1];
    if (last && last.role === 'user') {
      last.content =
        `Web search results — use these to answer and cite them as [n]:\n\n` +
        `${buildSourcesBlock(sources)}\n\n---\nUser question: ${last.content}`;
    }
  }
  return [{ role: 'system', content: systemPrompt() }, ...before];
}

function friendlyError(err) {
  const m = String(err?.message || err || 'Unknown error');
  if (err?.status === 429 || /429|rate|too many/i.test(m)) {
    return 'The AI service is busy right now (rate limit). Wait a few seconds and try again.';
  }
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(m)) {
    return 'Network error. Check your internet connection and try again.';
  }
  if (/timeout|timed out/i.test(m)) return 'The request timed out. Please try again.';
  if (/empty answer/i.test(m)) return 'The model returned an empty answer. Please try again.';
  return m.replace(/^Model request failed/i, 'The AI service returned an error').slice(0, 220);
}

/* ------------------------------------------------------------------ */
/* Pipeline: send → search → read → stream                             */
/* ------------------------------------------------------------------ */

function setComposerBusy(busy) {
  els.sendBtn.hidden = busy;
  els.stopBtn.hidden = !busy;
}

function stopGeneration() {
  const ctrl = state.abort;
  state.abort = null;
  state.busy = false;
  setComposerBusy(false);
  if (ctrl) ctrl.abort();
}

async function runAssistant(chat) {
  const assistant = { id: uid(), role: 'assistant', content: '', status: 'thinking' };
  chat.messages.push(assistant);

  const ctrl = new AbortController();
  state.abort = ctrl;
  state.busy = true;
  setComposerBusy(true);
  const view = appendMessage(chat, assistant);

  try {
    const lastUser = [...chat.messages].reverse().find((m) => m.role === 'user');
    const userText = lastUser?.content || '';
    let sources = [];

    if (shouldSearch(userText)) {
      assistant.status = 'searching';
      view.status('Searching the web…');
      try {
        sources = await webSearch(buildSearchQuery(chat), {
          signal: ctrl.signal,
          onProgress: (phase, n) => {
            if (phase === 'reading') view.status(`Reading ${n} source${n === 1 ? '' : 's'}…`);
            else view.status('Searching the web…');
          },
        });
      } catch (err) {
        if (ctrl.signal.aborted || isAbort(err)) throw makeAbortError();
        console.warn('Web search failed:', err);
        sources = [];
      }
      if (sources.length) {
        assistant.sources = sources;
        view.sources(sources);
      }
    }

    if (ctrl.signal.aborted) throw makeAbortError();

    assistant.status = 'thinking';
    view.status(sources.length ? 'Writing an answer from the sources…' : 'Thinking…');

    const messages = buildMessages(chat, assistant.id, sources);
    let acc = '';
    let gotFirst = false;

    await streamChat(messages, {
      signal: ctrl.signal,
      onDelta: (chunk) => {
        if (!gotFirst) {
          gotFirst = true;
          assistant.status = 'streaming';
          view.clearStatus();
        }
        acc += chunk;
        assistant.content = acc;
        view.delta(chunk);
      },
    });

    if (!gotFirst || !acc.trim()) throw new Error('empty answer');

    assistant.content = acc;
    assistant.status = 'done';
    view.finish(acc);
    speak(acc);
  } catch (err) {
    if (isAbort(err) || ctrl.signal.aborted) {
      assistant.status = 'stopped';
      if (!(assistant.content || '').trim()) assistant.content = '_Stopped._';
      view.finish(assistant.content);
    } else {
      console.warn('Assistant error:', err);
      assistant.status = 'error';
      assistant.error = friendlyError(err);
      assistant.content = '';
      delete assistant.sources;
      view.error(assistant.error);
    }
  } finally {
    if (state.abort === ctrl) {
      state.abort = null;
      state.busy = false;
      setComposerBusy(false);
    }
    chat.updatedAt = Date.now();
    saveChats();
    renderSidebar();
    if (currentChat()?.id === chat.id) els.chatTitle.textContent = chat.title || 'New chat';
    if (!state.busy) els.input.focus({ preventScroll: true });
  }
}

function submit(raw) {
  const text = String(raw ?? '').replace(/\r/g, '').trim();
  if (!text || state.busy) return;

  const chat = ensureChat();
  if (chat.messages.length === 0) chat.title = makeTitle(text);
  const userMsg = { id: uid(), role: 'user', content: text };
  chat.messages.push(userMsg);
  chat.updatedAt = Date.now();
  saveChats();

  els.input.value = '';
  autosize();
  appendMessage(chat, userMsg);
  els.chatTitle.textContent = chat.title;
  renderSidebar();
  runAssistant(chat);
}

function regenerate(chat, msg) {
  const idx = chat.messages.findIndex((m) => m.id === msg.id);
  if (idx < 0 || state.busy) return;
  // Remove this answer and everything after it (only allowed for the last answer).
  chat.messages.splice(idx);
  chat.updatedAt = Date.now();
  saveChats();
  renderChat();
  renderSidebar();
  runAssistant(chat);
}

function retryAssistant(chat, msg) {
  regenerate(chat, msg);
}

function newChat() {
  if (state.busy) stopGeneration();
  state.currentId = null;
  saveChats();
  renderSidebar();
  renderChat();
  closeSidebar();
  els.input.focus();
}

function selectChat(id) {
  if (state.busy) stopGeneration();
  state.currentId = id;
  saveChats();
  renderSidebar();
  renderChat();
  closeSidebar();
}

function deleteChat(id) {
  if (state.currentId === id && state.busy) stopGeneration();
  state.chats = state.chats.filter((c) => c.id !== id);
  if (state.currentId === id) state.currentId = null;
  saveChats();
  renderSidebar();
  renderChat();
}

/* ------------------------------------------------------------------ */
/* Composer                                                            */
/* ------------------------------------------------------------------ */

function autosize() {
  els.input.style.height = 'auto';
  els.input.style.height = Math.min(els.input.scrollHeight, 220) + 'px';
}

function updateSendEnabled() {
  els.sendBtn.disabled = !els.input.value.trim() || state.busy;
}

/* ------------------------------------------------------------------ */
/* Events + boot                                                       */
/* ------------------------------------------------------------------ */

els.form.addEventListener('submit', (e) => {
  e.preventDefault();
  submit(els.input.value);
});

els.input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    submit(els.input.value);
  }
});
els.input.addEventListener('input', () => { autosize(); updateSendEnabled(); });

els.stopBtn.addEventListener('click', stopGeneration);
els.newChat.addEventListener('click', newChat);

els.webToggle.addEventListener('click', () => {
  state.webSearch = !state.webSearch;
  applyPrefsToUi();
  savePrefs();
});

if (els.voiceToggle) {
  els.voiceToggle.addEventListener('click', () => {
    state.voiceOutput = !state.voiceOutput;
    applyPrefsToUi();
    savePrefs();
    if (!state.voiceOutput) { try { speechSynthesis.cancel(); } catch {} }
  });
}

// Voice input (speech-to-text)
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognizing = false;
let recognizer = null;
if (els.micBtn) {
  if (!SpeechRecognition) {
    // Hide the mic button entirely when the browser cannot do voice input.
    els.micBtn.hidden = true;
  } else {
    els.micBtn.addEventListener('click', () => {
      if (recognizing) { try { recognizer.stop(); } catch {} return; }
      try {
        recognizer = new SpeechRecognition();
        recognizer.lang = navigator.language || 'en-US';
        recognizer.interimResults = true;
        recognizer.continuous = false;
        recognizer.maxAlternatives = 1;
        let finalText = '';
        let lastInterim = '';
        recognizer.onstart = () => {
          recognizing = true;
          els.micBtn.classList.add('recording');
          els.input.placeholder = 'Listening… speak now';
          finalText = '';
          lastInterim = '';
        };
        recognizer.onresult = (e) => {
          let interim = '';
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const t = e.results[i][0].transcript;
            if (e.results[i].isFinal) finalText += t + ' ';
            else interim += t;
          }
          lastInterim = interim;
          els.input.value = (finalText + interim).trim();
          autosize();
        };
        recognizer.onerror = (e) => {
          console.warn('speech error', e.error);
          const msg = e.error === 'not-allowed' ? 'Microphone permission denied. Allow mic access and try again.'
            : e.error === 'no-speech' ? 'No speech heard. Try speaking louder or closer to the mic.'
            : e.error === 'audio-capture' ? 'No microphone found.'
            : e.error === 'network' ? 'Voice recognition needs an internet connection to Google servers. Please type your message instead.'
            : 'Voice error: ' + (e.error || 'unknown');
          els.input.placeholder = 'Message Nova…';
          if (e.error !== 'aborted') alert(msg);
        };
        recognizer.onend = () => {
          recognizing = false;
          els.micBtn.classList.remove('recording');
          els.input.placeholder = 'Message Nova…';
          // Give the browser a moment to deliver the last result.
          setTimeout(() => {
            const txt = (finalText.trim() || lastInterim.trim() || els.input.value.trim());
            if (txt) {
              els.input.value = txt;
              autosize();
              try { submit(txt); }
              catch (err) { console.warn('voice submit failed', err); alert('Could not send the voice message. Please press Send.'); }
            } else {
              // Nothing was captured; keep the input as-is and let the user type.
              els.input.placeholder = 'Message Nova…';
            }
          }, 250);
        };
        recognizer.start();
      } catch (err) { console.warn(err); alert('Could not start voice input.'); }
    });
  }
}

// Text-to-speech for replies
function speak(text) {
  if (!state.voiceOutput) return;
  if (!('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/[#*`_\[\]]/g, ''));
    u.lang = navigator.language || 'en-US';
    u.rate = 1.05;
    speechSynthesis.speak(u);
  } catch { /* ignore */ }
}

els.themeToggle.addEventListener('click', () => {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  savePrefs();
});

function openKeyModal() {
  if (!els.keyInput) return;
  let v = '';
  try { v = localStorage.getItem('nova.apiKey') || localStorage.getItem('nova.geminiKey') || localStorage.getItem('nova.groqKey') || ''; } catch {}
  els.keyInput.value = v;
  if (els.keyStatus) els.keyStatus.textContent = v ? 'Key saved.' : 'Using built-in key (100+ replies/day).';
  els.keyModal.hidden = false;
}
function closeKeyModal() { if (els.keyModal) els.keyModal.hidden = true; }
if (els.keyBtn) els.keyBtn.addEventListener('click', openKeyModal);
if (els.keySave) els.keySave.addEventListener('click', () => {
  const v = els.keyInput.value.trim();
  try { if (v) localStorage.setItem('nova.apiKey', v); else localStorage.removeItem('nova.apiKey'); } catch {}
  els.keyStatus.textContent = v ? 'Saved.' : 'Cleared (using built-in key).';
  setTimeout(closeKeyModal, 700);
});
if (els.keyClear) els.keyClear.addEventListener('click', () => {
  try { localStorage.removeItem('nova.apiKey'); localStorage.removeItem('nova.geminiKey'); localStorage.removeItem('nova.groqKey'); } catch {}
  els.keyInput.value = '';
  els.keyStatus.textContent = 'Cleared (using built-in key).';
});
if (els.keyClose) els.keyClose.addEventListener('click', closeKeyModal);
if (els.keyPwToggle) els.keyPwToggle.addEventListener('click', () => {
  if (!els.keyInput) return;
  const show = els.keyInput.type === 'password';
  els.keyInput.type = show ? 'text' : 'password';
  els.keyPwToggle.setAttribute('aria-label', show ? 'Hide key' : 'Show key');
});
if (els.keyModal) els.keyModal.addEventListener('click', (e) => { if (e.target === els.keyModal) closeKeyModal(); });

/* ---------------- Auth modal ---------------- */
let authMode = 'signin';
function setAuthMode(mode) {
  authMode = mode;
  const signin = mode === 'signin';
  if (els.authTitle) els.authTitle.textContent = signin ? 'Welcome back' : 'Create your account';
  if (els.authSubtitle) els.authSubtitle.textContent = signin ? 'Sign in to sync your chats and preferences.' : 'Sign up to save your chats across devices.';
  if (els.authSubmit) els.authSubmit.textContent = signin ? 'Sign in' : 'Create account';
  if (els.tabSignin) els.tabSignin.classList.toggle('active', signin);
  if (els.tabSignup) els.tabSignup.classList.toggle('active', !signin);
  if (els.authPw) els.authPw.autocomplete = signin ? 'current-password' : 'new-password';
  if (els.authStatus) els.authStatus.textContent = '';
  if (els.authStatus) els.authStatus.className = 'auth-status';
}
function openAuthModal(mode) {
  const u = currentUser();
  if (u) {
    // Already signed in: do not ask for password again.
    if (els.authStatus) { els.authStatus.textContent = 'Already signed in as ' + u + '. Use Sign out in the sidebar to switch accounts.'; els.authStatus.className = 'auth-status'; }
    if (els.authModal) els.authModal.hidden = false;
    return;
  }
  setAuthMode(mode || 'signin');
  if (els.authEmail) els.authEmail.value = '';
  if (els.authPw) els.authPw.value = '';
  if (els.authModal) els.authModal.hidden = false;
  setTimeout(() => els.authEmail && els.authEmail.focus(), 50);
}
function closeAuthModal() { if (els.authModal) els.authModal.hidden = true; }
if (els.authBtn) els.authBtn.addEventListener('click', () => { openAuthModal('signin'); });
if (els.signoutBtn) els.signoutBtn.addEventListener('click', async () => {
  try { await signOut(); }
  catch (err) { console.warn('sign out failed', err); alert('Could not sign out. ' + (err?.message || '')); }
});
if (els.authClose) els.authClose.addEventListener('click', closeAuthModal);
if (els.tabSignin) els.tabSignin.addEventListener('click', () => setAuthMode('signin'));
if (els.tabSignup) els.tabSignup.addEventListener('click', () => setAuthMode('signup'));
if (els.authModal) els.authModal.addEventListener('click', (e) => { if (e.target === els.authModal) closeAuthModal(); });
if (els.authForm) els.authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = els.authEmail.value;
  const pw = els.authPw.value;
  if (els.authStatus) { els.authStatus.textContent = ''; els.authStatus.className = 'auth-status'; }
  if (els.authSubmit) { els.authSubmit.disabled = true; els.authSubmit.textContent = authMode === 'signup' ? 'Creating…' : 'Signing in…'; }
  try {
    if (authMode === 'signup') await signUp(email, pw);
    else await signIn(email, pw);
    closeAuthModal();
  } catch (e) {
    if (els.authStatus) { els.authStatus.textContent = e.message || 'Failed.'; els.authStatus.className = 'auth-status error'; }
  } finally {
    if (els.authSubmit) {
      els.authSubmit.disabled = false;
      els.authSubmit.textContent = authMode === 'signup' ? 'Create account' : 'Sign in';
    }
  }
});
if (els.authPwToggle) els.authPwToggle.addEventListener('click', () => {
  if (!els.authPw) return;
  const show = els.authPw.type === 'password';
  els.authPw.type = show ? 'text' : 'password';
  els.authPwToggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
});
if (els.authGoogle) els.authGoogle.addEventListener('click', async () => {
  try { await signInGoogle(); closeAuthModal(); }
  catch (e) { if (els.authStatus) { els.authStatus.textContent = e.message || 'Failed.'; els.authStatus.className = 'auth-status error'; } }
});
const fbDetails = document.querySelector('.auth-firebase-setup');
if (fbDetails) fbDetails.addEventListener('toggle', () => {
  if (fbDetails.open && els.firebaseConfigInput) {
    const cfg = getFirebaseConfig();
    els.firebaseConfigInput.value = cfg ? JSON.stringify(cfg, null, 2) : '';
  }
});
if (els.firebaseSave) els.firebaseSave.addEventListener('click', () => {
  try {
    const cfg = JSON.parse(els.firebaseConfigInput.value.trim());
    setFirebaseConfig(cfg);
    if (els.authStatus) { els.authStatus.textContent = 'Config saved. You can sign in now.'; els.authStatus.className = 'auth-status success'; }
  } catch (e) {
    if (els.authStatus) { els.authStatus.textContent = 'Invalid JSON: ' + (e.message || ''); els.authStatus.className = 'auth-status error'; }
  }
});

onAuthChange((u) => {
  if (u) {
    if (els.authBtn) els.authBtn.style.display = 'none';
    if (els.userInfo) els.userInfo.style.display = 'flex';
    if (els.userEmail) els.userEmail.textContent = u;
  } else {
    if (els.authBtn) { els.authBtn.style.display = ''; els.authBtn.textContent = 'Sign in'; }
    if (els.userInfo) els.userInfo.style.display = 'none';
  }
});

els.menuBtn.addEventListener('click', openSidebar);
els.closeSidebar.addEventListener('click', closeSidebar);
els.scrim.addEventListener('click', closeSidebar);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeSidebar();
});

// Keep other open tabs in sync.
window.addEventListener('storage', (e) => {
  if (e.key === STORAGE.chats && !state.busy) {
    loadState();
    renderSidebar();
    renderChat();
  }
});

loadState();
applyTheme();
applyPrefsToUi();
renderSidebar();
renderChat();
autosize();
updateSendEnabled();
els.input.focus();

// Signal for tooling / debugging.
window.__nova = { state, submit, stopGeneration };
