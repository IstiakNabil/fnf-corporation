(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const dataEl = $('site-data');
  const data = dataEl ? JSON.parse(dataEl.textContent) : { companies: [], labels: {} };
  const L = data.labels;
  const text = (tag, str, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; n.textContent = str; return n; };
  const safeUrl = (v) => { if (!v) return ''; try { const u = new URL(v, document.baseURI); return ['https:', 'http:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } };
  const validEmail = (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  const tel = (v) => 'tel:' + String(v).replace(/[^0-9+]/g, '');
  let lastFocus = null;

  // Navigation
  const nav = $('mainNav'), navToggle = $('navToggle');
  const closeNav = () => { nav.classList.remove('open'); navToggle.setAttribute('aria-expanded', 'false'); };
  if (nav && navToggle) {
    navToggle.addEventListener('click', () => navToggle.setAttribute('aria-expanded', String(nav.classList.toggle('open'))));
    nav.querySelectorAll('a').forEach((a) => a.addEventListener('click', closeNav));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeNav(); });
  }
  const year = $('copyrightYear'); if (year) year.textContent = String(new Date().getFullYear());

  // Logos that fail to load fall back to the text wordmark
  function logoFallback(im) {
    im.addEventListener('error', () => {
      const box = im.parentElement;
      box.replaceChildren(text('span', im.dataset.wordmark || im.alt, 'wordmark'), text('span', L.logoPending || '', 'wordmark-note'));
    }, { once: true });
  }
  document.querySelectorAll('.brandmark img[data-wordmark]').forEach(logoFallback);

  // Portfolio filter + search
  const list = $('companyList');
  if (list) {
    let group = '';
    const cards = Array.from(list.querySelectorAll('.company'));
    const apply = () => {
      const q = $('portfolioSearch').value.toLowerCase().trim();
      let shown = 0;
      cards.forEach((c) => { const ok = (!group || c.dataset.group === group) && (!q || c.dataset.search.includes(q)); c.hidden = !ok; if (ok) shown++; });
      $('noResults').hidden = shown > 0;
      $('companyCount').textContent = (L.count || '{shown} of {total}').replace('{shown}', shown).replace('{total}', cards.length);
    };
    $('filters').addEventListener('click', (e) => {
      const b = e.target.closest('[data-filter]'); if (!b) return;
      group = b.dataset.filter;
      $('filters').querySelectorAll('[data-filter]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      apply();
    });
    $('portfolioSearch').addEventListener('input', apply);
  }

  // Company profile dialog
  function brandmark(c) {
    const holder = document.createElement('div'); holder.className = 'brandmark';
    const box = document.createElement('div');
    const fallback = () => box.replaceChildren(text('span', c.wordmark || c.name, 'wordmark'), text('div', L.logoPending || '', 'wordmark-note'));
    if (c.logo) { const im = document.createElement('img'); im.alt = c.name + ' logo'; im.src = c.logo; im.addEventListener('error', fallback, { once: true }); box.append(im); } else fallback();
    holder.append(box); return holder;
  }
  function detail(dl, label, value, type) {
    const row = document.createElement('div'); row.className = 'contact-row'; row.append(text('dt', label));
    const dd = document.createElement('dd');
    const link = (str, href, ext) => { const a = text('a', str); a.href = href; if (ext) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } return a; };
    if (value && type === 'email' && validEmail(value)) dd.append(link(value, 'mailto:' + value));
    else if (value && type === 'tel') dd.append(link(value, tel(value)));
    else if (value && type === 'url' && safeUrl(value)) dd.append(link(value, safeUrl(value), true));
    else dd.textContent = value || L.notConfirmed || '';
    row.append(dd); dl.append(row);
  }
  function showProfile(id) {
    const c = data.companies.find((x) => x.id === id); if (!c) return;
    lastFocus = document.activeElement;
    const body = $('profileBody');
    body.replaceChildren(brandmark(c), text('div', c.sector, 'sector'));
    const title = text('h2', c.name); title.id = 'profileTitle';
    body.append(title, text('p', c.description), text('div', L.overview || '', 'profile-sub'), text('p', c.detail || c.description));
    if (c.services && c.services.length) { const ul = document.createElement('ul'); ul.className = 'services-list'; c.services.forEach((s) => ul.append(text('li', s))); body.append(ul); }
    const dl = document.createElement('dl'); dl.className = 'contact-list';
    detail(dl, 'Website', c.website, 'url'); if (c.relatedWebsite) detail(dl, 'Related website', c.relatedWebsite, 'url');
    detail(dl, 'Office', c.address); detail(dl, 'Email', c.email, 'email'); detail(dl, 'Phone', c.phone, 'tel'); detail(dl, 'Hotline', c.hotline, 'tel');
    body.append(dl);
    if (c.note) body.append(text('p', c.note, 'notice'));
    const actions = document.createElement('div'); actions.className = 'actions'; actions.style.marginTop = '22px';
    if (safeUrl(c.website)) { const a = text('a', L.profileWebsite || 'Website', 'btn btn-dark'); a.href = safeUrl(c.website); a.target = '_blank'; a.rel = 'noopener noreferrer'; actions.append(a); }
    if ($('enquiryForm')) {
      const b = text('button', L.profileEnquiry || 'Enquire', 'btn btn-outline'); b.type = 'button';
      b.addEventListener('click', () => { $('profileDialog').close(); setEnquiry('Company profile enquiry', c.name); location.hash = 'contact'; $('name').focus({ preventScroll: true }); });
      actions.append(b);
    }
    body.append(actions);
    $('profileDialog').showModal();
  }
  document.addEventListener('click', (e) => {
    const p = e.target.closest('[data-profile]'); if (p) { e.preventDefault(); showProfile(p.dataset.profile); }
    const g = e.target.closest('[data-gallery-src]');
    if (g) { lastFocus = document.activeElement; $('galleryTitle').textContent = g.dataset.galleryTitle; $('galleryImage').src = g.dataset.gallerySrc; $('galleryImage').alt = g.dataset.galleryTitle; $('galleryDialog').showModal(); }
    const i = e.target.closest('[data-inquiry]'); if (i) setEnquiry(i.dataset.inquiry);
    const x = e.target.closest('[data-close]'); if (x) $(x.dataset.close).close();
  });
  ['profileDialog', 'galleryDialog'].map($).forEach((d) => {
    if (!d) return;
    d.addEventListener('click', (e) => { if (e.target !== d) return; const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); });
    d.addEventListener('close', () => { if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true }); });
  });

  // Enquiry form
  const form = $('enquiryForm');
  function setEnquiry(kind, company) {
    if (!form) return;
    const interest = $('interest'), comp = $('companyInterest');
    if (Array.from(interest.options).some((o) => o.value === kind)) interest.value = kind;
    if (company === undefined) {
      // Pick the company/initiative named inside the enquiry type, e.g. "Legacy Country Club membership".
      const match = Array.from(comp.options).filter((o) => o.value && kind.includes(o.value)).sort((a, b) => b.value.length - a.value.length)[0];
      company = match ? match.value : '';
    }
    comp.value = company;
    const r = $('formResult'); r.textContent = ''; r.classList.remove('error');
  }
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const r = $('formResult'), btn = $('contactSubmit');
      r.classList.remove('error');
      if (!form.checkValidity()) { form.reportValidity(); return; }
      const body = Object.fromEntries(new FormData(form));
      body.consent = !!form.elements.consent?.checked;
      btn.disabled = true; r.textContent = 'Sending…';
      try {
        const res = await fetch('/api/enquiry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || 'Your enquiry could not be sent. Please try again later.');
        form.reset(); r.textContent = r.dataset.success;
      } catch (err) {
        r.classList.add('error'); r.textContent = err.message;
      } finally { btn.disabled = false; }
    });
  }
})();
