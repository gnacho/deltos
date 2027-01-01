// Every language offered by the landing has a complete i18n/<code>.json, an
// hreflang link and an option in the selector.
import { readFileSync, readdirSync } from 'node:fs';
const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const html = read('index.html');
const langs = JSON.parse(read('src/boot.ts').match(/LANGS = (\[[^\]]+\])/)[1].replaceAll("'", '"'));
const en = JSON.parse(read('i18n/en.json'));
const errors = [];
const tags = (s) => (s.match(/<[^>]+>/g) ?? []).sort().join('');
for (const [attr, group] of [['data-i18n', 'text'], ['data-i18n-alt', 'alt'], ['data-i18n-aria', 'aria']])
  for (const [, key] of html.matchAll(new RegExp(attr + '="([^"]+)"', 'g')))
    if (!(key in en[group])) errors.push(`en: missing ${group} ${key}`);
for (const lang of langs) {
  if (!html.includes(`<option value="${lang}"`)) errors.push(`${lang}: no option`);
  if (!html.includes(`hreflang="${lang}"`)) errors.push(`${lang}: no hreflang`);
  if (lang === 'es') continue;
  let dict;
  try { dict = JSON.parse(read(`i18n/${lang}.json`)); } catch (e) { errors.push(`${lang}: ${e.message}`); continue; }
  if (!dict.title) errors.push(`${lang}: no title`);
  for (const group of ['text', 'alt', 'aria']) {
    for (const [key, value] of Object.entries(en[group])) {
      const v = dict[group]?.[key];
      if (typeof v !== 'string' || !v.trim()) errors.push(`${lang}: missing ${group} ${key}`);
      else if (tags(v) !== tags(value)) errors.push(`${lang}: different markup in ${key}`);
    }
    for (const key of Object.keys(dict[group] ?? {})) if (!(key in en[group])) errors.push(`${lang}: unknown ${group} ${key}`);
  }
}
for (const f of readdirSync(new URL('i18n', import.meta.url)))
  if (!langs.includes(f.replace('.json', ''))) errors.push(`${f}: language not offered`);
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log(`landing languages ok: ${langs.length}`);
