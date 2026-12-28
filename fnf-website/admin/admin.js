// FNF website admin panel. Forms are generated from shared/schema.js, so every
// field defined there is editable here without further code.
import { schema, emptyValue, getPath } from './shared/schema.js';

// ───────────────────────── helpers
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'value') n.value = v;
    else if (k === 'checked') n.checked = !!v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return n;
}
const clone = (v) => JSON.parse(JSON.stringify(v));
const fmtDate = (s) => { if (!s) return '—'; const d = new Date(/Z$|T/.test(s) ? s : s.replace(' ', 'T') + 'Z'); return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); };
const fmtBytes = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

function toast(msg, kind = '') {
  const t = el('div', { class: `toast ${kind}`, text: msg });
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), kind === 'bad' ? 7000 : 3500);
}

class ApiError extends Error { constructor(status, data) { super(data.error || `Request failed (${status})`); this.status = status; this.data = data; } }
async function api(method, path, body, { raw = false, headers = {} } = {}) {
  const opts = { method, headers: { 'X-FNF-Admin': '1', ...headers }, credentials: 'same-origin' };
  if (body !== undefined) {
    if (raw) opts.body = body;
    else { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  }
  const res = await fetch('/admin/api' + path, opts);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') { state.user = null; renderLogin(); throw new ApiError(401, data); }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

function modal({ title, body, actions = [], wide = false, onClose }) {
  const close = () => { back.remove(); document.removeEventListener('keydown', esc); onClose?.(); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const back = el('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === back) close(); } },
    el('div', { class: `modal ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-modal': 'true' },
      el('header', {}, el('h3', { text: title }), el('button', { class: 'btn ghost icon', 'aria-label': 'Close', onclick: close, text: '✕' })),
      el('div', { class: 'mbody' }, body),
      actions.length ? el('footer', {}, actions) : null));
  document.body.append(back);
  document.addEventListener('keydown', esc);
  setTimeout(() => back.querySelector('input,textarea,select,button.primary')?.focus(), 30);
  return close;
}

function confirmDialog(message, { title = 'Please confirm', confirm = 'Confirm', danger = false } = {}) {
  return new Promise((done) => {
    let result = false;
    const close = modal({
      title, body: el('p', { text: message }), onClose: () => done(result),
      actions: [el('button', { class: 'btn', text: 'Cancel', onclick: () => close() }),
        el('button', { class: `btn ${danger ? 'danger' : 'primary'}`, text: confirm, onclick: () => { result = true; close(); } })],
    });
  });
}

/** fields: [{name,label,type,options,value,help}] → Promise<values|null> */
function formDialog(title, fields, submit = 'Save') {
  return new Promise((done) => {
    let result = null;
    const inputs = {};
    const form = el('form', { onsubmit: (e) => { e.preventDefault(); result = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value])); close(); } },
      fields.map((f) => {
        const i = f.type === 'select'
          ? el('select', { id: `fd-${f.name}` }, f.options.map((o) => el('option', { value: o.value, text: o.label })))
          : f.type === 'textarea' ? el('textarea', { id: `fd-${f.name}`, rows: 3 }) : el('input', { id: `fd-${f.name}`, type: f.type || 'text', autocomplete: 'off', required: f.required });
        if (f.value != null) i.value = f.value;
        inputs[f.name] = i;
        return el('div', { class: 'field' }, el('label', { class: 'lbl', for: `fd-${f.name}`, text: f.label }), i, f.help ? el('div', { class: 'help', text: f.help }) : null);
      }),
      el('button', { type: 'submit', hidden: true }));
    const close = modal({
      title, body: form, onClose: () => done(result),
      actions: [el('button', { class: 'btn', text: 'Cancel', onclick: () => close() }), el('button', { class: 'btn primary', text: submit, onclick: () => form.requestSubmit() })],
    });
  });
}

// ───────────────────────── state
const state = {
  user: null,
  doc: null,          // server content state {draft, published, draftUpdatedAt, ...}
  draft: null,        // working copy being edited
  unsaved: false,
  errors: [],         // validation errors from the last save
  newEnquiries: 0,
};
const sectionFields = schema.fields;
const isAdmin = () => state.user?.role === 'admin';

function setDoc(doc) {
  state.doc = doc; state.draft = clone(doc.draft); state.unsaved = false; state.errors = [];
}
function markChanged() {
  if (!state.unsaved) { state.unsaved = true; renderTopbar(); }
  updateSideChanges();
}
window.addEventListener('beforeunload', (e) => { if (state.unsaved) { e.preventDefault(); e.returnValue = ''; } });
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's' && state.user) { e.preventDefault(); saveDraft(); } });

async function loadContent() { setDoc(await api('GET', '/content')); }
async function refreshCounts() {
  try { const o = await api('GET', '/overview'); state.newEnquiries = o.enquiries.fresh || 0; renderSide(); } catch { /* ignore */ }
}

async function saveDraft({ quiet = false } = {}) {
  if (!state.draft) return false;
  try {
    const doc = await api('PUT', '/draft', { content: state.draft, baseUpdatedAt: state.doc.draftUpdatedAt });
    setDoc(doc);
    if (!quiet) toast('Draft saved. Use Preview to check it, then Publish.', 'ok');
    route(); return true;
  } catch (err) {
    if (err.status === 422) { state.errors = err.data.errors || []; toast('Some fields need attention before saving.', 'bad'); route(); }
    else toast(err.message, 'bad');
    return false;
  }
}

async function publish() {
  if (state.unsaved && !(await saveDraft({ quiet: true }))) return;
  const v = await formDialog('Publish changes', [{ name: 'note', label: 'What changed? (optional, shown in History)', type: 'text' }], 'Publish now');
  if (!v) return;
  try { setDoc(await api('POST', '/publish', { note: v.note })); toast('Published. Visitors now see the new version.', 'ok'); route(); } catch (err) {
    if (err.status === 422) { state.errors = err.data.errors || []; route(); }
    toast(err.message, 'bad');
  }
}

async function discardDraft() {
  if (!(await confirmDialog('This throws away all draft changes and goes back to what is currently published.', { confirm: 'Discard changes', danger: true }))) return;
  try { setDoc(await api('POST', '/draft/discard')); toast('Draft reset to the published version.'); route(); } catch (err) { toast(err.message, 'bad'); }
}

// ───────────────────────── layout
const app = document.getElementById('app');
let side, topbar, view;

function renderShell() {
  side = el('aside', { class: 'side' });
  topbar = el('div', { class: 'topbar' });
  view = el('div', { class: 'view' });
  app.replaceChildren(el('div', { class: 'shell' }, side, el('div', { class: 'main' }, topbar, view)));
  renderSide();
}

function navLink(hash, icon, label, extra) {
  const active = location.hash === hash || (hash !== '#/' && location.hash.startsWith(hash + '/'));
  return el('a', { href: hash, class: active ? 'active' : '', onclick: () => side.classList.remove('open') }, el('span', { class: 'ic', text: icon }), label, extra);
}

function sectionChanged(key) {
  return state.draft && state.doc && JSON.stringify(state.draft[key]) !== JSON.stringify(state.doc.published[key]);
}
function updateSideChanges() {
  side?.querySelectorAll('[data-sec]').forEach((a) => {
    const key = a.dataset.sec; a.querySelector('.chg')?.remove();
    if (sectionChanged(key)) a.append(el('span', { class: 'chg', title: 'Not yet published' }));
  });
}

function renderSide() {
  if (!side) return;
  const cur = location.hash;
  side.replaceChildren(
    el('div', { class: 'brand' }, el('strong', { text: 'FNF Holdings' }), el('span', { text: 'Website admin' })),
    el('nav', {},
      navLink('#/', '⌂', 'Dashboard'),
      el('div', { class: 'group', text: 'Page content' }),
      sectionFields.map((f) => {
        const a = el('a', { href: `#/content/${f.key}`, 'data-sec': f.key, class: `sub ${cur === `#/content/${f.key}` ? 'active' : ''} ${f.section && state.draft && !state.draft[f.key].show ? 'off' : ''}`, onclick: () => side.classList.remove('open') },
          el('span', { class: 'ic', text: f.icon || '•' }), f.label);
        return a;
      }),
      el('div', { class: 'group', text: 'Manage' }),
      navLink('#/media', '▣', 'Media library'),
      navLink('#/enquiries', '✉', 'Enquiries', state.newEnquiries ? el('span', { class: 'badge', text: state.newEnquiries }) : null),
      navLink('#/history', '↺', 'Version history'),
      isAdmin() ? navLink('#/email', '✆', 'Email notifications') : null,
      isAdmin() ? navLink('#/users', '☺', 'Users') : null,
      navLink('#/activity', '≡', 'Activity log'),
      navLink('#/account', '⚿', 'Account & backup'),
    ),
    el('div', { class: 'me' }, el('div', {}, el('strong', { text: state.user.name || state.user.username }), el('span', { text: state.user.role === 'admin' ? 'Administrator' : 'Editor' })),
      el('button', { text: 'Sign out', onclick: signOut })),
  );
  updateSideChanges();
}

let pageTitle = '';
function renderTopbar() {
  if (!topbar) return;
  const d = state.doc;
  const status = [];
  if (state.unsaved) status.push(el('span', { class: 'pill warn', text: 'Unsaved changes' }));
  else if (d?.dirty) status.push(el('span', { class: 'pill warn', text: 'Draft not published' }));
  else if (d) status.push(el('span', { class: 'pill ok', text: 'Live is up to date' }));
  if (d?.published?.site?.maintenance?.enabled) status.push(el('span', { class: 'pill bad', text: 'Maintenance mode on' }));
  topbar.replaceChildren(...[
    el('button', { class: 'btn hamb', text: '☰', onclick: () => side.classList.toggle('open'), 'aria-label': 'Menu' }),
    el('h1', { text: pageTitle }),
    el('div', { class: 'status' }, status),
    el('a', { class: 'btn', href: '/', target: '_blank', text: 'View site ↗' }),
    el('button', { class: 'btn', text: 'Preview draft', title: 'Saves, then opens the draft in a new tab', onclick: async () => { const w = window.open('about:blank', '_blank'); if (state.unsaved && !(await saveDraft({ quiet: true }))) { w?.close(); return; } if (w) w.location = '/admin/preview'; } }),
    (d?.dirty || state.unsaved) ? el('button', { class: 'btn ghost', text: 'Discard', title: 'Throw away draft changes', onclick: discardDraft }) : null,
    el('button', { class: 'btn', text: 'Save draft', disabled: !state.unsaved, onclick: () => saveDraft() }),
    el('button', { class: 'btn gold', text: 'Publish', disabled: !(d?.dirty || state.unsaved), onclick: publish }),
  ].filter(Boolean));
}

function setPage(title, ...content) {
  pageTitle = title; document.title = `${title} · FNF admin`;
  renderTopbar();
  view.replaceChildren(...content.filter(Boolean));
  window.scrollTo(0, 0);
}

// ───────────────────────── router
async function route() {
  if (!state.user) return;
  const hash = location.hash || '#/';
  renderSide();
  const [, page, arg] = hash.match(/^#\/([^/]*)\/?(.*)$/) || [];
  try {
    if (!page) return viewDashboard();
    if (page === 'content') return viewSection(arg || sectionFields[0].key);
    if (page === 'media') return viewMedia();
    if (page === 'enquiries') return viewEnquiries(arg || 'inbox');
    if (page === 'history') return viewHistory();
    if (page === 'users' && isAdmin()) return viewUsers();
    if (page === 'email' && isAdmin()) return viewEmail();
    if (page === 'activity') return viewActivity();
    if (page === 'account') return viewAccount();
    location.hash = '#/';
  } catch (err) { if (err.status !== 401) setPage('Error', el('div', { class: 'errors-box', text: err.message })); }
}
window.addEventListener('hashchange', route);

// ───────────────────────── login
function renderLogin() {
  side = topbar = view = null;
  const err = el('div', { class: 'err', role: 'alert' });
  const u = el('input', { type: 'text', id: 'u', autocomplete: 'username', required: true });
  const p = el('input', { type: 'password', id: 'p', autocomplete: 'current-password', required: true });
  const btn = el('button', { class: 'btn primary', type: 'submit', text: 'Sign in' });
  app.replaceChildren(el('div', { class: 'login' }, el('form', {
    onsubmit: async (e) => {
      e.preventDefault(); err.textContent = ''; btn.disabled = true;
      try { await api('POST', '/login', { username: u.value, password: p.value }); await start(); } catch (x) { err.textContent = x.message; p.select(); } finally { btn.disabled = false; }
    },
  }, el('h1', { text: 'Website admin' }), el('p', { text: 'FNF Holdings Limited' }), err,
  el('div', { class: 'field' }, el('label', { class: 'lbl', for: 'u', text: 'Username' }), u),
  el('div', { class: 'field' }, el('label', { class: 'lbl', for: 'p', text: 'Password' }), p), btn)));
  u.focus();
}

async function signOut() {
  if (state.unsaved && !(await confirmDialog('You have unsaved changes. Sign out anyway?', { confirm: 'Sign out', danger: true }))) return;
  state.unsaved = false;
  await api('POST', '/logout').catch(() => {});
  state.user = null; renderLogin();
}

// ───────────────────────── dashboard
async function viewDashboard() {
  const o = await api('GET', '/overview');
  state.newEnquiries = o.enquiries.fresh || 0; renderSide();
  const d = state.doc;
  setPage('Dashboard',
    el('div', { class: 'grid g4' },
      el('div', { class: 'card' }, el('div', { class: 'metric-l', text: 'Website' }), el('div', { class: 'metric', style: 'font-size:18px;margin:6px 0' }, d.published.site.maintenance.enabled ? el('span', { class: 'pill bad', text: 'Maintenance' }) : el('span', { class: 'pill ok', text: 'Live' })),
        el('div', { class: 'small muted', text: `Published ${fmtDate(o.publishedAt)}${o.publishedBy ? ' by ' + o.publishedBy : ''}` })),
      el('div', { class: 'card' }, el('div', { class: 'metric-l', text: 'Draft' }), el('div', { class: 'metric', style: 'font-size:18px;margin:6px 0' }, o.dirty || state.unsaved ? el('span', { class: 'pill warn', text: 'Changes waiting' }) : el('span', { class: 'pill ok', text: 'Same as live' })),
        el('div', { class: 'small muted', text: `Saved ${fmtDate(o.draftUpdatedAt)}${o.draftUpdatedBy ? ' by ' + o.draftUpdatedBy : ''}` })),
      el('a', { class: 'card', href: '#/enquiries', style: 'text-decoration:none;color:inherit' }, el('div', { class: 'metric-l', text: 'New enquiries' }), el('div', { class: 'metric', text: o.enquiries.fresh || 0 }), el('div', { class: 'small muted', text: `${o.enquiries.n} in inbox` })),
      el('a', { class: 'card', href: '#/media', style: 'text-decoration:none;color:inherit' }, el('div', { class: 'metric-l', text: 'Media library' }), el('div', { class: 'metric', text: o.media.n }), el('div', { class: 'small muted', text: `${fmtBytes(o.media.bytes)} · ${o.revisions} published versions` })),
    ),
    el('div', { class: 'card' }, el('h2', { text: 'Edit the page' }), el('p', { class: 'sub', text: 'Every section of the landing page. Changes are saved as a draft first; nothing goes live until you press Publish.' }),
      el('div', { class: 'section-cards' }, sectionFields.map((f) => el('a', { href: `#/content/${f.key}` },
        el('strong', {}, `${f.icon || ''}  ${f.label}`, f.section && !state.draft[f.key].show ? el('span', { class: 'pill plain', style: 'margin-left:6px', text: 'hidden' }) : null),
        el('span', { text: f.description || '' }))))),
    el('div', { class: 'card' }, el('div', { class: 'row' }, el('h2', { text: 'Recent activity' }), el('span', { class: 'spacer' }), el('a', { href: '#/activity', text: 'See all' })),
      activityTable(o.recent)),
  );
}

const ACTIONS = { login: 'Signed in', login_failed: 'Failed sign-in', logout: 'Signed out', publish: 'Published', draft_discard: 'Discarded draft', restore: 'Restored a version', import: 'Imported content', media_upload: 'Uploaded image', media_delete: 'Deleted image', enquiry_delete: 'Deleted enquiry', enquiries_export: 'Exported enquiries', user_create: 'Added user', user_update: 'Changed user', user_delete: 'Deleted user', password_change: 'Changed password', seed: 'Site set up', mail_settings: 'Changed email settings', mail_test: 'Test email' };
function activityTable(rows) {
  if (!rows.length) return el('p', { class: 'muted', text: 'Nothing yet.' });
  return el('div', { class: 'table-wrap' }, el('table', {}, el('thead', {}, el('tr', {}, el('th', { text: 'When' }), el('th', { text: 'Who' }), el('th', { text: 'What' }), el('th', { text: 'Details' }))),
    el('tbody', {}, rows.map((r) => el('tr', {}, el('td', { class: 'small', text: fmtDate(r.at) }), el('td', { text: r.username || '—' }), el('td', { text: ACTIONS[r.action] || r.action }), el('td', { class: 'small muted', text: r.detail || '' }))))));
}

// ───────────────────────── content editor
function errorsFor(prefix) { return state.errors.filter((e) => e.path === prefix || e.path.startsWith(prefix + '.')); }

function viewSection(key) {
  const field = sectionFields.find((f) => f.key === key);
  if (!field) { location.hash = '#/'; return; }
  const errs = state.errors;
  const box = errs.length ? el('div', { class: 'errors-box' }, el('strong', { text: `${errs.length} field${errs.length > 1 ? 's need' : ' needs'} attention:` }),
    el('ul', {}, errs.slice(0, 12).map((e) => {
      const sec = sectionFields.find((f) => f.key === e.path.split('.')[0]);
      return el('li', {}, el('a', { onclick: () => { location.hash = `#/content/${sec.key}`; setTimeout(() => document.querySelector(`[data-path="${CSS.escape(e.path)}"]`)?.scrollIntoView({ block: 'center' }), 50); }, text: `${sec?.label} › ${e.label}` }), ` — ${e.message}`);
    }))) : null;
  const body = el('div', {}, field.fields.map((f) => fieldEl(f, state.draft[key], f.key, `${key}.${f.key}`)));
  setPage(field.label,
    box,
    el('div', { class: 'ed-head' }, el('div', { style: 'flex:1' }, el('h2', { text: field.label }), el('p', { text: field.description || '' })),
      field.section ? el('a', { class: 'btn sm', href: `/admin/preview#${({ hero: 'home', portfolio: 'group', legacyFeature: 'legacyPromo' })[key] || key}`, target: '_blank', text: 'Preview saved draft ↗' }) : null),
    el('div', { class: 'card' }, body));
}

let fieldSeq = 0;
function wrap(field, path, control, { noLabel = false } = {}) {
  const errs = state.errors.filter((e) => e.path === path);
  const input = control.matches('input,textarea,select') ? control : control.querySelector(':scope > input[type=text], :scope > .ctrls > input');
  const id = `f${++fieldSeq}`;
  if (input) input.id = id;
  return el('div', { class: `field ${errs.length ? 'has-error' : ''}`, 'data-path': path },
    noLabel ? null : el('label', { class: 'lbl', text: field.label, for: input ? id : null }),
    control,
    field.help ? el('div', { class: 'help', text: field.help }) : null,
    errs.map((e) => el('div', { class: 'errmsg', text: e.message })));
}

const LINK_PH = '#section, https://…, mailto:…, tel:… or profile:<id>';

/** Build the editor for one field. obj[key] holds the value and is updated in place. */
function fieldEl(field, obj, key, path) {
  if (obj[key] === undefined) obj[key] = emptyValue(field);
  const set = (v) => { obj[key] = v; markChanged(); };
  const v = obj[key];
  switch (field.type) {
    case 'text': case 'link': case 'email':
      return wrap(field, path, el('input', { type: 'text', value: v, maxlength: field.max || null, placeholder: field.type === 'link' ? LINK_PH : null, oninput: (e) => set(e.target.value) }));
    case 'rich': case 'textarea':
      return wrap(field, path, el('textarea', { rows: field.rows || (field.type === 'rich' ? 2 : 3), value: v, oninput: (e) => set(e.target.value) }));
    case 'boolean':
      return el('div', { class: 'field', 'data-path': path }, el('label', { class: 'switch' }, el('input', { type: 'checkbox', checked: v, onchange: (e) => { set(e.target.checked); if (field.key === 'show' || field.key === 'visible') { renderSide(); e.target.closest('.item')?.classList.toggle('hidden-item', !e.target.checked); } } }), field.label),
        field.help ? el('div', { class: 'help', text: field.help }) : null);
    case 'color': {
      const txt = el('input', { type: 'text', value: v, oninput: (e) => { if (/^#[0-9a-f]{6}$/i.test(e.target.value)) pick.value = e.target.value; set(e.target.value); } });
      const pick = el('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(v) ? v : '#000000', oninput: (e) => { txt.value = e.target.value; set(e.target.value); } });
      return wrap(field, path, el('div', { class: 'color-row' }, pick, txt));
    }
    case 'select': {
      const options = field.options || (getPath(state.draft, field.optionsFrom) || []).map((o) => ({ value: o, label: o }));
      const sel = el('select', { onchange: (e) => set(e.target.value) }, field.options ? null : el('option', { value: '', text: '— none —' }), options.map((o) => el('option', { value: o.value, text: o.label })));
      if (v && !options.some((o) => o.value === v)) sel.append(el('option', { value: v, text: `${v} (not in the list)` }));
      sel.value = v;
      return wrap(field, path, sel);
    }
    case 'image': return wrap(field, path, imageField(v, set));
    case 'strings': return wrap(field, path, stringsField(field, v, set));
    case 'order': return wrap(field, path, orderField(field, v, set));
    case 'object':
      return el('fieldset', { class: `fieldset ${field.fields.every((f) => f.type === 'color') ? 'colors-grid' : ''}`, 'data-path': path }, el('legend', { text: field.label }), field.fields.map((f) => fieldEl(f, v, f.key, `${path}.${f.key}`)));
    case 'list': return wrap(field, path, listField(field, v, path));
    default: return el('div');
  }
}

function imageField(value, set) {
  const thumb = el('div', { class: 'thumb' });
  const url = el('input', { type: 'text', placeholder: '/media/… or https://…', value, oninput: (e) => { set(e.target.value); show(e.target.value); } });
  const show = (u) => thumb.replaceChildren(u ? el('img', { src: u, alt: '', onerror: () => thumb.replaceChildren(el('span', { text: 'Not found' })) }) : el('span', { text: 'No image' }));
  const choose = (u) => { url.value = u; set(u); show(u); };
  show(value);
  return el('div', { class: 'img-field' }, thumb, el('div', { class: 'ctrls' }, url, el('div', { class: 'row' },
    el('button', { type: 'button', class: 'btn sm', text: 'Choose from library', onclick: () => mediaPicker(choose) }),
    el('button', { type: 'button', class: 'btn sm', text: 'Upload new', onclick: () => pickFiles(false, async ([f]) => { const r = await uploadFile(f); if (r) choose(r.url); }) }),
    el('button', { type: 'button', class: 'btn sm ghost', text: 'Remove', onclick: () => choose('') }))));
}

function moveBtns(arr, i, rerender) {
  const mv = (d) => (e) => { e.preventDefault(); e.stopPropagation(); const j = i + d; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; markChanged(); rerender(); };
  return [el('button', { type: 'button', class: 'btn ghost icon', title: 'Move up', disabled: i === 0, onclick: mv(-1), text: '↑' }),
    el('button', { type: 'button', class: 'btn ghost icon', title: 'Move down', disabled: i === arr.length - 1, onclick: mv(1), text: '↓' })];
}

function stringsField(field, arr, set) {
  const box = el('div', { class: 'list' });
  const render = () => {
    box.replaceChildren(...arr.map((s, i) => el('div', { class: 'str-row' },
      field.multiline ? el('textarea', { rows: 3, value: s, oninput: (e) => { arr[i] = e.target.value; markChanged(); } }) : el('input', { type: 'text', value: s, oninput: (e) => { arr[i] = e.target.value; markChanged(); } }),
      ...moveBtns(arr, i, render),
      el('button', { type: 'button', class: 'btn ghost icon', title: 'Remove', text: '✕', onclick: () => { arr.splice(i, 1); markChanged(); render(); } }))),
    arr.length < (field.max || 100) ? el('div', {}, el('button', { type: 'button', class: 'btn sm', text: '+ Add', onclick: () => { arr.push(''); markChanged(); render(); box.querySelectorAll('input,textarea')[arr.length - 1]?.focus(); } })) : null);
  };
  render();
  return box;
}

function orderField(field, arr, set) {
  const box = el('div', { class: 'list' });
  const label = (k) => field.options.find((o) => o.value === k)?.label || k;
  let dragFrom = null;
  const render = () => box.replaceChildren(...arr.map((k, i) => el('div', {
    class: `order-row ${state.draft[k] && !state.draft[k].show ? 'off' : ''}`, draggable: 'true',
    ondragstart: (e) => { dragFrom = i; e.currentTarget.classList.add('dragging'); },
    ondragend: (e) => e.currentTarget.classList.remove('dragging'),
    ondragover: (e) => e.preventDefault(),
    ondrop: (e) => { e.preventDefault(); if (dragFrom == null || dragFrom === i) return; const [m] = arr.splice(dragFrom, 1); arr.splice(i, 0, m); dragFrom = null; markChanged(); render(); },
  }, el('span', { class: 'n', text: i + 1 }), el('span', { class: 't', text: label(k) }),
  state.draft[k] && !state.draft[k].show ? el('span', { class: 'pill plain', text: 'hidden' }) : null,
  el('a', { class: 'btn ghost sm', href: `#/content/${k}`, text: 'Edit' }), ...moveBtns(arr, i, render))));
  render();
  return box;
}

function itemTitle(field, item, i) {
  const t = item[field.itemLabel] || item.title || item.label || item.name;
  return t ? String(t).replace(/\*/g, '').replace(/\n/g, ' ') : `Item ${i + 1}`;
}

function listField(field, arr, path) {
  const box = el('div', { class: 'list' });
  const openSet = new Set();
  const render = () => {
    box.replaceChildren(...arr.map((item, i) => {
      const p = `${path}.${i}`;
      const hasErr = errorsFor(p).length > 0;
      const title = el('span', { class: `t ${item[field.itemLabel] ? '' : 'empty'}`, text: itemTitle(field, item, i) });
      const details = el('details', { class: `item ${hasErr ? 'has-error' : ''} ${item.visible === false ? 'hidden-item' : ''}`, open: hasErr || openSet.has(item) },
        el('summary', {}, title, el('span', { class: 'ctl' }, ...moveBtns(arr, i, render),
          el('button', { type: 'button', class: 'btn ghost icon', title: 'Duplicate', text: '⧉', onclick: (e) => { e.preventDefault(); const c = clone(item); if ('id' in c) c.id = `${c.id}-copy`; arr.splice(i + 1, 0, c); openSet.add(c); markChanged(); render(); } }),
          el('button', { type: 'button', class: 'btn ghost icon', title: 'Delete', text: '✕', onclick: async (e) => { e.preventDefault(); if (!(await confirmDialog(`Delete “${itemTitle(field, item, i)}”?`, { confirm: 'Delete', danger: true }))) return; arr.splice(i, 1); markChanged(); render(); } }))),
        el('div', { class: 'body', oninput: () => { title.textContent = itemTitle(field, item, i); title.classList.toggle('empty', !item[field.itemLabel]); } },
          field.fields.map((f) => fieldEl(f, item, f.key, `${p}.${f.key}`))));
      details.addEventListener('toggle', () => (details.open ? openSet.add(item) : openSet.delete(item)));
      return details;
    }),
    arr.length < (field.max || 100) ? el('div', {}, el('button', { type: 'button', class: 'btn sm', text: `+ ${field.addLabel || `Add ${field.label.toLowerCase().replace(/ies$/, 'y').replace(/s$/, '')}`}`, onclick: () => {
      const item = emptyValue({ type: 'object', fields: field.fields });
      if ('visible' in item) item.visible = true;
      if ('style' in item) item.style = 'gold';
      arr.push(item); openSet.add(item); markChanged(); render();
    } })) : el('p', { class: 'help', text: `Maximum of ${field.max} reached.` }));
  };
  render();
  return box;
}

// ───────────────────────── media
function pickFiles(multiple, cb) {
  const i = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif,image/x-icon', multiple });
  i.addEventListener('change', () => { if (i.files.length) cb([...i.files]); });
  i.click();
}
async function uploadFile(file) {
  if (file.size > 10 * 1024 * 1024) { toast(`${file.name} is larger than 10 MB.`, 'bad'); return null; }
  try {
    const r = await api('POST', '/media', file, { raw: true, headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) } });
    toast(`Uploaded ${file.name}`, 'ok'); return r;
  } catch (err) { toast(`${file.name}: ${err.message}`, 'bad'); return null; }
}
function dropZone(onFiles) {
  const z = el('div', { class: 'drop' }, 'Drag images here, or ', el('button', { type: 'button', class: 'btn sm', text: 'choose files', onclick: () => pickFiles(true, onFiles) }), el('div', { class: 'help', text: 'PNG, JPEG, WebP, GIF, AVIF or ICO · up to 10 MB each' }));
  z.addEventListener('dragover', (e) => { e.preventDefault(); z.classList.add('over'); });
  z.addEventListener('dragleave', () => z.classList.remove('over'));
  z.addEventListener('drop', (e) => { e.preventDefault(); z.classList.remove('over'); const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/')); if (files.length) onFiles(files); });
  return z;
}
async function uploadMany(files) { for (const f of files) await uploadFile(f); }

function mediaCard(m, { pick, onChange } = {}) {
  return el('div', { class: `media ${pick ? 'pick' : ''}`, onclick: pick ? () => pick(m.url) : null, title: m.original_name },
    el('div', { class: 'thumb' }, el('img', { src: m.url, alt: '', loading: 'lazy' })),
    el('div', { class: 'meta' }, el('strong', { text: m.original_name }), el('span', { class: 'muted', text: `${fmtBytes(m.size)} · ${fmtDate(m.created_at).split(',')[0]}` }), m.used ? el('div', {}, el('span', { class: 'pill ok', style: 'margin-top:4px', text: 'In use' })) : null),
    pick ? null : el('div', { class: 'acts' },
      el('button', { class: 'btn sm', text: 'Copy link', onclick: () => navigator.clipboard.writeText(m.url).then(() => toast('Link copied')) }),
      el('a', { class: 'btn sm', href: m.url, target: '_blank', text: 'Open' }),
      el('button', { class: 'btn sm danger', text: 'Delete', disabled: m.used, title: m.used ? 'Used on the page: replace it there first' : null, onclick: async () => {
        if (!(await confirmDialog(`Delete ${m.original_name}?`, { confirm: 'Delete', danger: true }))) return;
        try { await api('DELETE', `/media/${m.id}`); toast('Image deleted'); onChange?.(); } catch (err) { toast(err.message, 'bad'); }
      } })));
}

async function viewMedia() {
  const items = await api('GET', '/media');
  const grid = el('div', { class: 'media-grid' }, items.map((m) => mediaCard(m, { onChange: viewMedia })));
  setPage('Media library',
    el('p', { class: 'muted', style: 'margin-bottom:14px', text: 'Images uploaded here can be used anywhere on the page. Images in use by the draft or live page cannot be deleted.' }),
    dropZone(async (files) => { await uploadMany(files); viewMedia(); }),
    items.length ? grid : el('p', { class: 'muted', text: 'No images yet.' }));
}

async function mediaPicker(onPick) {
  const grid = el('div', { class: 'media-grid' });
  const load = async () => { const items = await api('GET', '/media'); grid.replaceChildren(...items.map((m) => mediaCard(m, { pick: (u) => { onPick(u); close(); } }))); };
  const close = modal({ title: 'Choose an image', wide: true, body: el('div', {}, dropZone(async (files) => { let last; for (const f of files) last = (await uploadFile(f)) || last; if (files.length === 1 && last) { onPick(last.url); close(); } else load(); }), grid) });
  load();
}

// ───────────────────────── enquiries
async function viewEnquiries(tab) {
  const status = { inbox: '', new: 'new', archived: 'archived', all: 'all' }[tab] ?? '';
  const rows = await api('GET', `/enquiries${status ? `?status=${status}` : ''}`);
  const tbody = el('tbody');
  const setStatus = async (r, s) => { await api('PATCH', `/enquiries/${r.id}`, { status: s }); r.status = s; refreshCounts(); };
  rows.forEach((r) => {
    const tr = el('tr', { class: `clickable ${r.status === 'new' ? 'unread' : ''}` },
      el('td', { class: 'small', text: fmtDate(r.created_at) }), el('td', { text: r.name }), el('td', { text: r.interest || '—' }), el('td', { text: r.company || '—' }),
      el('td', {}, el('span', { class: `pill ${r.status === 'new' ? 'warn' : r.status === 'archived' ? '' : 'ok'}`, text: r.status === 'new' ? 'New' : r.status === 'read' ? 'Read' : 'Archived' })));
    let detail = null;
    tr.addEventListener('click', async () => {
      if (detail) { detail.remove(); detail = null; return; }
      if (r.status === 'new') { await setStatus(r, 'read'); tr.classList.remove('unread'); tr.lastChild.replaceChildren(el('span', { class: 'pill ok', text: 'Read' })); }
      detail = el('tr', { class: 'enq-detail' }, el('td', { colspan: 5 },
        el('dl', { class: 'kv' }, el('dt', { text: 'Email' }), el('dd', {}, el('a', { href: `mailto:${r.email}?subject=${encodeURIComponent('Re: ' + (r.interest || 'Your enquiry'))}`, text: r.email })),
          el('dt', { text: 'Phone' }), el('dd', {}, r.phone ? el('a', { href: `tel:${r.phone.replace(/[^0-9+]/g, '')}`, text: r.phone }) : '—'),
          el('dt', { text: 'Received' }), el('dd', { text: fmtDate(r.created_at) }),
          el('dt', { text: 'Emailed' }), el('dd', {}, r.notified_at ? `Yes, ${fmtDate(r.notified_at)}` : r.notify_error ? el('span', { style: 'color:var(--bad)', text: `Failed: ${r.notify_error}` }) : el('span', { class: 'muted', text: 'No (email notifications were off)' }))),
        el('div', { class: 'enq-msg', text: r.message }),
        el('div', { class: 'row' },
          el('a', { class: 'btn sm primary', href: `mailto:${r.email}?subject=${encodeURIComponent('Re: ' + (r.interest || 'Your enquiry'))}`, text: 'Reply by email' }),
          el('button', { class: 'btn sm', text: 'Mark unread', onclick: async () => { await setStatus(r, 'new'); viewEnquiries(tab); } }),
          r.status !== 'archived' ? el('button', { class: 'btn sm', text: 'Archive', onclick: async () => { await setStatus(r, 'archived'); viewEnquiries(tab); } })
            : el('button', { class: 'btn sm', text: 'Move to inbox', onclick: async () => { await setStatus(r, 'read'); viewEnquiries(tab); } }),
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn sm danger', text: 'Delete', onclick: async () => { if (!(await confirmDialog('Delete this enquiry permanently?', { confirm: 'Delete', danger: true }))) return; await api('DELETE', `/enquiries/${r.id}`); toast('Enquiry deleted'); refreshCounts(); viewEnquiries(tab); } }))));
      tr.after(detail);
    });
    tbody.append(tr);
  });
  const tabs = el('div', { class: 'tabs' }, [['inbox', 'Inbox'], ['new', 'Unread'], ['archived', 'Archived'], ['all', 'All']].map(([k, l]) => el('button', { class: tab === k ? 'on' : '', text: l, onclick: () => { location.hash = `#/enquiries/${k}`; } })));
  const mail = isAdmin() ? await api('GET', '/settings/mail').catch(() => null) : null;
  const mailNote = mail ? el('div', { class: 'card', style: 'padding:12px 16px' }, mail.recipients
    ? el('span', {}, '✉ New enquiries are emailed to ', el('strong', { text: mail.recipients }), mail.ready ? '' : ' (but the sending account is not set up yet). ', ' ', el('a', { href: '#/email', text: 'Change' }))
    : el('span', {}, 'New enquiries are not emailed to anyone. ', el('a', { href: '#/email', text: 'Set an email address' }))) : null;
  setPage('Enquiries',
    mailNote,
    el('div', { class: 'row', style: 'margin-bottom:6px' }, tabs, el('span', { class: 'spacer' }), el('a', { class: 'btn sm', href: '/admin/api/enquiries.csv', text: 'Export all (CSV)' })),
    rows.length ? el('div', { class: 'table-wrap' }, el('table', {}, el('thead', {}, el('tr', {}, ['Received', 'Name', 'Type', 'Company', 'Status'].map((h) => el('th', { text: h })))), tbody))
      : el('div', { class: 'card muted', text: 'No enquiries here.' }),
    el('p', { class: 'help', style: 'margin-top:12px', text: 'Enquiries come from the contact form on the website. Switch the form on or off, and edit its wording, under Contact & enquiries.' }));
}

// ───────────────────────── history
async function viewHistory() {
  const rows = await api('GET', '/revisions');
  const restore = (r) => async () => {
    const losing = state.unsaved || state.doc.dirty;
    const ok = await confirmDialog(`Replace the current draft with version #${r.id}? ${losing ? 'Your current draft changes will be lost. ' : ''}The live site does not change until you publish.`, { confirm: 'Restore to draft', danger: losing });
    if (!ok) return;
    try { setDoc(await api('POST', `/revisions/${r.id}/restore`)); } catch (err) { toast(err.message, 'bad'); return; }
    toast(`Version #${r.id} is now in the draft. Preview it, then Publish.`, 'ok'); renderTopbar(); renderSide();
  };
  const row = (r) => el('tr', {},
    el('td', { text: r.id }),
    el('td', {}, fmtDate(r.created_at), r.live ? el('span', { class: 'pill ok', style: 'margin-left:8px', text: 'Live' }) : null),
    el('td', { text: r.created_by || '—' }),
    el('td', { class: 'muted', text: r.note || '' }),
    el('td', {}, el('div', { class: 'row', style: 'justify-content:flex-end' },
      el('a', { class: 'btn sm', href: `/admin/preview?rev=${r.id}`, target: '_blank', text: 'Preview' }),
      el('button', { class: 'btn sm', text: 'Restore to draft', onclick: restore(r) }))));
  const head = el('thead', {}, el('tr', {}, ['#', 'Published', 'By', 'Note', ''].map((h) => el('th', { text: h }))));
  setPage('Version history',
    el('p', { class: 'muted', style: 'margin-bottom:14px', text: 'Every publish is kept. Preview any version, or copy it into the draft to bring it back (then Publish).' }),
    el('div', { class: 'table-wrap' }, el('table', {}, head, el('tbody', {}, rows.map(row)))));
}

// ───────────────────────── users
async function viewUsers() {
  const users = await api('GET', '/users');
  const act = (fn) => async () => { try { await fn(); viewUsers(); } catch (err) { toast(err.message, 'bad'); } };
  setPage('Users',
    el('div', { class: 'row', style: 'margin-bottom:14px' }, el('p', { class: 'muted', text: 'Administrators can do everything, including managing users. Editors can edit and publish content, manage media and read enquiries.' }), el('span', { class: 'spacer' }),
      el('button', { class: 'btn primary', text: '+ Add user', onclick: act(async () => {
        const v = await formDialog('Add user', [
          { name: 'username', label: 'Username', required: true, help: '3–40 letters, numbers, dots, dashes or underscores.' },
          { name: 'name', label: 'Full name' },
          { name: 'role', label: 'Role', type: 'select', options: [{ value: 'editor', label: 'Editor' }, { value: 'admin', label: 'Administrator' }] },
          { name: 'password', label: 'Temporary password', type: 'password', required: true, help: 'At least 8 characters. Ask them to change it after signing in.' }], 'Add user');
        if (!v) return; await api('POST', '/users', v); toast(`Added ${v.username}`, 'ok');
      }) })),
    el('div', { class: 'table-wrap' }, el('table', {}, el('thead', {}, el('tr', {}, ['User', 'Role', 'Status', 'Last sign-in', ''].map((h) => el('th', { text: h })))),
      el('tbody', {}, users.map((u) => el('tr', {},
        el('td', {}, el('strong', { text: u.username }), u.name && u.name !== u.username ? el('div', { class: 'small muted', text: u.name }) : null),
        el('td', { text: u.role === 'admin' ? 'Administrator' : 'Editor' }),
        el('td', {}, u.disabled ? el('span', { class: 'pill bad', text: 'Disabled' }) : el('span', { class: 'pill ok', text: 'Active' })),
        el('td', { class: 'small', text: fmtDate(u.last_login_at) }),
        el('td', {}, el('div', { class: 'row', style: 'justify-content:flex-end' },
          el('button', { class: 'btn sm', text: 'Edit', onclick: act(async () => {
            const v = await formDialog(`Edit ${u.username}`, [{ name: 'name', label: 'Full name', value: u.name },
              { name: 'role', label: 'Role', type: 'select', value: u.role, options: [{ value: 'editor', label: 'Editor' }, { value: 'admin', label: 'Administrator' }] }]);
            if (v) { await api('PATCH', `/users/${u.id}`, v); toast('Saved', 'ok'); }
          }) }),
          el('button', { class: 'btn sm', text: 'Reset password', onclick: act(async () => {
            const v = await formDialog(`New password for ${u.username}`, [{ name: 'password', label: 'New password', type: 'password', required: true, help: 'At least 8 characters. They will be signed out everywhere.' }], 'Set password');
            if (v) { await api('PATCH', `/users/${u.id}`, { password: v.password }); toast('Password changed', 'ok'); }
          }) }),
          u.id !== state.user.id ? el('button', { class: 'btn sm', text: u.disabled ? 'Enable' : 'Disable', onclick: act(async () => { await api('PATCH', `/users/${u.id}`, { disabled: !u.disabled }); }) }) : null,
          u.id !== state.user.id ? el('button', { class: 'btn sm danger', text: 'Delete', onclick: act(async () => {
            if (await confirmDialog(`Delete the account ${u.username}? This cannot be undone.`, { confirm: 'Delete', danger: true })) await api('DELETE', `/users/${u.id}`);
          }) }) : null))))))));
}

// ───────────────────────── email notifications
const MAIL_PRESETS = {
  gmail: { label: 'Gmail / Google Workspace', host: 'smtp.gmail.com', port: 465, security: 'ssl', note: 'Use an App Password (Google Account → Security → 2-Step Verification → App passwords), not the normal Gmail password.' },
  outlook: { label: 'Outlook / Microsoft 365', host: 'smtp.office365.com', port: 587, security: 'starttls', note: 'Your organisation may need to allow “Authenticated SMTP” for this mailbox.' },
  zoho: { label: 'Zoho Mail', host: 'smtp.zoho.com', port: 465, security: 'ssl', note: 'Use smtppro.zoho.com for paid Zoho accounts on a custom domain.' },
  custom: { label: 'Other (hosting / cPanel / mail service)', note: 'Copy the SMTP server, port and security from your email provider’s settings page.' },
};
async function viewEmail() {
  const s = await api('GET', '/settings/mail');
  const presetOf = () => Object.keys(MAIL_PRESETS).find((k) => MAIL_PRESETS[k].host === host.value.trim()) || 'custom';
  const input = (value, attrs = {}) => el('input', { type: 'text', value: value ?? '', ...attrs });
  const recipients = input(s.recipients, { placeholder: 'e.g. info@fnfcorporation.com, someone@gmail.com' });
  const host = input(s.host, { placeholder: 'smtp.gmail.com' });
  const port = input(s.port, { inputmode: 'numeric', style: 'max-width:120px' });
  const security = el('select', { style: 'max-width:260px' }, [['ssl', 'SSL/TLS (usually port 465)'], ['starttls', 'STARTTLS (usually port 587)'], ['none', 'None (not recommended)']].map(([v, l]) => el('option', { value: v, text: l })));
  security.value = s.security;
  const user = input(s.user, { autocomplete: 'off', placeholder: 'the full email address of the sending account' });
  const pass = el('input', { type: 'password', autocomplete: 'new-password', placeholder: s.hasPassword ? '•••••••• saved; type to replace' : '' });
  const fromAddress = input(s.fromAddress, { placeholder: 'leave empty to use the username' });
  const fromName = input(s.fromName);
  const note = el('div', { class: 'help' });
  const preset = el('select', { style: 'max-width:340px', onchange: () => {
    const p = MAIL_PRESETS[preset.value];
    if (p.host) { host.value = p.host; port.value = p.port; security.value = p.security; }
    note.textContent = p.note;
  } }, Object.entries(MAIL_PRESETS).map(([k, p]) => el('option', { value: k, text: p.label })));
  preset.value = s.host ? presetOf() : 'gmail';
  if (!s.host) { const g = MAIL_PRESETS.gmail; host.value = g.host; port.value = g.port; security.value = g.security; }
  note.textContent = MAIL_PRESETS[preset.value].note;
  const f = (label, control, help) => el('div', { class: 'field' }, el('label', { class: 'lbl', text: label }), control, help ? el('div', { class: 'help', text: help }) : null);

  const save = async () => {
    try {
      await api('PUT', '/settings/mail', { recipients: recipients.value, host: host.value, port: port.value, security: security.value, user: user.value, pass: pass.value, fromAddress: fromAddress.value, fromName: fromName.value });
      toast(recipients.value.trim() ? 'Saved. New enquiries will be emailed.' : 'Saved. Enquiries will not be emailed.', 'ok'); viewEmail(); return true;
    } catch (err) { toast(err.message, 'bad'); return false; }
  };
  const status = !s.recipients ? el('span', { class: 'pill', text: 'Off: no recipient' })
    : s.ready ? el('span', { class: 'pill ok', text: 'On' }) : el('span', { class: 'pill warn', text: 'Recipient set, sending account missing' });

  setPage('Email notifications',
    el('div', { class: 'card' }, el('div', { class: 'row' }, el('h2', { text: 'Who receives enquiries' }), status),
      el('p', { class: 'sub', text: 'Each enquiry from the website’s contact form is emailed here, and is always kept under Enquiries as well. Leave empty to send no emails.' }),
      f('Recipient email address(es)', recipients, 'Any address: Gmail, company email, anything. Separate several addresses with commas.'),
      el('button', { class: 'btn primary', text: 'Save', onclick: save })),
    el('div', { class: 'card' }, el('h2', { text: 'Sending account' }),
      el('p', { class: 'sub', text: 'Emails have to be sent from a real mailbox. Enter the login of the mailbox the website should send from. This is often a separate address like noreply@… or website@…' }),
      f('Provider', preset), note, el('div', { style: 'height:12px' }),
      el('div', { class: 'grid g2' }, f('Mail server (SMTP)', host), el('div', { class: 'grid g2' }, f('Port', port), f('Security', security))),
      el('div', { class: 'grid g2' }, f('Username', user), f('Password', pass, s.hasPassword ? 'Leave empty to keep the saved password.' : 'For Gmail, an App Password.')),
      el('div', { class: 'grid g2' }, f('Send from address', fromAddress), f('Sender name', fromName)),
      el('div', { class: 'row' }, el('button', { class: 'btn primary', text: 'Save', onclick: save }),
        s.hasPassword ? el('button', { class: 'btn ghost', text: 'Remove saved password', onclick: async () => { await api('PUT', '/settings/mail', { ...s, clearPassword: true }); toast('Password removed'); viewEmail(); } }) : null)),
    el('div', { class: 'card' }, el('h2', { text: 'Check it works' }), el('p', { class: 'sub', text: 'Saves these settings, then sends a test email to the recipient address(es).' }),
      el('button', { class: 'btn', text: 'Save & send test email', onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true; b.textContent = 'Sending…';
        try {
          if (!(await save())) return;
          const r = await api('POST', '/settings/mail/test', {});
          toast(`Test email sent to ${r.sent.join(', ')}. Check the inbox (and spam folder).`, 'ok');
        } catch (err) { toast(err.message, 'bad'); } finally { b.disabled = false; b.textContent = 'Save & send test email'; }
      } })));
}

// ───────────────────────── activity
async function viewActivity() {
  setPage('Activity log', el('p', { class: 'muted', style: 'margin-bottom:14px', text: 'The latest 500 sign-ins, publishes and other changes.' }), activityTable(await api('GET', '/audit')));
}

// ───────────────────────── account & backup
function viewAccount() {
  const cur = el('input', { type: 'password', autocomplete: 'current-password', required: true });
  const nxt = el('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 8 });
  const rep = el('input', { type: 'password', autocomplete: 'new-password', required: true });
  const download = (name, data) => { const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  const stamp = new Date().toISOString().slice(0, 10);
  setPage('Account & backup',
    el('div', { class: 'grid g2' },
      el('div', { class: 'card' }, el('h2', { text: 'Change your password' }), el('p', { class: 'sub', text: `Signed in as ${state.user.username}. Other sessions are signed out when you change it.` }),
        el('form', { onsubmit: async (e) => {
          e.preventDefault();
          if (nxt.value !== rep.value) return toast('The new passwords do not match.', 'bad');
          try { await api('POST', '/me/password', { current: cur.value, next: nxt.value }); toast('Password changed', 'ok'); e.target.reset(); } catch (err) { toast(err.message, 'bad'); }
        } },
        el('div', { class: 'field' }, el('label', { class: 'lbl', text: 'Current password' }), cur),
        el('div', { class: 'field' }, el('label', { class: 'lbl', text: 'New password (8+ characters)' }), nxt),
        el('div', { class: 'field' }, el('label', { class: 'lbl', text: 'Repeat new password' }), rep),
        el('button', { class: 'btn primary', type: 'submit', text: 'Change password' }))),
      el('div', { class: 'card' }, el('h2', { text: 'Backup & restore content' }), el('p', { class: 'sub', text: 'Download all page text and settings as a file, or load a file back into the draft. Images stay in the media library.' }),
        el('div', { class: 'row', style: 'margin-bottom:12px' },
          el('button', { class: 'btn', text: 'Download live content', onclick: () => download(`fnf-content-live-${stamp}.json`, state.doc.published) }),
          el('button', { class: 'btn', text: 'Download draft', onclick: () => download(`fnf-content-draft-${stamp}.json`, state.draft) })),
        el('button', { class: 'btn', text: 'Import a file into the draft…', onclick: () => {
          const i = el('input', { type: 'file', accept: 'application/json,.json' });
          i.addEventListener('change', async () => {
            try {
              const content = JSON.parse(await i.files[0].text());
              if (!(await confirmDialog('Replace the current draft with this file? The live site does not change until you publish.', { confirm: 'Import', danger: true }))) return;
              setDoc(await api('POST', '/import', { content })); toast('Imported into the draft. Review it, then Publish.', 'ok'); renderTopbar(); renderSide();
            } catch (err) { toast(err.data?.errors ? `${err.message} ${err.data.errors.slice(0, 3).map((x) => `${x.path}: ${x.message}`).join('; ')}` : `Could not import: ${err.message}`, 'bad'); }
          });
          i.click();
        } }))));
}

// ───────────────────────── boot
async function start() {
  try { state.user = (await api('GET', '/me')).user; } catch { state.user = null; }
  if (!state.user) return renderLogin();
  await loadContent();
  renderShell();
  route();
  refreshCounts();
}
start();
