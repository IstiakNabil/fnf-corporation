import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, existsSync } from 'node:fs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const versionFile = resolve(ROOT, 'VERSION');

export const config = {
  port: Number(env.PORT || 3000),
  host: env.HOST || '127.0.0.1',
  dataDir: resolve(env.DATA_DIR || resolve(ROOT, 'data')),
  production: env.NODE_ENV === 'production',
  // Behind nginx: take the client IP from X-Forwarded-For.
  trustProxy: env.TRUST_PROXY === '1',
  // Secure cookies need HTTPS; on by default in production.
  secureCookies: env.COOKIE_SECURE ? env.COOKIE_SECURE === '1' : env.NODE_ENV === 'production',
  sessionDays: Number(env.SESSION_DAYS || 7),
  version: existsSync(versionFile) ? readFileSync(versionFile, 'utf8').trim() : 'dev',
};
