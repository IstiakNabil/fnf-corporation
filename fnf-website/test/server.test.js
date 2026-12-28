// End-to-end test: boots the real server on a throwaway data folder and drives
// it over HTTP the way the admin panel and the public page do.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA = mkdtempSync(join(tmpdir(), 'fnf-test-'));
const env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), NODE_ENV: 'test' };
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];
let server, cookie = '';

async function req(method, path, { body, headers = {}, admin = true, raw } = {}) {
  const h = { ...headers };
  if (cookie) h.Cookie = cookie;
  if (admin) h['X-FNF-Admin'] = '1';
  if (body !== undefined && !raw) h['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers: h, body: raw ? body : body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, text, json, headers: res.headers };
}

before(async () => {
  execFileSync(NODE[0], [NODE[1], resolve(ROOT, 'scripts/create-admin.js'), 'owner'], { env: { ...env, ADMIN_PASSWORD: 'correct-horse-battery' } });
  server = spawn(NODE[0], [NODE[1], resolve(ROOT, 'server/index.js')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, fail) => { server.stdout.on('data', (d) => String(d).includes('FNF site') && ok()); server.on('exit', fail); });
});
after(async () => {
  if (server && server.exitCode === null) await new Promise((ok) => { server.on('exit', ok); server.kill(); });
  rmSync(DATA, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('public page renders the seeded content with images as files', async () => {
  const r = await req('GET', '/', { admin: false });
  assert.equal(r.status, 200);
  assert.match(r.text, /Building businesses\.<br><em>Creating legacy\.<\/em>/);
  assert.match(r.text, /src="\/media\/tower\.jpg"/);
  assert.ok(!r.text.includes('base64'), 'no inline images');
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal((await req('GET', '/media/tower.jpg', { admin: false })).status, 200);
  assert.equal((await req('GET', '/media/..%2f..%2fsite.db', { admin: false })).status, 404);
  assert.equal((await req('GET', '/api/health', { admin: false })).json.ok, true);
});

test('admin API requires a session, and the admin header for changes', async () => {
  assert.equal((await req('GET', '/admin/api/content')).status, 401);
  assert.equal((await req('GET', '/admin/preview')).status, 302);
  assert.equal((await req('POST', '/admin/api/login', { body: { username: 'owner', password: 'nope-nope-nope' } })).status, 401);
  const login = await req('POST', '/admin/api/login', { body: { username: 'owner', password: 'correct-horse-battery' } });
  assert.equal(login.status, 200);
  assert.match(login.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal((await req('POST', '/admin/api/publish', { body: {}, admin: false })).status, 403);
});

test('draft edits are invisible until published, and history can restore', async () => {
  const { json: doc } = await req('GET', '/admin/api/content');
  const draft = structuredClone(doc.draft);
  draft.hero.title = 'Hello *world*';
  draft.faq.show = false;
  const saved = await req('PUT', '/admin/api/draft', { body: { content: draft, baseUpdatedAt: doc.draftUpdatedAt } });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.dirty, true);

  // A second editor with a stale copy is stopped instead of overwriting.
  assert.equal((await req('PUT', '/admin/api/draft', { body: { content: draft, baseUpdatedAt: doc.draftUpdatedAt } })).status, 409);

  assert.match((await req('GET', '/', { admin: false })).text, /Creating legacy/);
  assert.match((await req('GET', '/admin/preview')).text, /Hello <em>world<\/em>/);

  assert.equal((await req('POST', '/admin/api/publish', { body: { note: 'test' } })).status, 200);
  const live = (await req('GET', '/', { admin: false })).text;
  assert.match(live, /Hello <em>world<\/em>/);
  assert.ok(!live.includes('id="faq"'), 'hidden section is not rendered');

  const revs = (await req('GET', '/admin/api/revisions')).json;
  assert.equal(revs.length, 2);
  assert.ok(revs[0].live);
  await req('POST', `/admin/api/revisions/${revs[1].id}/restore`, { body: {} });
  await req('POST', '/admin/api/publish', { body: { note: 'rollback' } });
  assert.match((await req('GET', '/', { admin: false })).text, /Creating legacy/);
});

test('validation rejects unsafe values with field paths', async () => {
  const { json: doc } = await req('GET', '/admin/api/content');
  const bad = structuredClone(doc.draft);
  bad.hero.buttons[0].href = 'javascript:alert(1)';
  bad.theme.gold = 'red; background:url(x)';
  bad.portfolio.companies[1].id = bad.portfolio.companies[0].id;
  const r = await req('PUT', '/admin/api/draft', { body: { content: bad, baseUpdatedAt: doc.draftUpdatedAt } });
  assert.equal(r.status, 422);
  const paths = r.json.errors.map((e) => e.path);
  assert.ok(paths.includes('hero.buttons.0.href'));
  assert.ok(paths.includes('theme.gold'));
  assert.ok(paths.includes('portfolio.companies.1.id'));
});

test('text is escaped on the page', async () => {
  const { json: doc } = await req('GET', '/admin/api/content');
  const d = structuredClone(doc.draft);
  d.about.intro = '<script>alert(1)</script>';
  await req('PUT', '/admin/api/draft', { body: { content: d, baseUpdatedAt: doc.draftUpdatedAt } });
  const html = (await req('GET', '/admin/preview')).text;
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  await req('POST', '/admin/api/draft/discard', { body: {} });
});

test('media upload sniffs file types', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6300010000000500010d0a2db40000000049454e44ae426082', 'hex');
  const up = await req('POST', '/admin/api/media', { raw: true, body: png, headers: { 'Content-Type': 'image/png', 'X-Filename': 'dot.png' } });
  assert.equal(up.status, 201);
  assert.match(up.json.url, /^\/media\/dot-[0-9a-f]{10}\.png$/);
  assert.equal((await req('GET', up.json.url, { admin: false })).status, 200);
  const html = await req('POST', '/admin/api/media', { raw: true, body: Buffer.from('<svg onload=alert(1)>'), headers: { 'Content-Type': 'image/png', 'X-Filename': 'x.png' } });
  assert.equal(html.status, 415);
  const used = (await req('GET', '/admin/api/media')).json.find((m) => m.file === 'tower.jpg');
  assert.equal((await req('DELETE', `/admin/api/media/${used.id}`)).status, 409);
});

test('enquiry form stores submissions, with honeypot and validation', async () => {
  const ok = await req('POST', '/api/enquiry', { admin: false, body: { name: 'Ada', email: 'ada@example.com', interest: 'Corporate enquiry', message: 'Hello', consent: true } });
  assert.equal(ok.status, 201);
  assert.equal((await req('POST', '/api/enquiry', { admin: false, body: { name: 'Ada', email: 'bad', message: 'x', consent: true } })).status, 400);
  assert.equal((await req('POST', '/api/enquiry', { admin: false, body: { name: 'Bot', email: 'b@b.co', message: 'spam', website: 'http://spam' } })).status, 200);
  const list = (await req('GET', '/admin/api/enquiries')).json;
  assert.equal(list.length, 1);
  assert.equal(list[0].status, 'new');
  assert.match((await req('GET', '/admin/api/enquiries.csv')).text, /ada@example\.com/);
});

test('users: roles are enforced and the last admin is protected', async () => {
  assert.equal((await req('POST', '/admin/api/users', { body: { username: 'editor1', role: 'editor', password: 'short' } })).status, 400);
  assert.equal((await req('POST', '/admin/api/users', { body: { username: 'editor1', role: 'editor', password: 'editor-password-1' } })).status, 201);
  const me = (await req('GET', '/admin/api/users')).json.find((u) => u.username === 'owner');
  assert.equal((await req('PATCH', `/admin/api/users/${me.id}`, { body: { role: 'editor' } })).status, 400);
  const ownerCookie = cookie; cookie = '';
  await req('POST', '/admin/api/login', { body: { username: 'editor1', password: 'editor-password-1' } });
  assert.equal((await req('GET', '/admin/api/users')).status, 403);
  assert.equal((await req('GET', '/admin/api/content')).status, 200);
  cookie = ownerCookie;
});

// A tiny stand-in SMTP server that records what it receives.
function fakeSmtp() {
  const messages = [];
  let connections = 0;
  const srv = createServer((sock) => {
    connections++;
    let data = false, buf = '', msg = '';
    sock.write('220 test ESMTP\r\n');
    sock.on('data', (chunk) => {
      buf += chunk.toString();
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (data) {
          if (line === '.') { data = false; messages.push(msg); msg = ''; sock.write('250 OK queued\r\n'); } else msg += line + '\n';
          continue;
        }
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === 'EHLO' || cmd === 'HELO') sock.write('250-test\r\n250 8BITMIME\r\n');
        else if (cmd === 'DATA') { data = true; sock.write('354 go ahead\r\n'); }
        else if (cmd === 'QUIT') sock.end('221 bye\r\n');
        else sock.write('250 OK\r\n');
      }
    });
  });
  return { srv, messages, get connections() { return connections; } };
}
const until = async (fn) => { for (let i = 0; i < 50 && !fn(); i++) await new Promise((r) => setTimeout(r, 100)); };

test('enquiry emails go to the address set in the admin panel, and nowhere when it is empty', async () => {
  const smtp = fakeSmtp();
  await new Promise((r) => smtp.srv.listen(0, '127.0.0.1', r));
  const port = smtp.srv.address().port;
  try {
    // No recipient: an enquiry sends nothing.
    assert.equal((await req('PUT', '/admin/api/settings/mail', { body: { recipients: '', host: '127.0.0.1', port, security: 'none', fromAddress: 'web@example.com' } })).status, 200);
    await req('POST', '/api/enquiry', { admin: false, body: { name: 'Quiet', email: 'q@example.com', message: 'No mail please', consent: true } });
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(smtp.connections, 0);

    // Bad recipient is refused.
    assert.equal((await req('PUT', '/admin/api/settings/mail', { body: { recipients: 'not-an-email', host: '127.0.0.1', port, security: 'none' } })).status, 400);

    // With a recipient, the enquiry is emailed with Reply-To set to the visitor.
    const saved = await req('PUT', '/admin/api/settings/mail', { body: { recipients: 'owner@example.com', host: '127.0.0.1', port, security: 'none', fromAddress: 'web@example.com', pass: 'secret-pass' } });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.pass, undefined, 'password is never sent back');
    assert.equal(saved.json.hasPassword, true);
    await req('POST', '/api/enquiry', { admin: false, body: { name: 'Grace', email: 'grace@example.com', interest: 'Business partnership', message: 'Hello from the test', consent: true } });
    await until(() => smtp.messages.length === 1);
    const mail = smtp.messages[0];
    assert.match(mail, /^To: owner@example\.com/m);
    assert.match(mail, /^Reply-To: Grace <grace@example\.com>/m);
    assert.match(mail, /Subject: New website enquiry: Business partnership from Grace/);
    assert.match(mail, /Hello from the test/);
    const list = (await req('GET', '/admin/api/enquiries')).json;
    const grace = (await req('GET', '/admin/api/enquiries')).json.find((e) => e.name === 'Grace');
    assert.ok(grace.notified_at, 'enquiry is marked as emailed');
    assert.ok(list.find((e) => e.name === 'Quiet').notified_at === null);

    // Test email button.
    const t = await req('POST', '/admin/api/settings/mail/test', { body: {} });
    assert.equal(t.status, 200);
    await until(() => smtp.messages.length === 2);
    assert.match(smtp.messages[1], /Subject: Test email from the FNF Holdings website/);

    // Editors cannot see or change email settings.
    const ownerCookie = cookie; cookie = '';
    await req('POST', '/admin/api/login', { body: { username: 'editor1', password: 'editor-password-1' } });
    assert.equal((await req('GET', '/admin/api/settings/mail')).status, 403);
    cookie = ownerCookie;
  } finally { smtp.srv.close(); }
});

test('leadership section: added after About for existing sites, rendered once it has people', async () => {
  const { json: doc } = await req('GET', '/admin/api/content');
  // Content saved before the section existed: no leadership key, not in the order.
  const old = structuredClone(doc.draft);
  delete old.leadership;
  old.site.sectionOrder = old.site.sectionOrder.filter((k) => k !== 'leadership');
  const imported = await req('POST', '/admin/api/import', { body: { content: old } });
  assert.equal(imported.status, 200);
  const order = imported.json.draft.site.sectionOrder;
  assert.equal(order[order.indexOf('about') + 1], 'leadership');
  assert.equal(imported.json.draft.leadership.show, false);
  assert.equal(imported.json.draft.leadership.colors.band, '#081d38', 'new colour fields start from their defaults');

  const d = structuredClone(imported.json.draft);
  d.leadership.show = true;
  d.leadership.colors.band = '#00a651';
  d.leadership.colors.highlight = '#00a651';
  d.leadership.members = [{ photo: '/media/fnf.webp', name: 'Jane Doe', role: 'Managing Director', message: 'First paragraph with *a highlight*.\n\nSecond <b>paragraph</b>.' }];
  await req('PUT', '/admin/api/draft', { body: { content: d, baseUpdatedAt: imported.json.draftUpdatedAt } });
  const html = (await req('GET', '/admin/preview')).text;
  assert.match(html, /id="leadership"/);
  assert.match(html, /<p>First paragraph with <strong>a highlight<\/strong>\.<\/p><p>Second &lt;b&gt;paragraph&lt;\/b&gt;\.<\/p>/);
  assert.match(html, /<strong>Jane Doe<\/strong><span>Managing Director<\/span>/);
  assert.match(html, /--lead-band:#00a651/);
  assert.match(html, /--lead-hl:#00a651/);
  assert.ok(html.indexOf('id="about"') < html.indexOf('id="leadership"') && html.indexOf('id="leadership"') < html.indexOf('id="group"'));
  await req('POST', '/admin/api/draft/discard', { body: {} });
});

test('maintenance mode replaces the public page', async () => {
  const { json: doc } = await req('GET', '/admin/api/content');
  const d = structuredClone(doc.draft);
  d.site.maintenance.enabled = true;
  await req('PUT', '/admin/api/draft', { body: { content: d, baseUpdatedAt: doc.draftUpdatedAt } });
  await req('POST', '/admin/api/publish', { body: {} });
  const r = await req('GET', '/', { admin: false });
  assert.equal(r.status, 503);
  assert.match(r.text, /be back shortly/);
});
