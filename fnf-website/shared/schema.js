// The content schema: the single description of everything editable on the
// public page. The admin panel builds its forms from it, the server validates
// every save against it, and render.js reads the resulting content.
//
// Field types:
//   text      single line            textarea  multi-line plain text
//   rich      short heading text: a new line breaks the line, *words* are highlighted in gold
//   link      #section, /path, https://…, mailto:…, tel:…, or profile:<company id> (opens a profile)
//   image     /media/… (from the media library) or an https:// image URL
//   email     email address          color     #rrggbb
//   boolean   on/off switch          select    one of `options` (or of the list at `optionsFrom`)
//   strings   list of text lines     list      list of items, each with `fields`
//   object    group of `fields`      order     arrange the keys given in `options`

const t = (key, label, o = {}) => ({ key, label, type: 'text', ...o });
const ta = (key, label, o = {}) => ({ key, label, type: 'textarea', ...o });
const rich = (key, label, o = {}) => ({ key, label, type: 'rich', help: 'Start a new line to break the heading. Wrap words in *asterisks* to highlight them in gold.', ...o });
const link = (key, label, o = {}) => ({ key, label, type: 'link', ...o });
const img = (key, label, o = {}) => ({ key, label, type: 'image', ...o });
const bool = (key, label, o = {}) => ({ key, label, type: 'boolean', ...o });
const color = (key, label, def) => ({ key, label, type: 'color', ...(def ? { default: def } : {}) });
const show = bool('show', 'Show this section on the page');

const INQUIRY_HELP = 'Optional. When clicked, the enquiry form is pre-filled with this enquiry type (it must match one of the enquiry types in Contact).';

const button = {
  type: 'list', itemLabel: 'label', max: 4, fields: [
    t('label', 'Button text'),
    link('href', 'Link'),
    { key: 'style', label: 'Style', type: 'select', options: [
      { value: 'gold', label: 'Gold (primary)' }, { value: 'light', label: 'Outline on dark' },
      { value: 'dark', label: 'Navy' }, { value: 'outline', label: 'Outline on light' }] },
    t('inquiry', 'Pre-fill enquiry type', { help: INQUIRY_HELP }),
  ],
};

export const SECTION_KEYS = ['hero', 'stats', 'legacyFeature', 'about', 'leadership', 'portfolio', 'projects', 'legacy', 'faq', 'contact'];
const SECTION_NAMES = {
  hero: 'Hero banner', stats: 'Key figures', legacyFeature: 'Legacy highlight', about: 'About', leadership: 'Leadership',
  portfolio: 'Group companies', projects: 'Projects', legacy: 'Legacy Country Club', faq: 'FAQ', contact: 'Contact',
};

export const schema = {
  type: 'object',
  fields: [
    {
      key: 'site', label: 'Site settings', type: 'object', icon: '⚙',
      description: 'Browser title, search-engine description, section order and maintenance mode.',
      fields: [
        t('title', 'Page title (browser tab & search results)', { max: 120 }),
        ta('description', 'Search-engine description', { max: 300, rows: 3 }),
        img('favicon', 'Browser tab icon', { help: 'Square PNG works best. Leave empty to use none.' }),
        img('shareImage', 'Social share image', { help: 'Shown when the site link is shared on social media or chat apps.' }),
        { key: 'sectionOrder', label: 'Section order', type: 'order', options: SECTION_KEYS.map((value) => ({ value, label: SECTION_NAMES[value] })),
          help: 'Drag or use the arrows to change the order of page sections. Hide a section from its own page.' },
        { key: 'maintenance', label: 'Maintenance mode', type: 'object', fields: [
          bool('enabled', 'Show a maintenance page to visitors instead of the site'),
          t('title', 'Maintenance heading'),
          ta('message', 'Maintenance message', { rows: 3 }),
        ] },
      ],
    },
    {
      key: 'theme', label: 'Brand colours', type: 'object', icon: '◐',
      description: 'The colour palette used across the whole page.',
      fields: [
        color('navy', 'Primary (navy)'), color('navy2', 'Primary, lighter'), color('gold', 'Accent (gold)'),
        color('goldDark', 'Accent, darker (text)'), color('ivory', 'Warm background'), color('paper', 'Page background'),
        color('ink', 'Body text'), color('muted', 'Secondary text'), color('footer', 'Footer background'),
      ],
    },
    {
      key: 'header', label: 'Header & menu', type: 'object', icon: '☰',
      description: 'Logo, top strip and the main navigation menu.',
      fields: [
        img('logo', 'Logo'), t('logoAlt', 'Logo description (for screen readers)'),
        bool('toplineShow', 'Show the thin strip above the header'),
        t('toplineText', 'Strip text'), t('toplineLinkLabel', 'Strip link text'), link('toplineLinkHref', 'Strip link'),
        t('toplineLinkInquiry', 'Strip link pre-fills enquiry type', { help: INQUIRY_HELP }),
        { key: 'navItems', label: 'Menu links', type: 'list', itemLabel: 'label', max: 10, fields: [t('label', 'Text'), link('href', 'Link')] },
        bool('ctaShow', 'Show the highlighted menu button'), t('ctaLabel', 'Highlighted button text'), link('ctaHref', 'Highlighted button link'),
      ],
    },
    {
      key: 'hero', label: 'Hero banner', type: 'object', icon: '★', section: true,
      description: 'The large banner at the top of the page.',
      fields: [
        show, t('eyebrow', 'Small label above the heading'), rich('title', 'Heading'), ta('text', 'Introduction', { rows: 3 }),
        { key: 'buttons', label: 'Buttons', ...button },
        img('image', 'Image'), t('imageAlt', 'Image description (for screen readers)'), t('caption', 'Image caption'),
      ],
    },
    {
      key: 'stats', label: 'Key figures', type: 'object', icon: '#', section: true,
      description: 'The strip of figures under the hero banner.',
      fields: [show, { key: 'items', label: 'Figures', type: 'list', itemLabel: 'value', max: 6, fields: [t('value', 'Figure', { max: 20 }), t('label', 'Caption')] }],
    },
    {
      key: 'legacyFeature', label: 'Legacy highlight', type: 'object', icon: '◆', section: true,
      description: 'The navy promotional box for Legacy Country Club.',
      fields: [
        show, img('logo', 'Emblem'), t('logoAlt', 'Emblem description'), t('eyebrow', 'Small label'), rich('title', 'Heading'),
        ta('text', 'Text', { rows: 3 }), { key: 'buttons', label: 'Buttons', ...button },
        img('image', 'Image'), t('imageAlt', 'Image description'), t('captionStrong', 'Caption highlight (large)'), t('caption', 'Caption'),
      ],
    },
    {
      key: 'about', label: 'About', type: 'object', icon: 'i', section: true,
      description: 'Who the group is, plus the three values.',
      fields: [
        show, t('eyebrow', 'Small label'), rich('title', 'Heading'), ta('intro', 'Lead paragraph', { rows: 3 }),
        { key: 'paragraphs', label: 'Further paragraphs', type: 'strings', multiline: true, max: 10 },
        { key: 'values', label: 'Values', type: 'list', itemLabel: 'title', max: 6, fields: [t('title', 'Title'), ta('text', 'Text', { rows: 2 })] },
      ],
    },
    {
      key: 'leadership', label: 'Leadership', type: 'object', icon: '♔', section: true,
      description: 'Founder members or leadership, each with a photo and a personal message.',
      fields: [
        show, t('eyebrow', 'Small label'), rich('title', 'Heading'), ta('text', 'Introduction', { rows: 2 }),
        {
          key: 'members', label: 'People', type: 'list', itemLabel: 'name', max: 8, addLabel: 'Add a person', fields: [
            img('photo', 'Photo', { help: 'A square head-and-shoulders photo works best; it is shown in a circle.' }),
            t('name', 'Name'), t('role', 'Title / position'),
            ta('message', 'Message', { rows: 8, max: 3000, help: 'Leave an empty line between paragraphs. Wrap words in *asterisks* to highlight them.' }),
          ],
        },
        {
          key: 'colors', label: 'Colours', type: 'object', fields: [
            color('background', 'Section background', '#ffffff'),
            color('heading', 'Heading', '#081d38'),
            color('headingHighlight', 'Heading highlight & small label', '#8a6b31'),
            color('card', 'Card background', '#faf9f6'),
            color('band', 'Band behind the photo', '#081d38'),
            color('ring', 'Ring around the photo', '#d4b36a'),
            color('text', 'Message text', '#637080'),
            color('highlight', 'Highlighted words in the message', '#8a6b31'),
            color('name', 'Name', '#081d38'),
            color('role', 'Title / position', '#637080'),
          ],
        },
      ],
    },
    {
      key: 'portfolio', label: 'Group companies', type: 'object', icon: '▦', section: true,
      description: 'The filterable directory of group concerns and investments.',
      fields: [
        show, t('eyebrow', 'Small label'), rich('title', 'Heading'), ta('text', 'Introduction', { rows: 3 }),
        { key: 'groups', label: 'Filter categories', type: 'strings', max: 20, help: 'Each company is assigned to one of these categories.' },
        {
          key: 'companies', label: 'Companies', type: 'list', itemLabel: 'name', max: 60, fields: [
            bool('visible', 'Show on the site'),
            t('id', 'Short ID', { max: 40, help: 'Lowercase letters, numbers and dashes. Used by profile:<id> links. Avoid changing it once set.' }),
            t('name', 'Company name'),
            { key: 'group', label: 'Filter category', type: 'select', optionsFrom: 'portfolio.groups' },
            t('sector', 'Sector label'),
            ta('description', 'Short description (card)', { rows: 2 }),
            ta('detail', 'Business overview (profile)', { rows: 4 }),
            { key: 'services', label: 'Services', type: 'strings', max: 15 },
            img('logo', 'Logo', { help: 'Leave empty to show the text wordmark below.' }),
            t('wordmark', 'Text wordmark (used when there is no logo)'),
            link('website', 'Website'), link('relatedWebsite', 'Related website'),
            ta('address', 'Office address', { rows: 2 }), { key: 'email', label: 'Email', type: 'email' },
            t('phone', 'Phone'), t('hotline', 'Hotline'),
            ta('note', 'Notice shown in the profile', { rows: 2 }),
          ],
        },
        {
          key: 'labels', label: 'Wording', type: 'object', fields: [
            t('all', 'Label of the “all” filter'), t('search', 'Search box placeholder'),
            t('count', 'Result count', { help: '{shown} and {total} are replaced by numbers.' }),
            t('cardMeta', 'Line on each card'), t('profileButton', 'Profile button'), t('websiteButton', 'Website link'),
            t('websitePending', 'Shown when there is no website'), t('logoPending', 'Shown under a text wordmark'),
            t('notConfirmed', 'Shown for missing contact details'), t('noResults', 'Shown when the search finds nothing'),
            t('profileHeading', 'Profile window title'), t('overview', 'Profile “overview” label'),
            t('profileEnquiry', 'Profile enquiry button'), t('profileWebsite', 'Profile website button'),
          ],
        },
      ],
    },
    {
      key: 'projects', label: 'Projects', type: 'object', icon: '▲', section: true,
      description: 'Flagship developments and initiatives.',
      fields: [
        show, t('eyebrow', 'Small label'), rich('title', 'Heading'), ta('text', 'Introduction', { rows: 3 }),
        {
          key: 'items', label: 'Projects', type: 'list', itemLabel: 'title', max: 12, fields: [
            t('title', 'Title'), t('sector', 'Small label'), ta('text', 'Description', { rows: 3 }),
            img('image', 'Image'), t('imageAlt', 'Image description'),
            { key: 'fit', label: 'Image fit', type: 'select', options: [{ value: 'cover', label: 'Fill the frame (crop)' }, { value: 'contain', label: 'Show whole image' }] },
            t('caption', 'Image tag'), t('linkLabel', 'Link text'), link('linkHref', 'Link'),
          ],
        },
      ],
    },
    {
      key: 'legacy', label: 'Legacy Country Club', type: 'object', icon: '♜', section: true,
      description: 'Membership experiences, member suite gallery and call to action.',
      fields: [
        show, t('eyebrow', 'Small label'), rich('title', 'Heading'), ta('text', 'Introduction', { rows: 3 }),
        { key: 'experiences', label: 'Experiences', type: 'list', itemLabel: 'title', max: 12, fields: [t('title', 'Title'), ta('text', 'Text', { rows: 2 })] },
        bool('suiteShow', 'Show the member suite gallery'),
        t('suiteEyebrow', 'Suite small label'), rich('suiteTitle', 'Suite heading'), t('suiteArea', 'Suite size'),
        { key: 'suiteCards', label: 'Suite pictures', type: 'list', itemLabel: 'title', max: 9, fields: [
          img('image', 'Image'), t('imageAlt', 'Image description'), t('title', 'Title'), ta('text', 'Text', { rows: 2 }),
          t('galleryTitle', 'Title in the enlarged view'),
        ] },
        ta('suiteNote', 'Small print under the gallery', { rows: 3 }),
        bool('ctaShow', 'Show the call-to-action box'),
        t('ctaTitle', 'Call-to-action heading'), ta('ctaText', 'Call-to-action text', { rows: 2 }),
        t('ctaLabel', 'Button text'), link('ctaHref', 'Button link'), t('ctaInquiry', 'Button pre-fills enquiry type', { help: INQUIRY_HELP }),
      ],
    },
    {
      key: 'faq', label: 'FAQ', type: 'object', icon: '?', section: true,
      description: 'Frequently asked questions.',
      fields: [
        show, t('eyebrow', 'Small label'), rich('title', 'Heading'),
        { key: 'items', label: 'Questions', type: 'list', itemLabel: 'question', max: 30, fields: [t('question', 'Question'), ta('answer', 'Answer', { rows: 3 })] },
      ],
    },
    {
      key: 'contact', label: 'Contact & enquiries', type: 'object', icon: '✉', section: true,
      description: 'Corporate contact details and the enquiry form.',
      fields: [
        show, t('eyebrow', 'Small label'), rich('title', 'Heading'), ta('text', 'Introduction', { rows: 3 }),
        ta('address', 'Head office address', { rows: 2 }), { key: 'email', label: 'Email', type: 'email' },
        t('phone', 'Phone'), t('hotline', 'Hotline'), t('domain', 'Website domain'),
        ta('note', 'Note under the contact details', { rows: 2 }),
        bool('formEnabled', 'Accept enquiries through the form', { help: 'Submissions appear under Enquiries in this admin panel.' }),
        t('formTitle', 'Form heading'),
        { key: 'enquiryTypes', label: 'Enquiry types', type: 'strings', max: 15 },
        { key: 'extraCompanyOptions', label: 'Extra “company / initiative” choices', type: 'strings', max: 15, help: 'Shown in the form alongside the group companies.' },
        t('submitLabel', 'Submit button text'), ta('formNote', 'Small print under the form', { rows: 2 }),
        ta('consentText', 'Consent checkbox text', { rows: 2, help: 'Leave empty to hide the checkbox.' }),
        ta('successMessage', 'Message after sending', { rows: 2 }),
        ta('disabledText', 'Shown instead of the form when enquiries are switched off', { rows: 2 }),
      ],
    },
    {
      key: 'footer', label: 'Footer', type: 'object', icon: '▁',
      description: 'Footer logo, link columns and bottom line.',
      fields: [
        img('logo', 'Footer logo'), ta('text', 'Text under the logo', { rows: 2 }),
        { key: 'columns', label: 'Link columns', type: 'list', itemLabel: 'title', max: 4, fields: [
          t('title', 'Column heading'),
          { key: 'links', label: 'Links', type: 'list', itemLabel: 'label', max: 10, fields: [
            t('label', 'Text'), link('href', 'Link', { help: 'Leave empty to show plain text.' }), t('inquiry', 'Pre-fill enquiry type', { help: INQUIRY_HELP }),
          ] },
        ] },
        t('copyright', 'Copyright name', { help: 'Shown as “© <year> <name>.”' }), t('bottomNote', 'Bottom note'), t('backToTop', '“Back to top” text'),
      ],
    },
  ],
};

export function emptyValue(field) {
  if (field.default !== undefined) return JSON.parse(JSON.stringify(field.default));
  switch (field.type) {
    case 'object': return Object.fromEntries(field.fields.map((f) => [f.key, emptyValue(f)]));
    case 'list': case 'strings': return [];
    case 'order': return field.options.map((o) => o.value);
    case 'boolean': return false;
    case 'select': return field.options ? field.options[0].value : '';
    default: return '';
  }
}

export function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
