// js/auth.js — lightweight client-side auth (works on static hosting, no backend).
// Accounts are stored in this browser (localStorage). For cross-device auth, set up Firebase (see README).

const USERS_KEY = 'nova.users';
const SESSION_KEY = 'nova.session';

async function hashPw(pw) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pw));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function loadUsers() {
  try { return JSON.parse(localStorage.getItem(USERS_KEY) || '[]'); } catch { return []; }
}
function saveUsers(u) { try { localStorage.setItem(USERS_KEY, JSON.stringify(u)); } catch {} }

export async function signUp(email, pw) {
  email = (email || '').trim().toLowerCase();
  if (!email || !pw || pw.length < 4) throw new Error('Enter a valid email and a password (4+ chars).');
  const users = loadUsers();
  if (users.some(u => u.email === email)) throw new Error('That account already exists. Sign in instead.');
  const hash = await hashPw(pw);
  users.push({ email, hash });
  saveUsers(users);
  localStorage.setItem(SESSION_KEY, email);
  notify();
  return email;
}

export async function signIn(email, pw) {
  email = (email || '').trim().toLowerCase();
  const users = loadUsers();
  const u = users.find(x => x.email === email);
  if (!u) throw new Error('No account with that email. Sign up first.');
  const hash = await hashPw(pw);
  if (hash !== u.hash) throw new Error('Wrong password.');
  localStorage.setItem(SESSION_KEY, email);
  notify();
  return email;
}

export function signOut() {
  try { localStorage.removeItem(SESSION_KEY); } catch {}
  notify();
}

export function currentUser() {
  try { return localStorage.getItem(SESSION_KEY) || null; } catch { return null; }
}

const listeners = new Set();
export function onAuthChange(cb) {
  listeners.add(cb);
  cb(currentUser());
  return () => listeners.delete(cb);
}
function notify() {
  const u = currentUser();
  listeners.forEach(cb => { try { cb(u); } catch {} });
}
