// Enquiry notification emails. The recipients and the sending account are set in
// the admin panel (Email notifications) and stored in the settings table.
import nodemailer from 'nodemailer';
import { db, getSetting, putSetting } from './db.js';

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

export const MAIL_DEFAULTS = {
  recipients: '',      // comma-separated; empty = no emails
  host: '', port: 465, security: 'ssl', user: '', pass: '',
  fromAddress: '', fromName: 'FNF Holdings website',
};

export const getMailSettings = () => ({ ...MAIL_DEFAULTS, ...getSetting('mail', {}) });

export const recipientList = (s) => s.recipients.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);

/** Settings as the admin panel sees them: never the password itself. */
export function publicMailSettings() {
  const { pass, ...rest } = getMailSettings();
  return { ...rest, hasPassword: !!pass, ready: !!(rest.host && (rest.fromAddress || rest.user)) };
}

/** Validate and store; returns a list of problems, empty when saved. */
export function saveMailSettings(input) {
  const cur = getMailSettings();
  const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
  const next = {
    recipients: str(input.recipients, 1000),
    host: str(input.host).toLowerCase(),
    port: Number(input.port) || 0,
    security: ['ssl', 'starttls', 'none'].includes(input.security) ? input.security : 'ssl',
    user: str(input.user),
    // An empty password box means "keep the saved one"; clearPassword removes it.
    pass: input.clearPassword ? '' : (input.pass ? String(input.pass).slice(0, 500) : cur.pass),
    fromAddress: str(input.fromAddress),
    fromName: str(input.fromName, 100).replace(/[\r\n"<>]/g, ''),
  };
  const problems = [];
  const bad = recipientList(next).filter((r) => !EMAIL.test(r));
  if (bad.length) problems.push(`Not a valid email address: ${bad.join(', ')}`);
  if (recipientList(next).length > 10) problems.push('Use at most 10 recipient addresses.');
  if (next.host && !/^[a-z0-9.-]+$/.test(next.host)) problems.push('The mail server name looks wrong (e.g. smtp.gmail.com).');
  if (next.host && (next.port < 1 || next.port > 65535)) problems.push('The port must be a number such as 465 or 587.');
  if (next.fromAddress && !EMAIL.test(next.fromAddress)) problems.push('The “send from” address is not a valid email address.');
  if (!problems.length) putSetting('mail', next);
  return problems;
}

function transport(s) {
  return nodemailer.createTransport({
    host: s.host, port: s.port,
    secure: s.security === 'ssl', requireTLS: s.security === 'starttls', ignoreTLS: s.security === 'none',
    auth: s.user ? { user: s.user, pass: s.pass } : undefined,
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
  });
}

async function send(s, to, { subject, text, html, replyTo }) {
  if (!s.host) throw new Error('The sending account is not set up (no mail server).');
  const from = s.fromAddress || s.user;
  if (!from) throw new Error('Set a “send from” address.');
  await transport(s).sendMail({ from: { name: s.fromName || 'Website', address: from }, to, subject, text, html, replyTo });
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export async function sendTestEmail(to) {
  const s = getMailSettings();
  const list = to ? [to] : recipientList(s);
  if (!list.length) throw new Error('Add a recipient address first.');
  await send(s, list, {
    subject: 'Test email from the FNF Holdings website',
    text: 'This is a test. Enquiry notifications from the website will arrive at this address.',
    html: '<p>This is a test. Enquiry notifications from the website will arrive at this address.</p>',
  });
  return list;
}

/** Email a stored enquiry to the configured recipients and record the outcome. */
export async function notifyEnquiry(id) {
  const s = getMailSettings();
  const to = recipientList(s);
  if (!to.length) return; // no recipients: notifications are off
  const e = db.prepare('SELECT * FROM enquiries WHERE id = ?').get(id);
  const rows = [['Name', e.name], ['Email', e.email], ['Phone', e.phone || '—'], ['Enquiry type', e.interest || '—'], ['Company / initiative', e.company || '—'], ['Received', `${e.created_at} UTC`]];
  try {
    await send(s, to, {
      subject: `New website enquiry: ${e.interest || 'General'} from ${e.name}`.replace(/[\r\n]+/g, ' ').slice(0, 200),
      replyTo: { name: e.name.replace(/[\r\n"<>]/g, ''), address: e.email },
      text: `${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nMessage:\n${e.message}\n\nReply to this email to answer ${e.name} directly.`,
      html: `<table cellpadding="6" style="border-collapse:collapse;font:14px Arial,sans-serif">${rows.map(([k, v]) => `<tr><td style="color:#637080">${esc(k)}</td><td><strong>${esc(v)}</strong></td></tr>`).join('')}</table>`
        + `<p style="font:14px Arial,sans-serif;color:#637080;margin-top:16px">Message</p><div style="font:14px/1.6 Arial,sans-serif;white-space:pre-wrap;border-left:3px solid #d4b36a;padding:4px 12px">${esc(e.message)}</div>`
        + `<p style="font:12px Arial,sans-serif;color:#8a94a0;margin-top:20px">Reply to this email to answer ${esc(e.name)} directly.</p>`,
    });
    db.prepare("UPDATE enquiries SET notified_at = datetime('now'), notify_error = NULL WHERE id = ?").run(id);
  } catch (err) {
    db.prepare('UPDATE enquiries SET notify_error = ? WHERE id = ?').run(String(err.message || err).slice(0, 300), id);
    console.error(`Enquiry #${id} email failed:`, err.message);
  }
}
