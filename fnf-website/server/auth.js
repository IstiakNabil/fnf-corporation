import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { db } from './db.js';
import { config } from './config.js';

const N = 16384, R = 8, P = 1, LEN = 64;
export const COOKIE = 'fnf_session';
export const MIN_PASSWORD = 8;

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, LEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  const [alg, n, r, p, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = scryptSync(password, Buffer.from(salt, 'base64'), expected.length, { N: +n, r: +r, p: +p });
  return timingSafeEqual(actual, expected);
}
// Spend the same time on unknown usernames as on wrong passwords.
const DUMMY = hashPassword(randomBytes(12).toString('hex'));

export function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) return `The password must be at least ${MIN_PASSWORD} characters.`;
  if (pw.length > 200) return 'The password is too long.';
  return null;
}

const sha = (s) => createHash('sha256').update(s).digest('hex');

// Login throttling: 5 failures per username+IP, then a 15 minute lock.
const failures = new Map();
const LOCK_MS = 15 * 60 * 1000;
export function loginLocked(key) {
  const f = failures.get(key);
  if (!f) return false;
  if (Date.now() - f.first > LOCK_MS) { failures.delete(key); return false; }
  return f.count >= 5;
}

export function login(username, password, ip, userAgent) {
  const key = `${String(username).toLowerCase()}|${ip}`;
  if (loginLocked(key)) return { error: 'Too many failed attempts. Try again in 15 minutes.', status: 429 };
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username));
  const ok = verifyPassword(String(password), user ? user.password_hash : DUMMY) && user && !user.disabled;
  if (!ok) {
    const f = failures.get(key) || { count: 0, first: Date.now() };
    f.count++; failures.set(key, f);
    return { error: 'Incorrect username or password.', status: 401 };
  }
  failures.delete(key);
  const token = randomBytes(32).toString('base64url');
  db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at, ip, user_agent) VALUES (?, ?, datetime('now', ?), ?, ?)`)
    .run(sha(token), user.id, `+${config.sessionDays} days`, ip, String(userAgent || '').slice(0, 300));
  db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(user.id);
  return { token, user };
}

export function sessionUser(token) {
  if (!token) return null;
  return db.prepare(`SELECT u.id, u.username, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > datetime('now') AND u.disabled = 0`).get(sha(token)) || null;
}

export function logout(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
}

export function endUserSessions(userId, exceptToken) {
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, exceptToken ? sha(exceptToken) : '');
}

export function sessionCookie(token, maxAgeSeconds) {
  return `${COOKIE}=${token}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${config.secureCookies ? '; Secure' : ''}`;
}
