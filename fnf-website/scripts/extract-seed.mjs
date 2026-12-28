// One-off migration: pulls the base64 images embedded in the original static
// index.html out into seed/media so the backend can serve them as files.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const src = readFileSync(process.argv[2] || 'index.html', 'utf8');
const m = src.match(/<script id="embedded-assets" type="application\/json">([\s\S]*?)<\/script>/);
if (!m) throw new Error('embedded-assets block not found');
const assets = JSON.parse(m[1]);
mkdirSync('seed/media', { recursive: true });
const ext = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' };
for (const [key, uri] of Object.entries(assets)) {
  const [, mime, b64] = uri.match(/^data:([^;]+);base64,(.*)$/);
  const file = `${key}.${ext[mime]}`;
  writeFileSync(`seed/media/${file}`, Buffer.from(b64, 'base64'));
  console.log(file, mime);
}
