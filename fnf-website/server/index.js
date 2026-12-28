import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config, ROOT } from './config.js';
import { db, getDoc, uploadsDir } from './db.js';
import { sessionUser, COOKIE } from './auth.js';
import { renderPage, renderMaintenance } from './render.js';
import { handleAdminApi, setPublishHook } from './admin-api.js';
import { send, json, readJson, cookies, clientIp, serveFile, rateLimiter, HttpError, PUBLIC_CSP, ADMIN_CSP } from './http.js';
import { cleanContent } from './validate.js';
import { notifyEnquiry } from './mail.js';

const PUBLIC_DIR = resolve(ROOT, 'public');
const ADMIN_DIR = resolve(ROOT, 'admin');
const SHARED_DIR = resolve(ROOT, 'shared');

// Cache-busting token for /assets, changes whenever site.css or site.js change.
const assetVersion = createHash('sha256')
  .update(readFileSync(resolve(PUBLIC_DIR, 'site.css'))).update(readFileSync(resolve(PUBLIC_DIR, 'site.js')))
  .digest('hex').slice(0, 10);

// The published page is rendered once and kept until the next publish.
let cached = null;
setPublishHook(() => { cached = null; });
function publishedPage() {
  if (!cached) {
    const c = getDoc('published').content;
    const maintenance = c.site.maintenance.enabled;
    const html = maintenance ? renderMaintenance(c, assetVersion) : renderPage(c, { assetVersion });
    cached = { html: Buffer.from(html), etag: `"${createHash('sha1').update(html).digest('hex')}"`, status: maintenance ? 503 : 200 };
  }
  return cached;
}

const enquiryLimit = rateLimiter(5, 10 * 60 * 1000);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function submitEnquiry(req, res) {
  const c = getDoc('published').content.contact;
  if (!c.formEnabled || !c.show) throw new HttpError(403, 'Online enquiries are currently switched off.');
  const ip = clientIp(req);
  const b = await readJson(req, 20_000);
  if (b.website) return json(res, 200, { ok: true }); // honeypot: bots fill the hidden field
  if (!enquiryLimit(ip)) throw new HttpError(429, 'Too many enquiries from your connection. Please try again later.');
  const str = (v, max) => String(v ?? '').trim().slice(0, max);
  const e = { name: str(b.name, 100), email: str(b.email, 150), phone: str(b.phone, 30), interest: str(b.interest, 100), company: str(b.company, 150), message: str(b.message, 1500) };
  if (!e.name || !e.message) throw new HttpError(400, 'Please fill in your name and message.');
  if (!EMAIL.test(e.email)) throw new HttpError(400, 'Please enter a valid email address.');
  if (c.consentText && !b.consent) throw new HttpError(400, 'Please tick the consent box.');
  const { lastInsertRowid } = db.prepare('INSERT INTO enquiries (name, email, phone, interest, company, message, ip) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(e.name, e.email, e.phone, e.interest, e.company, e.message, ip);
  // Email in the background so the visitor is not kept waiting; the outcome is recorded on the enquiry.
  notifyEnquiry(Number(lastInsertRowid)).catch((err) => console.error(err));
  return json(res, 201, { ok: true });
}

function adminPreview(req, res, url) {
  const rev = url.searchParams.get('rev');
  let content, label;
  if (rev) {
    const row = db.prepare('SELECT data, created_at FROM revisions WHERE id = ?').get(Number(rev));
    if (!row) return send(res, 404, 'Version not found');
    content = cleanContent(JSON.parse(row.data)).value; label = `Preview of version #${rev} published ${row.created_at} UTC`;
  } else {
    content = getDoc('draft').content; label = 'Draft preview — visitors do not see these changes until you publish';
  }
  const banner = `<div style="position:sticky;top:0;z-index:100;background:#b7791f;color:#fff;font:600 13px/1.4 Arial,sans-serif;padding:9px 16px;text-align:center">${label.replace(/[<>&]/g, '')}</div>`;
  const html = renderPage(content, { assetVersion, banner });
  return send(res, 200, html, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': PUBLIC_CSP, 'X-Robots-Tag': 'noindex' });
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;
  const method = req.method;

  // ── Public site
  if ((method === 'GET' || method === 'HEAD') && (path === '/' || path === '/index.html')) {
    const page = publishedPage();
    if (req.headers['if-none-match'] === page.etag && page.status === 200) { res.writeHead(304, { ETag: page.etag }); return res.end(); }
    return send(res, page.status, page.html, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ETag: page.etag, 'Content-Security-Policy': PUBLIC_CSP });
  }
  if ((method === 'GET' || method === 'HEAD') && path.startsWith('/assets/')) {
    if (serveFile(req, res, PUBLIC_DIR, path.slice(8), { cache: url.search ? 'public, max-age=31536000, immutable' : 'no-cache' })) return;
  }
  if ((method === 'GET' || method === 'HEAD') && path.startsWith('/media/')) {
    // File names include a content hash, so they can be cached for a long time.
    if (serveFile(req, res, uploadsDir, path.slice(7), { cache: 'public, max-age=2592000', headers: { 'Content-Security-Policy': "default-src 'none'" } })) return;
  }
  if (method === 'POST' && path === '/api/enquiry') return submitEnquiry(req, res);
  if (method === 'GET' && (path === '/api/health' || path === '/version.txt')) {
    db.prepare('SELECT 1').get();
    return path === '/version.txt' ? send(res, 200, config.version + '\n', { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }) : json(res, 200, { ok: true, version: config.version });
  }
  if (method === 'GET' && path === '/robots.txt') return send(res, 200, 'User-agent: *\nDisallow: /admin\n', { 'Content-Type': 'text/plain' });

  // ── Admin
  if (path === '/admin') { res.writeHead(301, { Location: '/admin/' }); return res.end(); }
  if (path.startsWith('/admin/')) {
    const token = cookies(req)[COOKIE];
    const user = sessionUser(token);
    if (path.startsWith('/admin/api/')) {
      // Cross-site request protection: state-changing calls must carry our header
      // (which other sites cannot send without a CORS preflight we never allow).
      if (method !== 'GET' && method !== 'HEAD' && req.headers['x-fnf-admin'] !== '1') throw new HttpError(403, 'Missing admin header.');
      return handleAdminApi(req, res, path.slice(10), { user, token });
    }
    if (path === '/admin/preview') {
      if (!user) { res.writeHead(302, { Location: '/admin/' }); return res.end(); }
      return adminPreview(req, res, url);
    }
    const adminHeaders = { 'Content-Security-Policy': ADMIN_CSP, 'X-Robots-Tag': 'noindex' };
    if (path.startsWith('/admin/shared/') && serveFile(req, res, SHARED_DIR, path.slice(14), { headers: adminHeaders })) return;
    if (path !== '/admin/' && serveFile(req, res, ADMIN_DIR, path.slice(7), { headers: adminHeaders })) return;
    if (method === 'GET') { serveFile(req, res, ADMIN_DIR, 'index.html', { cache: 'no-store', headers: adminHeaders }); return; }
  }

  throw new HttpError(404, 'Not found');
}

const server = createServer(async (req, res) => {
  try {
    await handle(req, res);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error(err);
    if (res.headersSent) { res.end(); return; }
    const message = status === 500 ? 'Something went wrong on the server.' : err.message;
    if (req.url.startsWith('/api/') || req.url.startsWith('/admin/api/')) json(res, status, { error: message, ...(err.extra || {}) });
    else send(res, status, status === 404 ? 'Page not found' : message, { 'Content-Type': 'text/plain; charset=utf-8' });
  }
});
server.requestTimeout = 60_000;
server.listen(config.port, config.host, () => {
  const users = db.prepare('SELECT COUNT(*) n FROM users').get().n;
  console.log(`FNF site ${config.version} on http://${config.host}:${config.port} (data: ${config.dataDir})`);
  if (!users) console.log('No admin users yet. Create one with:  npm run create-admin -- <username>');
});

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 5000).unref(); });
