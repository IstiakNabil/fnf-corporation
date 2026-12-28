// Renders the public landing page from a content document (see shared/schema.js).
// Every value is HTML-escaped; only the tiny heading markup (*gold* and line
// breaks) is turned into tags.
import { SECTION_KEYS } from '../shared/schema.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const h = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

// "Line one\n*Gold words*" -> "Line one<br><em>Gold words</em>"
const rich = (v) => h(v).split('\n').map((line) => line.replace(/\*([^*]+)\*/g, '<em>$1</em>')).join('<br>');

// Paragraphs separated by an empty line; *words* highlighted; single line breaks kept.
const paras = (v) => String(v ?? '').trim().split(/\n\s*\n/).filter(Boolean)
  .map((p) => `<p>${h(p.trim()).replace(/\*([^*]+)\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>')}</p>`).join('');

// Section colours as CSS variables (values are validated #hex colours).
const LEAD_VARS = { background: '--lead-bg', heading: '--lead-heading', headingHighlight: '--lead-heading-hl', card: '--lead-card', band: '--lead-band', ring: '--lead-ring', text: '--lead-text', highlight: '--lead-hl', name: '--lead-name', role: '--lead-role' };
const leadVars = (c = {}) => Object.entries(LEAD_VARS).filter(([k]) => /^#[0-9a-f]{3,8}$/i.test(c[k] || '')).map(([k, v]) => `${v}:${c[k]}`).join(';');

const isExternal = (href) => /^https?:\/\//i.test(href);
const ATTR_SAFE = /^(#|\/(?!\/)|https?:\/\/|mailto:|tel:)/i;

/** A link that may be an anchor, an external URL, a profile opener or plain text. */
function link({ href = '', label = '', inquiry = '' }, cls = '', inner = h(label)) {
  const c = cls ? ` class="${cls}"` : '';
  const inq = inquiry ? ` data-inquiry="${h(inquiry)}"` : '';
  if (href.startsWith('profile:')) return `<button type="button"${c} data-profile="${h(href.slice(8))}"${inq}>${inner}</button>`;
  if (!href || !ATTR_SAFE.test(href)) return `<span${c}>${inner}</span>`;
  const ext = isExternal(href) ? ' target="_blank" rel="noopener noreferrer"' : '';
  return `<a${c} href="${h(href)}"${ext}${inq}>${inner}</a>`;
}

// Turn a trailing ↗ in a button label into the original styled arrow.
const btnInner = (label) => {
  const m = String(label).match(/^(.*?)\s*↗$/);
  return m ? `${h(m[1])} <span class="arrow">↗</span>` : h(label);
};
const buttons = (list) => (list?.length
  ? `<div class="actions">${list.map((b) => link(b, `btn btn-${['gold', 'light', 'dark', 'outline'].includes(b.style) ? b.style : 'gold'}`, btnInner(b.label))).join('')}</div>`
  : '');

const img = (src, alt, extra = '') => (src ? `<img src="${h(src)}" alt="${h(alt)}"${extra}>` : '');
const eyebrow = (v) => (v ? `<div class="eyebrow">${h(v)}</div>` : '');

function brandmark(c, labels) {
  const inner = c.logo
    ? `<img src="${h(c.logo)}" alt="${h(c.name)} logo" loading="lazy" data-wordmark="${h(c.wordmark || c.name)}">`
    : `<span class="wordmark">${h(c.wordmark || c.name)}</span><span class="wordmark-note">${h(labels.logoPending)}</span>`;
  return `<div class="brandmark"><div>${inner}</div></div>`;
}

const sections = {
  hero: (s) => `
<section id="home" class="hero dark">
 <div class="wrap hero-layout">
  <div class="hero-content">${eyebrow(s.eyebrow)}<h1>${rich(s.title)}</h1>${s.text ? `<p>${h(s.text)}</p>` : ''}${buttons(s.buttons)}</div>
  ${s.image ? `<figure class="hero-figure">${img(s.image, s.imageAlt)}${s.caption ? `<figcaption>${h(s.caption)}</figcaption>` : ''}</figure>` : ''}
 </div>
</section>`,

  stats: (s) => (s.items.length ? `
<div class="stats"><div class="wrap stats-inner" style="--cols:${s.items.length}">${s.items.map((i) => `<div class="stat"><strong>${h(i.value)}</strong><span>${h(i.label)}</span></div>`).join('')}</div></div>` : ''),

  legacyFeature: (s) => `
<section class="legacy-feature" aria-labelledby="legacyPromo">
 <div class="wrap"><div class="legacy-box">
  <div class="legacy-copy">${img(s.logo, s.logoAlt, ' class="lccmark"')}${eyebrow(s.eyebrow)}<h2 id="legacyPromo">${rich(s.title)}</h2>${s.text ? `<p>${h(s.text)}</p>` : ''}${buttons(s.buttons)}</div>
  ${s.image ? `<figure class="legacy-visual">${img(s.image, s.imageAlt)}<figcaption>${s.captionStrong ? `<strong>${h(s.captionStrong)}</strong> ` : ''}${h(s.caption)}</figcaption></figure>` : ''}
 </div></div>
</section>`,

  about: (s) => `
<section id="about" class="section">
 <div class="wrap">
  <div class="about-grid">
   <div>${eyebrow(s.eyebrow)}<h2>${rich(s.title)}</h2></div>
   <div>${s.intro ? `<p class="intro">${h(s.intro)}</p>` : ''}${s.paragraphs.map((p) => `<p>${h(p)}</p>`).join('')}</div>
  </div>
  ${s.values.length ? `<div class="value-strip" style="--cols:${Math.min(s.values.length, 3)}">${s.values.map((v) => `<div class="value"><h3>${h(v.title)}</h3><p>${h(v.text)}</p></div>`).join('')}</div>` : ''}
 </div>
</section>`,

  leadership: (s) => (s.members.length ? `
<section id="leadership" class="section leadership" style="${leadVars(s.colors)}">
 <div class="wrap">
  <div class="leadership-head">${eyebrow(s.eyebrow)}<h2>${rich(s.title)}</h2>${s.text ? `<p>${h(s.text)}</p>` : ''}</div>
  <div class="leader-grid">${s.members.map((m) => `
   <article class="leader">
    <div class="leader-band"><div class="leader-photo">${m.photo ? img(m.photo, m.name, ' loading="lazy"') : `<span>${h((m.name || '?').trim().charAt(0))}</span>`}</div></div>
    <div class="leader-body">${paras(m.message)}<div class="leader-sign"><strong>${h(m.name)}</strong>${m.role ? `<span>${h(m.role)}</span>` : ''}</div></div>
   </article>`).join('')}
  </div>
 </div>
</section>` : ''),

  portfolio: (s) => {
    const L = s.labels;
    const list = s.companies.filter((c) => c.visible);
    const cards = list.map((c) => `<article class="company" data-group="${h(c.group)}" data-search="${h([c.name, c.sector, c.description].join(' ').toLowerCase())}">${brandmark(c, L)}<div class="sector">${h(c.sector)}</div><h3>${h(c.name)}</h3><p>${h(c.description)}</p><div class="meta"><span class="dot"></span><span>${h(L.cardMeta)}</span></div><div class="card-actions"><button type="button" class="profile-btn" data-profile="${h(c.id)}">${h(L.profileButton)}</button>${c.website ? link({ href: c.website, label: L.websiteButton }, 'web-link') : `<span class="pending-link">${h(L.websitePending)}</span>`}</div></article>`).join('');
    const filters = [L.all, ...s.groups].map((g, i) => `<button type="button" class="tab" aria-pressed="${i === 0}" data-filter="${i === 0 ? '' : h(g)}">${h(g)}</button>`).join('');
    return `
<section id="group" class="section portfolio">
 <div class="wrap">
  <div class="section-head"><div>${eyebrow(s.eyebrow)}<h2>${rich(s.title)}</h2></div>${s.text ? `<p>${h(s.text)}</p>` : ''}</div>
  <div class="filters"><div id="filters" class="tabs" aria-label="Filter by sector">${filters}</div><input id="portfolioSearch" class="search" type="search" aria-label="${h(L.search)}" placeholder="${h(L.search)}"></div>
  <p id="companyCount" class="count" aria-live="polite">${h(L.count.replace('{shown}', list.length).replace('{total}', list.length))}</p>
  <div id="companyList" class="companies">${cards}<p class="empty" id="noResults" hidden>${h(L.noResults)}</p></div>
 </div>
</section>`;
  },

  projects: (s) => `
<section id="projects" class="section project-section">
 <div class="wrap">
  <div class="section-head"><div>${eyebrow(s.eyebrow)}<h2>${rich(s.title)}</h2></div>${s.text ? `<p>${h(s.text)}</p>` : ''}</div>
  <div class="project-grid">${s.items.map((p) => `
   <article class="project">${p.image ? `<figure>${img(p.image, p.imageAlt, p.fit === 'contain' ? ' class="kiosk" loading="lazy"' : ' loading="lazy"')}${p.caption ? `<figcaption>${h(p.caption)}</figcaption>` : ''}</figure>` : ''}<div class="project-text">${p.sector ? `<div class="sector">${h(p.sector)}</div>` : ''}<h3>${h(p.title)}</h3><p>${h(p.text)}</p>${p.linkLabel ? link({ href: p.linkHref, label: p.linkLabel }, p.linkHref.startsWith('profile:') ? 'profile-btn textlink' : 'textlink') : ''}</div></article>`).join('')}
  </div>
 </div>
</section>`,

  legacy: (s) => `
<section id="legacy" class="section legacy-detail dark">
 <div class="wrap">
  <div class="section-head"><div>${eyebrow(s.eyebrow)}<h2>${rich(s.title)}</h2></div>${s.text ? `<p>${h(s.text)}</p>` : ''}</div>
  ${s.experiences.length ? `<div class="experience-grid">${s.experiences.map((e) => `<article class="experience"><h3>${h(e.title)}</h3><p>${h(e.text)}</p></article>`).join('')}</div>` : ''}
  ${s.suiteShow ? `<div id="suite" class="suite-title"><div>${eyebrow(s.suiteEyebrow)}<h2>${rich(s.suiteTitle)}</h2></div>${s.suiteArea ? `<div class="area">${h(s.suiteArea)}</div>` : ''}</div>
  <div class="suite-grid">${s.suiteCards.map((c) => `
   <figure class="suite-card"><button type="button" data-gallery-src="${h(c.image)}" data-gallery-title="${h(c.galleryTitle || c.title)}" aria-label="Enlarge ${h(c.title)}">${img(c.image, c.imageAlt, ' loading="lazy"')}</button><figcaption><h3>${h(c.title)}</h3><p>${h(c.text)}</p></figcaption></figure>`).join('')}
  </div>
  ${s.suiteNote ? `<p class="suite-note">${h(s.suiteNote)}</p>` : ''}` : ''}
  ${s.ctaShow ? `<div class="membership-cta"><div><h3>${h(s.ctaTitle)}</h3><p>${h(s.ctaText)}</p></div>${s.ctaLabel ? link({ href: s.ctaHref, label: s.ctaLabel, inquiry: s.ctaInquiry }, 'btn btn-gold', btnInner(s.ctaLabel)) : ''}</div>` : ''}
 </div>
</section>`,

  faq: (s) => `
<section id="faq" class="section faq" aria-labelledby="faqTitle">
 <div class="wrap faq-grid">
  <div>${eyebrow(s.eyebrow)}<h2 id="faqTitle">${rich(s.title)}</h2></div>
  <div>${s.items.map((q) => `<details><summary>${h(q.question)}</summary><p>${h(q.answer)}</p></details>`).join('')}</div>
 </div>
</section>`,

  contact: (s, content) => {
    const row = (label, value, type) => {
      if (!value) return '';
      let dd = h(value);
      if (type === 'email') dd = `<a href="mailto:${h(value)}">${h(value)}</a>`;
      if (type === 'tel') dd = `<a href="tel:${h(value.replace(/[^0-9+]/g, ''))}">${h(value)}</a>`;
      return `<div class="contact-row"><dt>${h(label)}</dt><dd>${dd}</dd></div>`;
    };
    const rows = row('Head office', s.address) + row('Email', s.email, 'email') + row('Phone', s.phone, 'tel') + row('Hotline', s.hotline, 'tel') + row('Domain', s.domain);
    const companies = [...s.extraCompanyOptions, ...content.portfolio.companies.filter((c) => c.visible).map((c) => c.name)];
    const form = s.formEnabled ? `
   <form id="enquiryForm" novalidate>
    <div class="form-grid">
     <div><label for="name">Full name *</label><input id="name" name="name" autocomplete="name" required maxlength="100"></div>
     <div><label for="email">Email *</label><input id="email" name="email" autocomplete="email" type="email" required maxlength="150"></div>
     <div><label for="phone">Phone</label><input id="phone" name="phone" autocomplete="tel" type="tel" maxlength="30"></div>
     <div><label for="interest">Enquiry type *</label><select id="interest" name="interest" required>${s.enquiryTypes.map((t) => `<option>${h(t)}</option>`).join('')}</select></div>
     <div class="field-full"><label for="companyInterest">Company / initiative</label><select id="companyInterest" name="company"><option value="">Not specified</option>${companies.map((c) => `<option value="${h(c)}">${h(c)}</option>`).join('')}</select></div>
     <div class="field-full"><label for="message">Message *</label><textarea id="message" name="message" required maxlength="1500" placeholder="Tell us how we can help…"></textarea></div>
     <div class="hp" aria-hidden="true"><label for="website">Leave this empty</label><input id="website" name="website" tabindex="-1" autocomplete="off"></div>
     ${s.consentText ? `<div class="field-full"><label class="consent"><input type="checkbox" name="consent" required> <span>${h(s.consentText)}</span></label></div>` : ''}
     <div class="field-full"><button class="btn btn-dark" type="submit" id="contactSubmit">${btnInner(s.submitLabel || 'Send')}</button></div>
    </div>${s.formNote ? `<p class="form-note">${h(s.formNote)}</p>` : ''}<div id="formResult" class="form-result" role="status" data-success="${h(s.successMessage)}"></div>
   </form>` : `<p class="form-off">${h(s.disabledText)}</p>`;
    return `
<section id="contact" class="section contact">
 <div class="wrap contact-grid">
  <div class="contact-copy">${eyebrow(s.eyebrow)}<h2>${rich(s.title)}</h2>${s.text ? `<p>${h(s.text)}</p>` : ''}${rows ? `<dl class="contact-list">${rows}</dl>` : ''}${s.note ? `<p class="contact-note">${h(s.note)}</p>` : ''}</div>
  <div class="contact-box">${s.formTitle ? `<h3>${h(s.formTitle)}</h3>` : ''}${form}</div>
 </div>
</section>`;
  },
};

function themeCss(theme) {
  const map = { navy: '--navy', navy2: '--navy2', gold: '--gold', goldDark: '--gold-dark', ivory: '--ivory', paper: '--paper', ink: '--ink', muted: '--muted', footer: '--footer' };
  return ':root{' + Object.entries(map).map(([k, v]) => `${v}:${/^#[0-9a-f]{3,8}$/i.test(theme[k]) ? theme[k] : 'initial'}`).join(';') + '}';
}

function head(c, assetVersion, extraTitle = '') {
  const s = c.site;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="${h(c.theme.navy)}">
<meta name="description" content="${h(s.description)}">
<meta property="og:title" content="${h(s.title)}">
<meta property="og:description" content="${h(s.description)}">
<meta property="og:type" content="website">
${s.shareImage ? `<meta property="og:image" content="${h(s.shareImage)}">` : ''}
${s.favicon ? `<link rel="icon" href="${h(s.favicon)}">` : ''}
<title>${h(extraTitle || s.title)}</title>
<link rel="stylesheet" href="/assets/site.css?v=${assetVersion}">
<style>${themeCss(c.theme)}</style>
</head>`;
}

export function renderMaintenance(c, assetVersion) {
  const m = c.site.maintenance;
  return `${head(c, assetVersion, m.title)}
<body><main class="maintenance"><div>${img(c.header.logo, c.header.logoAlt)}<h1>${h(m.title)}</h1><p>${h(m.message)}</p></div></main></body></html>`;
}

export function renderPage(c, { assetVersion = '1', banner = '' } = {}) {
  const hd = c.header;
  const order = c.site.sectionOrder.filter((k) => SECTION_KEYS.includes(k));
  const body = order.filter((k) => c[k]?.show).map((k) => sections[k](c[k], c)).join('\n');

  // Data the browser script needs for profiles; only visible companies.
  const L = c.portfolio.labels;
  const data = {
    labels: { count: L.count, notConfirmed: L.notConfirmed, logoPending: L.logoPending, overview: L.overview, profileEnquiry: L.profileEnquiry, profileWebsite: L.profileWebsite, profileHeading: L.profileHeading },
    companies: c.portfolio.companies.filter((x) => x.visible).map(({ visible, ...rest }) => rest),
  };
  const json = JSON.stringify(data).replace(/</g, '\\u003c');

  return `${head(c, assetVersion)}
<body>
${banner}<a class="skip" href="#main">Skip to content</a>
${hd.toplineShow ? `<div class="topline"><div class="wrap"><span>${h(hd.toplineText)}</span>${hd.toplineLinkLabel ? link({ href: hd.toplineLinkHref, label: hd.toplineLinkLabel, inquiry: hd.toplineLinkInquiry }) : ''}</div></div>` : ''}
<header>
 <div class="wrap header-inner">
  <a class="brand" href="#home" aria-label="${h(c.footer.copyright || hd.logoAlt)} — home">${img(hd.logo, hd.logoAlt)}</a>
  <button class="hamburger" id="navToggle" aria-expanded="false" aria-controls="mainNav" aria-label="Toggle navigation">☰ Menu</button>
  <nav id="mainNav" class="nav" aria-label="Main navigation">${hd.navItems.map((n) => link(n)).join('')}${hd.ctaShow && hd.ctaLabel ? link({ href: hd.ctaHref, label: hd.ctaLabel }, 'nav-club') : ''}</nav>
 </div>
</header>
<main id="main">${body}
</main>
<footer>
 <div class="wrap"><div class="footer-grid" style="--cols:${Math.max(c.footer.columns.length, 1)}">
  <div class="footer-brand"><a href="#home">${img(c.footer.logo, hd.logoAlt)}</a>${c.footer.text ? `<p>${h(c.footer.text)}</p>` : ''}</div>
  ${c.footer.columns.map((col) => `<div><h3>${h(col.title)}</h3><div class="footer-links">${col.links.map((l) => link(l)).join('')}</div></div>`).join('\n  ')}
 </div><div class="bottom"><span>© <span id="copyrightYear">${new Date().getFullYear()}</span> ${h(c.footer.copyright)}.</span>${c.footer.bottomNote ? `<span>${h(c.footer.bottomNote)}</span>` : ''}${c.footer.backToTop ? `<a href="#home">${h(c.footer.backToTop)}</a>` : ''}</div></div>
</footer>
<dialog id="profileDialog" aria-labelledby="profileTitle"><div class="dialog-head"><strong>${h(L.profileHeading)}</strong><button type="button" class="close" data-close="profileDialog" aria-label="Close profile">×</button></div><div id="profileBody" class="dialog-content"></div></dialog>
<dialog id="galleryDialog" class="modal-photo" aria-labelledby="galleryTitle"><div class="dialog-head"><strong id="galleryTitle"></strong><button type="button" class="close" data-close="galleryDialog" aria-label="Close image">×</button></div><div class="dialog-content"><figure><img id="galleryImage" class="modal-image" alt=""></figure></div></dialog>
<script id="site-data" type="application/json">${json}</script>
<script src="/assets/site.js?v=${assetVersion}" defer></script>
</body>
</html>`;
}
