// Validates and normalises a content document against shared/schema.js.
// Unknown keys are dropped, missing keys get empty values, and anything
// unsafe (script URLs, bad colours, oversized text) is reported as an error.
import { schema, emptyValue, getPath } from '../shared/schema.js';

const LINK = /^(#[\w-]*|\/(?!\/)[^\s]*|https?:\/\/[^\s]+|mailto:[^\s]+|tel:[+\d\s()-]+|profile:[a-z0-9-]+)$/i;
const IMAGE = /^(\/media\/[\w.-]+|https:\/\/[^\s"'<>]+)$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function clean(field, value, path, errors, root) {
  // Fields added in a later release start from their default instead of failing validation.
  if (value === undefined && field.default !== undefined) value = field.default;
  const err = (message) => { errors.push({ path, label: field.label, message }); };
  switch (field.type) {
    case 'object': {
      const src = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
      return Object.fromEntries(field.fields.map((f) => [f.key, clean(f, src[f.key], path ? `${path}.${f.key}` : f.key, errors, root)]));
    }
    case 'list': {
      const arr = Array.isArray(value) ? value : [];
      if (arr.length > (field.max || 100)) err(`At most ${field.max || 100} items are allowed.`);
      return arr.slice(0, field.max || 100).map((item, i) => clean({ type: 'object', fields: field.fields }, item, `${path}.${i}`, errors, root));
    }
    case 'strings': {
      const arr = Array.isArray(value) ? value : [];
      return arr.slice(0, field.max || 100).map((s) => String(s ?? '').slice(0, field.multiline ? 5000 : 300));
    }
    case 'order': {
      const keys = field.options.map((o) => o.value);
      const arr = (Array.isArray(value) ? value : []).filter((k, i, a) => keys.includes(k) && a.indexOf(k) === i);
      // A section added in a later release goes after the one it follows by default.
      keys.forEach((k, i) => { if (!arr.includes(k)) arr.splice(i === 0 ? 0 : arr.indexOf(keys[i - 1]) + 1, 0, k); });
      return arr;
    }
    case 'boolean': return value === undefined ? false : !!value;
    case 'select': {
      const v = String(value ?? '');
      if (field.options) {
        const ok = field.options.map((o) => o.value);
        return ok.includes(v) ? v : ok[0];
      }
      const allowed = getPath(root, field.optionsFrom);
      if (v && Array.isArray(allowed) && !allowed.includes(v)) err(`“${v}” is not one of the categories in ${field.optionsFrom.split('.').pop()}.`);
      return v.slice(0, 300);
    }
    case 'color': {
      const v = String(value ?? '').trim();
      if (!COLOR.test(v)) { err('Use a colour like #081d38.'); return '#000000'; }
      return v.toLowerCase();
    }
    case 'link': {
      const v = String(value ?? '').trim();
      if (v && !LINK.test(v)) err('Use #section, /path, https://…, mailto:…, tel:… or profile:<company id>.');
      return v.slice(0, 1000);
    }
    case 'image': {
      const v = String(value ?? '').trim();
      if (v && !IMAGE.test(v)) err('Choose an image from the media library or use an https:// image address.');
      return v.slice(0, 1000);
    }
    case 'email': {
      const v = String(value ?? '').trim();
      if (v && !EMAIL.test(v)) err('This is not a valid email address.');
      return v.slice(0, 200);
    }
    case 'text': case 'rich': {
      const v = String(value ?? '');
      const max = field.max || 300;
      if (v.length > max) err(`Keep this under ${max} characters.`);
      return field.type === 'text' ? v.replace(/[\r\n]+/g, ' ').slice(0, max) : v.replace(/\r/g, '').slice(0, max);
    }
    case 'textarea': {
      const v = String(value ?? '').replace(/\r/g, '');
      const max = field.max || 5000;
      if (v.length > max) err(`Keep this under ${max} characters.`);
      return v.slice(0, max);
    }
    default: return emptyValue(field);
  }
}

export function cleanContent(input) {
  const errors = [];
  // Select fields with optionsFrom validate against the incoming document.
  const value = clean(schema, input, '', errors, input);
  const ids = new Set();
  value.portfolio.companies.forEach((c, i) => {
    const path = `portfolio.companies.${i}.id`;
    if (!/^[a-z0-9-]{1,40}$/.test(c.id)) errors.push({ path, label: 'Short ID', message: 'Use lowercase letters, numbers and dashes.' });
    else if (ids.has(c.id)) errors.push({ path, label: 'Short ID', message: `The ID “${c.id}” is used by another company.` });
    ids.add(c.id);
    if (!c.name.trim()) errors.push({ path: `portfolio.companies.${i}.name`, label: 'Company name', message: 'A company needs a name.' });
  });
  return { value, errors };
}
