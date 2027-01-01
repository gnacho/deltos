/**
 * Checks every locale against English: same keys, same {{variables}} and tags,
 * the plural forms each language really needs, nothing empty. Also checks that
 * the literal keys used in the code exist (a missing one shows up raw in the UI).
 *
 *   npm run check:locales            all languages
 *   npm run check:locales -- de fr   only some
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const dir = join(root, 'src/i18n/locales');
const only = process.argv.slice(2);
const PLURAL = /_(zero|one|two|few|many|other)$/;
const problems = [];

function flatten(obj, prefix = '') {
  return Object.entries(obj).flatMap(([k, v]) =>
    v !== null && typeof v === 'object' ? flatten(v, `${prefix}${k}.`) : [[prefix + k, v]],
  );
}

const load = (lang) =>
  new Map(flatten(JSON.parse(readFileSync(join(dir, lang, 'translation.json'), 'utf8'))));

/** Variables and <tags>, sorted: order is free, presence is not. */
const marks = (s) => (String(s).match(/\{\{\s*[\w.]+\s*\}\}|<\/?\w+\s*\/?>/g) ?? []).sort().join(' ');

const en = load('en');
const pluralBases = new Set([...en.keys()].filter((k) => k.endsWith('_other')).map((k) => k.slice(0, -6)));
const baseOf = (key) => {
  const base = key.replace(PLURAL, '');
  return base !== key && pluralBases.has(base) ? base : null;
};

const declared = [
  ...readFileSync(join(root, 'src/i18n/languages.ts'), 'utf8').matchAll(/code: '(\w+)'/g),
].map((m) => m[1]);
const present = readdirSync(dir);
for (const l of declared) if (!present.includes(l)) problems.push(`${l}: declared but has no locale file`);
for (const l of present) if (!declared.includes(l)) problems.push(`${l}: has a locale file but is not declared`);

for (const lang of present.filter((l) => only.length === 0 || only.includes(l))) {
  const entries = load(lang);
  // Forms that whole numbers use; the rest (fractions, millions) are optional.
  const rules = new Intl.PluralRules(lang);
  const counts = Array.from({ length: 201 }, (_, n) => rules.select(n));
  const needed = new Set(counts);
  // "an hour ago": the number may be left out only where the form means exactly 1.
  const oneIsOne = counts.filter((c) => c === 'one').length === 1;
  const allowed = new Set(rules.resolvedOptions().pluralCategories);
  const expected = new Map();
  for (const [key, value] of en) {
    const base = baseOf(key);
    if (base) for (const c of needed) expected.set(`${base}_${c}`, en.get(`${base}_other`));
    else expected.set(key, value);
  }
  for (const [key, source] of expected) {
    const value = entries.get(key);
    if (value === undefined) problems.push(`${lang}: missing ${key}`);
    else if (typeof value !== 'string' || value.trim() === '') problems.push(`${lang}: empty ${key}`);
    else if (oneIsOne && baseOf(key) && key.endsWith('_one') && marks(value) === marks(source.replace('{{count}}', '')))
      continue;
    else if (marks(value) !== marks(source))
      problems.push(`${lang}: ${key} needs "${marks(source)}", has "${marks(value)}"`);
  }
  for (const key of entries.keys()) {
    if (expected.has(key)) continue;
    const base = baseOf(key);
    if (!base || !allowed.has(key.slice(base.length + 1))) problems.push(`${lang}: unexpected ${key}`);
  }
}

const sources = readdirSync(join(root, 'src'), { recursive: true })
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => readFileSync(join(root, 'src', f), 'utf8'));
for (const text of sources)
  for (const [, key] of text.matchAll(/(?:\bt\(\s*|i18nKey=\{?)['"]([a-zA-Z]\w*(?:\.\w+)+)['"]/g))
    if (!en.has(key) && !pluralBases.has(key)) problems.push(`code uses unknown key ${key}`);

if (problems.length > 0) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`locales ok: ${only.length || present.length} language(s), ${en.size} keys`);
