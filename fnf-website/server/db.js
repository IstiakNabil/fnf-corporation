import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, readdirSync, copyFileSync, existsSync, statSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { config, ROOT } from './config.js';
import { cleanContent } from './validate.js';

mkdirSync(config.dataDir, { recursive: true });
export const uploadsDir = resolve(config.dataDir, 'uploads');
mkdirSync(uploadsDir, { recursive: true });

export const db = new DatabaseSync(resolve(config.dataDir, 'site.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','editor')), disabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), last_login_at TEXT);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), expires_at TEXT NOT NULL, ip TEXT, user_agent TEXT);
CREATE TABLE IF NOT EXISTS documents (
  name TEXT PRIMARY KEY CHECK (name IN ('draft','published')), data TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_by TEXT);
CREATE TABLE IF NOT EXISTS revisions (
  id INTEGER PRIMARY KEY, data TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by TEXT);
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY, file TEXT NOT NULL UNIQUE, original_name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by TEXT);
CREATE TABLE IF NOT EXISTS enquiries (
  id INTEGER PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (datetime('now')), name TEXT NOT NULL, email TEXT NOT NULL,
  phone TEXT, interest TEXT, company TEXT, message TEXT NOT NULL, ip TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','read','archived')));
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL DEFAULT (datetime('now')), username TEXT, action TEXT NOT NULL, detail TEXT);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);

// Columns added after the first release.
const enquiryCols = db.prepare('PRAGMA table_info(enquiries)').all().map((c) => c.name);
if (!enquiryCols.includes('notified_at')) db.exec('ALTER TABLE enquiries ADD COLUMN notified_at TEXT');
if (!enquiryCols.includes('notify_error')) db.exec('ALTER TABLE enquiries ADD COLUMN notify_error TEXT');

export function getSetting(key, fallback) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? JSON.parse(row.value) : fallback;
}
export function putSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}

export function audit(username, action, detail = '') {
  db.prepare('INSERT INTO audit (username, action, detail) VALUES (?, ?, ?)').run(username ?? null, action, String(detail).slice(0, 500));
}

export function getDoc(name) {
  const row = db.prepare('SELECT data, updated_at, updated_by FROM documents WHERE name = ?').get(name);
  return row ? { content: JSON.parse(row.data), updatedAt: row.updated_at, updatedBy: row.updated_by } : null;
}

export function putDoc(name, content, by) {
  db.prepare(`INSERT INTO documents (name, data, updated_at, updated_by) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?)
    ON CONFLICT(name) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(name, JSON.stringify(content), by ?? null);
}

export const MIME = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.avif': 'image/avif', '.ico': 'image/x-icon' };

/** First start: load the content and images migrated from the original static page. */
function seed() {
  if (getDoc('published')) return;
  const seedDir = resolve(ROOT, 'seed');
  const mediaDir = resolve(seedDir, 'media');
  if (existsSync(mediaDir)) {
    for (const file of readdirSync(mediaDir)) {
      const dest = resolve(uploadsDir, file);
      if (!existsSync(dest)) copyFileSync(resolve(mediaDir, file), dest);
      db.prepare('INSERT OR IGNORE INTO media (file, original_name, mime, size, created_by) VALUES (?, ?, ?, ?, ?)')
        .run(file, file, MIME[extname(file).toLowerCase()] || 'application/octet-stream', statSync(dest).size, 'seed');
    }
  }
  const { value, errors } = cleanContent(JSON.parse(readFileSync(resolve(seedDir, 'content.json'), 'utf8')));
  if (errors.length) throw new Error('Seed content is invalid: ' + errors.map((e) => `${e.path}: ${e.message}`).join('; '));
  putDoc('published', value, 'seed');
  putDoc('draft', value, 'seed');
  db.prepare('INSERT INTO revisions (data, note, created_by) VALUES (?, ?, ?)').run(JSON.stringify(value), 'Initial content migrated from the static site', 'seed');
  audit('system', 'seed', 'Initial content loaded');
}
seed();

// When a release adds fields, bring the stored documents up to the current schema
// (new fields get their defaults). Timestamps are kept, and documents that don't
// validate are left untouched.
for (const name of ['published', 'draft']) {
  const doc = getDoc(name);
  if (!doc) continue;
  const { value, errors } = cleanContent(doc.content);
  if (!errors.length && JSON.stringify(value) !== JSON.stringify(doc.content)) {
    db.prepare('UPDATE documents SET data = ? WHERE name = ?').run(JSON.stringify(value), name);
  }
}

// Housekeeping
db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
