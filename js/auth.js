// js/auth.js — Firebase Authentication (email/password + Google).
// Works across devices. Accounts and passwords live in Firebase, not this browser.

import { firebaseConfig as fileConfig } from './firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.0';
const { initializeApp, getApps } = await import(`${SDK}/firebase-app.js`);
const { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
        signInWithPopup, GoogleAuthProvider, signOut: fbSignOut, onAuthStateChanged } =
  await import(`${SDK}/firebase-auth.js`);

const CONFIG_KEY = 'nova.firebaseConfig';

export function getConfig() {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) { const c = JSON.parse(raw); if (c && c.apiKey) return c; }
  } catch { /* ignore */ }
  if (fileConfig && fileConfig.apiKey) return fileConfig;
  return null;
}

export function setConfig(cfg) {
  try { localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg)); } catch { /* ignore */ }
  // re-init
  _auth = null; _ready = null;
  init();
}

let _auth = null;
let _ready = null;

export function init() {
  if (_ready) return _ready;
  _ready = (async () => {
    const cfg = getConfig();
    if (!cfg || !cfg.apiKey) { _auth = null; return null; }
    try {
      const app = getApps().length ? getApps()[0] : initializeApp(cfg);
      _auth = getAuth(app);
      return _auth;
    } catch (e) {
      console.warn('Firebase init failed', e);
      _auth = null;
      return null;
    }
  })();
  return _ready;
}

export async function ensureAuth() {
  if (!_auth) await init();
  if (!_auth) throw new Error('Firebase not configured. Open "Firebase setup" and paste your config.');
  return _auth;
}

let _user = null;
const _listeners = new Set();

export function currentUser() { return _user ? _user.email : null; }

export async function signUp(email, pw) {
  const a = await ensureAuth();
  const cred = await createUserWithEmailAndPassword(a, (email || '').trim(), pw);
  _user = cred.user;
  _listeners.forEach(cb => { try { cb(_user.email); } catch {} });
  return _user.email;
}

export async function signIn(email, pw) {
  const a = await ensureAuth();
  const cred = await signInWithEmailAndPassword(a, (email || '').trim(), pw);
  _user = cred.user;
  _listeners.forEach(cb => { try { cb(_user.email); } catch {} });
  return _user.email;
}

export async function signInGoogle() {
  const a = await ensureAuth();
  const cred = await signInWithPopup(a, new GoogleAuthProvider());
  _user = cred.user;
  _listeners.forEach(cb => { try { cb(_user.email); } catch {} });
  return _user.email;
}

export async function signOutUser() {
  if (_auth) await fbSignOut(_auth);
  _user = null;
  _listeners.forEach(cb => { try { cb(null); } catch {} });
}

export function onAuthChange(cb) {
  _listeners.add(cb);
  init().then((a) => {
    if (a) {
      onAuthStateChanged(a, (u) => {
        _user = u;
        _listeners.forEach(l => { try { l(u ? u.email : null); } catch {} });
      });
    } else {
      cb(null);
    }
  });
  cb(_user ? _user.email : null);
  return () => _listeners.delete(cb);
}
