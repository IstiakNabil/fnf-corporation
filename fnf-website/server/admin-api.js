// JSON API behind the admin panel. Every route except /login needs a session;
// user management needs the admin role.
import { createHash } from 'node:crypto';
import { writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { db, audit, getDoc, putDoc, uploadsDir } from './db.js';
import { cleanContent } from './validate.js';
import { login, logout, sessionCookie, hashPassword, verifyPassword, passwordProblem, endUserSessions } from './auth.js';
import { json, readJson, readBody, HttpError, clientIp } from './http.js';
import { config } from './config.js';
import { publicMailSettings, saveMailSettings, sendTestEmail } from './mail.js';

const ROLES = ['admin', 'editor'];
let onPublish = () => {};
export const setPublishHook = (fn) => { onPublish = fn; };

function contentState() {
  const draft = getDoc('draft'), pub = getDoc('published');
  return {
    draft: draft.content,
    published: pub.content,
    draftUpdatedAt: draft.updatedAt, draftUpdatedBy: draft.updatedBy,
    publishedAt: pub.updatedAt, publishedBy: pub.updatedBy,
    dirty: JSON.stringify(draft.content) !== JSON.stringify(pub.content),
  };
}

function mediaUsage(url) {
  const where = [];
  for (const name of ['draft', 'published']) if (JSON.stringify(getDoc(name).content).includes(`"${url}"`)) where.push(name);
  return where;
}

// Sniff the real file type from its first bytes; never trust the filename.
function sniff(buf) {
  const hex = buf.subarray(0, 12).toString('hex');
  if (hex.startsWith('89504e470d0a1a0a')) return ['.png', 'image/png'];
  if (hex.startsWith('ffd8ff')) return ['.jpg', 'image/jpeg'];
  if (hex.startsWith('47494638')) return ['.gif', 'image/gif'];
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return ['.webp', 'image/webp'];
  if (buf.subarray(4, 12).toString() === 'ftypavif') return ['.avif', 'image/avif'];
  if (hex.startsWith('00000100')) return ['.ico', 'image/x-icon'];
  return null;
}

const csv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const toInt = (v) => { const n = Number(v); if (!Number.isInteger(n)) throw new HttpError(404, 'Not found.'); return n; };

export async function handleAdminApi(req, res, path, ctx) {
  const { user, token } = ctx;
  const method = req.method;
  const route = (m, re) => { if (m !== method) return null; const r = path.match(re); return r; };
  let m;

  if ((m = route('POST', /^\/login$/))) {
    const { username = '', password = '' } = await readJson(req, 10_000);
    const r = login(username, password, clientIp(req), req.headers['user-agent']);
    if (r.error) { audit(String(username).slice(0, 60), 'login_failed', clientIp(req)); return json(res, r.status, { error: r.error }); }
    audit(r.user.username, 'login', clientIp(req));
    return json(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(r.token, config.sessionDays * 86400) });
  }

  if (!user) return json(res, 401, { error: 'Please sign in.' });
  const requireAdmin = () => { if (user.role !== 'admin') throw new HttpError(403, 'Only administrators can do this.'); };

  // ── Session & account
  if ((m = route('POST', /^\/logout$/))) {
    logout(token); audit(user.username, 'logout');
    return json(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
  }
  if ((m = route('GET', /^\/me$/))) return json(res, 200, { user, version: config.version });
  if ((m = route('POST', /^\/me\/password$/))) {
    const { current, next } = await readJson(req, 10_000);
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
    if (!verifyPassword(String(current || ''), row.password_hash)) throw new HttpError(400, 'Your current password is incorrect.');
    const problem = passwordProblem(next); if (problem) throw new HttpError(400, problem);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), user.id);
    endUserSessions(user.id, token);
    audit(user.username, 'password_change', 'Own password');
    return json(res, 200, { ok: true });
  }

  // ── Dashboard
  if ((m = route('GET', /^\/overview$/))) {
    const s = contentState();
    return json(res, 200, {
      dirty: s.dirty, draftUpdatedAt: s.draftUpdatedAt, draftUpdatedBy: s.draftUpdatedBy, publishedAt: s.publishedAt, publishedBy: s.publishedBy,
      maintenance: getDoc('published').content.site.maintenance.enabled,
      enquiries: db.prepare("SELECT COUNT(*) n, SUM(status = 'new') fresh FROM enquiries WHERE status != 'archived'").get(),
      media: db.prepare('SELECT COUNT(*) n, COALESCE(SUM(size), 0) bytes FROM media').get(),
      revisions: db.prepare('SELECT COUNT(*) n FROM revisions').get().n,
      mail: (({ recipients, ready }) => ({ recipients, ready }))(publicMailSettings()),
      recent: db.prepare('SELECT at, username, action, detail FROM audit ORDER BY id DESC LIMIT 8').all(),
    });
  }

  // ── Content
  if ((m = route('GET', /^\/content$/))) return json(res, 200, contentState());
  if ((m = route('PUT', /^\/draft$/))) {
    const { content, baseUpdatedAt } = await readJson(req);
    const current = getDoc('draft');
    if (baseUpdatedAt && baseUpdatedAt !== current.updatedAt) {
      throw new HttpError(409, `${current.updatedBy || 'Someone'} saved the draft after you opened it. Reload to get their changes before saving.`);
    }
    const { value, errors } = cleanContent(content);
    if (errors.length) return json(res, 422, { error: 'Some fields need attention.', errors });
    putDoc('draft', value, user.username);
    return json(res, 200, contentState());
  }
  if ((m = route('POST', /^\/draft\/discard$/))) {
    putDoc('draft', getDoc('published').content, user.username);
    audit(user.username, 'draft_discard', 'Draft reset to the published version');
    return json(res, 200, contentState());
  }
  if ((m = route('POST', /^\/publish$/))) {
    const { note = '' } = await readJson(req, 10_000);
    const draft = getDoc('draft').content;
    const { value, errors } = cleanContent(draft);
    if (errors.length) return json(res, 422, { error: 'Some fields need attention.', errors });
    putDoc('published', value, user.username);
    db.prepare('INSERT INTO revisions (data, note, created_by) VALUES (?, ?, ?)').run(JSON.stringify(value), String(note).slice(0, 200), user.username);
    audit(user.username, 'publish', note);
    onPublish();
    return json(res, 200, contentState());
  }
  if ((m = route('POST', /^\/import$/))) {
    const { content } = await readJson(req);
    const { value, errors } = cleanContent(content);
    if (errors.length) return json(res, 422, { error: 'The imported file has problems.', errors });
    putDoc('draft', value, user.username);
    audit(user.username, 'import', 'Content imported into the draft');
    return json(res, 200, contentState());
  }

  // ── Revisions
  if ((m = route('GET', /^\/revisions$/))) {
    const pub = JSON.stringify(getDoc('published').content);
    const rows = db.prepare('SELECT id, note, created_at, created_by, data FROM revisions ORDER BY id DESC LIMIT 200').all();
    let liveMarked = false;
    return json(res, 200, rows.map(({ data, ...r }) => {
      const live = !liveMarked && data === pub; if (live) liveMarked = true;
      return { ...r, live };
    }));
  }
  if ((m = route('POST', /^\/revisions\/(\d+)\/restore$/))) {
    const row = db.prepare('SELECT data, created_at FROM revisions WHERE id = ?').get(toInt(m[1]));
    if (!row) throw new HttpError(404, 'That version no longer exists.');
    const { value } = cleanContent(JSON.parse(row.data));
    putDoc('draft', value, user.username);
    audit(user.username, 'restore', `Version #${m[1]} (${row.created_at}) copied into the draft`);
    return json(res, 200, contentState());
  }

  // ── Media
  if ((m = route('GET', /^\/media$/))) {
    const rows = db.prepare('SELECT id, file, original_name, mime, size, created_at, created_by FROM media ORDER BY id DESC').all();
    const draft = JSON.stringify(getDoc('draft').content), pub = JSON.stringify(getDoc('published').content);
    return json(res, 200, rows.map((r) => { const url = `/media/${r.file}`; return { ...r, url, used: draft.includes(`"${url}"`) || pub.includes(`"${url}"`) }; }));
  }
  if ((m = route('POST', /^\/media$/))) {
    const buf = await readBody(req, 10 * 1024 * 1024);
    if (!buf.length) throw new HttpError(400, 'The file is empty.');
    const kind = sniff(buf);
    if (!kind) throw new HttpError(415, 'Only PNG, JPEG, WebP, GIF, AVIF or ICO images can be uploaded.');
    const original = decodeURIComponent(String(req.headers['x-filename'] || 'upload')).replace(/[^\w .()-]/g, '_').slice(0, 120);
    const base = original.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'image';
    const file = `${base}-${createHash('sha256').update(buf).digest('hex').slice(0, 10)}${kind[0]}`;
    const existing = db.prepare('SELECT id FROM media WHERE file = ?').get(file);
    if (!existing) {
      writeFileSync(resolve(uploadsDir, file), buf);
      db.prepare('INSERT INTO media (file, original_name, mime, size, created_by) VALUES (?, ?, ?, ?, ?)').run(file, original, kind[1], buf.length, user.username);
      audit(user.username, 'media_upload', file);
    }
    return json(res, 201, { url: `/media/${file}`, file });
  }
  if ((m = route('DELETE', /^\/media\/(\d+)$/))) {
    const row = db.prepare('SELECT * FROM media WHERE id = ?').get(toInt(m[1]));
    if (!row) throw new HttpError(404, 'That file no longer exists.');
    const used = mediaUsage(`/media/${row.file}`);
    if (used.length) throw new HttpError(409, `This image is used in the ${used.join(' and ')} version of the page. Replace it there first.`);
    const inHistory = db.prepare('SELECT COUNT(*) n FROM revisions WHERE instr(data, ?) > 0').get(`"/media/${row.file}"`).n;
    db.prepare('DELETE FROM media WHERE id = ?').run(row.id);
    // Keep the file on disk if an older version still refers to it, so restoring that version works.
    if (!inHistory && existsSync(resolve(uploadsDir, row.file))) unlinkSync(resolve(uploadsDir, row.file));
    audit(user.username, 'media_delete', row.file);
    return json(res, 200, { ok: true });
  }

  // ── Enquiries
  if ((m = route('GET', /^\/enquiries$/))) {
    const status = new URL(req.url, 'http://x').searchParams.get('status');
    const rows = status && status !== 'all'
      ? db.prepare('SELECT * FROM enquiries WHERE status = ? ORDER BY id DESC LIMIT 1000').all(status)
      : db.prepare("SELECT * FROM enquiries WHERE status != 'archived' ORDER BY id DESC LIMIT 1000").all();
    return json(res, 200, rows);
  }
  if ((m = route('GET', /^\/enquiries\.csv$/))) {
    const rows = db.prepare('SELECT * FROM enquiries ORDER BY id DESC').all();
    const cols = ['id', 'created_at', 'status', 'name', 'email', 'phone', 'interest', 'company', 'message'];
    const body = '\ufeff' + [cols.join(','), ...rows.map((r) => cols.map((c) => csv(r[c])).join(','))].join('\r\n');
    audit(user.username, 'enquiries_export', `${rows.length} rows`);
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="enquiries.csv"', 'Cache-Control': 'no-store' });
    return res.end(body);
  }
  if ((m = route('PATCH', /^\/enquiries\/(\d+)$/))) {
    const { status } = await readJson(req, 1000);
    if (!['new', 'read', 'archived'].includes(status)) throw new HttpError(400, 'Unknown status.');
    db.prepare('UPDATE enquiries SET status = ? WHERE id = ?').run(status, toInt(m[1]));
    return json(res, 200, { ok: true });
  }
  if ((m = route('DELETE', /^\/enquiries\/(\d+)$/))) {
    db.prepare('DELETE FROM enquiries WHERE id = ?').run(toInt(m[1]));
    audit(user.username, 'enquiry_delete', `#${m[1]}`);
    return json(res, 200, { ok: true });
  }

  // ── Users (administrators only)
  if ((m = route('GET', /^\/users$/))) {
    requireAdmin();
    return json(res, 200, db.prepare('SELECT id, username, name, role, disabled, created_at, last_login_at FROM users ORDER BY username').all());
  }
  if ((m = route('POST', /^\/users$/))) {
    requireAdmin();
    const { username, name = '', role, password } = await readJson(req, 10_000);
    if (!/^[a-zA-Z0-9._-]{3,40}$/.test(String(username || ''))) throw new HttpError(400, 'Usernames are 3–40 letters, numbers, dots, dashes or underscores.');
    if (!ROLES.includes(role)) throw new HttpError(400, 'Choose a role.');
    const problem = passwordProblem(password); if (problem) throw new HttpError(400, problem);
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw new HttpError(409, 'That username is taken.');
    db.prepare('INSERT INTO users (username, name, role, password_hash) VALUES (?, ?, ?, ?)').run(username, String(name).slice(0, 100), role, hashPassword(password));
    audit(user.username, 'user_create', `${username} (${role})`);
    return json(res, 201, { ok: true });
  }
  if ((m = route('PATCH', /^\/users\/(\d+)$/))) {
    requireAdmin();
    const id = toInt(m[1]);
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!target) throw new HttpError(404, 'User not found.');
    const body = await readJson(req, 10_000);
    const changes = [];
    const admins = () => db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'admin' AND disabled = 0").get().n;
    if (body.name !== undefined) { db.prepare('UPDATE users SET name = ? WHERE id = ?').run(String(body.name).slice(0, 100), id); changes.push('name'); }
    if (body.role !== undefined && body.role !== target.role) {
      if (!ROLES.includes(body.role)) throw new HttpError(400, 'Unknown role.');
      if (target.role === 'admin' && admins() <= 1) throw new HttpError(400, 'There must always be at least one active administrator.');
      db.prepare('UPDATE users SET role = ? WHERE id = ?').run(body.role, id); changes.push(`role → ${body.role}`);
    }
    if (body.disabled !== undefined && !!body.disabled !== !!target.disabled) {
      if (id === user.id) throw new HttpError(400, 'You cannot disable your own account.');
      if (body.disabled && target.role === 'admin' && admins() <= 1) throw new HttpError(400, 'There must always be at least one active administrator.');
      db.prepare('UPDATE users SET disabled = ? WHERE id = ?').run(body.disabled ? 1 : 0, id);
      if (body.disabled) endUserSessions(id);
      changes.push(body.disabled ? 'disabled' : 'enabled');
    }
    if (body.password !== undefined) {
      const problem = passwordProblem(body.password); if (problem) throw new HttpError(400, problem);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(body.password), id);
      endUserSessions(id, id === user.id ? token : undefined);
      changes.push('password reset');
    }
    audit(user.username, 'user_update', `${target.username}: ${changes.join(', ') || 'no changes'}`);
    return json(res, 200, { ok: true });
  }
  if ((m = route('DELETE', /^\/users\/(\d+)$/))) {
    requireAdmin();
    const id = toInt(m[1]);
    if (id === user.id) throw new HttpError(400, 'You cannot delete your own account.');
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!target) throw new HttpError(404, 'User not found.');
    if (target.role === 'admin' && db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'admin' AND disabled = 0").get().n <= 1 && !target.disabled) {
      throw new HttpError(400, 'There must always be at least one active administrator.');
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    audit(user.username, 'user_delete', target.username);
    return json(res, 200, { ok: true });
  }

  // ── Email notifications (administrators only)
  if ((m = route('GET', /^\/settings\/mail$/))) { requireAdmin(); return json(res, 200, publicMailSettings()); }
  if ((m = route('PUT', /^\/settings\/mail$/))) {
    requireAdmin();
    const problems = saveMailSettings(await readJson(req, 10_000));
    if (problems.length) throw new HttpError(400, problems.join(' '));
    const s = publicMailSettings();
    audit(user.username, 'mail_settings', s.recipients ? `Enquiries emailed to ${s.recipients}` : 'Enquiry emails switched off (no recipients)');
    return json(res, 200, s);
  }
  if ((m = route('POST', /^\/settings\/mail\/test$/))) {
    requireAdmin();
    const { to } = await readJson(req, 2000);
    try {
      const sent = await sendTestEmail(to ? String(to).trim() : '');
      audit(user.username, 'mail_test', `Test email sent to ${sent.join(', ')}`);
      return json(res, 200, { ok: true, sent });
    } catch (err) {
      audit(user.username, 'mail_test', `Test email failed: ${err.message}`);
      throw new HttpError(502, `The test email could not be sent: ${err.message}`);
    }
  }

  // ── Activity log
  if ((m = route('GET', /^\/audit$/))) {
    return json(res, 200, db.prepare('SELECT id, at, username, action, detail FROM audit ORDER BY id DESC LIMIT 500').all());
  }

  throw new HttpError(404, 'Not found.');
}
