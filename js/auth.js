// js/auth.js — Authentication.
// Uses Firebase when configured (cross-device, passwords not in browser).
// Falls back to local accounts in this browser when Firebase is not configured.

const fileConfig = null; // paste your Firebase config via the Sign in dialog -> Firebase setup

const CONFIG_KEY = 'nova.firebaseConfig';
const LOCAL_USERS_KEY = 'nova.localUsers';
const LOCAL_SESSION_KEY = 'nova.session';

export function getConfig() {
  try { const raw = localStorage.getItem(CONFIG_KEY); if (raw) { const c = JSON.parse(raw); if (c && c.apiKey) return c; } } catch {}
  if (fileConfig && fileConfig.apiKey) return fileConfig;
  return null;
}
export function setConfig(cfg) { try { localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg)); } catch {} _auth = null; _ready = null; init(); }

// ---------- Local fallback ----------
async function hashPw(pw) { const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pw)); return Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,'0')).join(''); }
function loadLocalUsers() { try { return JSON.parse(localStorage.getItem(LOCAL_USERS_KEY) || '[]'); } catch { return []; } }
function saveLocalUsers(u) { try { localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(u)); } catch {} }

const SDK = 'https://www.gstatic.com/firebasejs/10.12.0';
let _auth = null, _ready = null, _user = null, _mode = 'local';
const _listeners = new Set();
function notify(u) { _user = u; _listeners.forEach(cb => { try { cb(u ? (u.email || u) : null); } catch {} }); }

export function init() {
  if (_ready) return _ready;
  _ready = (async () => {
    const cfg = getConfig();
    if (!cfg || !cfg.apiKey) { _mode = 'local'; _auth = null; return null; }
    try {
      const { initializeApp, getApps } = await import(`${SDK}/firebase-app.js`);
      const { getAuth } = await import(`${SDK}/firebase-auth.js`);
      const app = getApps().length ? getApps()[0] : initializeApp(cfg);
      _auth = getAuth(app);
      _mode = 'firebase';
      const { onAuthStateChanged } = await import(`${SDK}/firebase-auth.js`);
      onAuthStateChanged(_auth, (u) => { _user = u; _listeners.forEach(cb => { try { cb(u ? u.email : null); } catch {} }); });
      return _auth;
    } catch (e) {
      console.warn('Firebase init failed, falling back to local', e);
      _mode = 'local'; _auth = null; return null;
    }
  })();
  return _ready;
}

export async function ensureAuth() { if (!_auth && getConfig()) await init(); return _auth; }

export function currentUser() { return _user ? (_user.email || _user) : (localStorage.getItem(LOCAL_SESSION_KEY) || null); }

export async function signUp(email, pw) {
  email = (email || '').trim().toLowerCase();
  if (!email || !pw || pw.length < 4) throw new Error('Enter a valid email and a password (4+ chars).');
  await init();
  if (_mode === 'firebase' && _auth) {
    const { createUserWithEmailAndPassword } = await import(`${SDK}/firebase-auth.js`);
    const cred = await createUserWithEmailAndPassword(_auth, email, pw);
    _user = cred.user; notify(_user); return _user.email;
  }
  // local
  const users = loadLocalUsers();
  if (users.some(u => u.email === email)) throw new Error('That account already exists. Sign in instead.');
  users.push({ email, hash: await hashPw(pw) });
  saveLocalUsers(users);
  localStorage.setItem(LOCAL_SESSION_KEY, email);
  notify(email); return email;
}

export async function signIn(email, pw) {
  email = (email || '').trim().toLowerCase();
  await init();
  if (_mode === 'firebase' && _auth) {
    const { signInWithEmailAndPassword } = await import(`${SDK}/firebase-auth.js`);
    const cred = await signInWithEmailAndPassword(_auth, email, pw);
    _user = cred.user; notify(_user); return _user.email;
  }
  const users = loadLocalUsers();
  const u = users.find(x => x.email === email);
  if (!u) throw new Error('No account with that email. Sign up first.');
  if (await hashPw(pw) !== u.hash) throw new Error('Wrong password.');
  localStorage.setItem(LOCAL_SESSION_KEY, email);
  notify(email); return email;
}

export async function signInGoogle() {
  await init();
  if (_mode !== 'firebase' || !_auth) throw new Error('Google sign-in needs Firebase. Paste config first.');
  const { signInWithPopup, GoogleAuthProvider } = await import(`${SDK}/firebase-auth.js`);
  const cred = await signInWithPopup(_auth, new GoogleAuthProvider());
  _user = cred.user; notify(_user); return _user.email;
}

export async function signOutUser() {
  await init();
  if (_mode === 'firebase' && _auth) {
    const { signOut: fbSignOut } = await import(`${SDK}/firebase-auth.js`);
    await fbSignOut(_auth);
  }
  try { localStorage.removeItem(LOCAL_SESSION_KEY); } catch {}
  _user = null; notify(null);
}

export function onAuthChange(cb) {
  _listeners.add(cb);
  init().then(() => {
    if (_mode === 'local') {
      const e = localStorage.getItem(LOCAL_SESSION_KEY);
      _user = e ? e : null;
      cb(e);
    }
    // firebase path handled by onAuthStateChanged
  });
  cb(currentUser());
  return () => _listeners.delete(cb);
}

export function authMode() { return _mode; }
