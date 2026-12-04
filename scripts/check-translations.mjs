// Usage: node scripts/check-translations.mjs [--keys]
// Checks the TRANSLATIONS dictionary in dist/advanced-area-card.js against the
// texts the card marks for translation (N_("..."), _t("..."), _te("..."),
// _tn("one", "other", n), translate(hass, "...")).
//   - every language has exactly the same keys as the code uses
//   - no empty translations
//   - {placeholders} and {{template}} tokens match the English text
//   - plural texts hold every CLDR plural category of the language
// With --keys it prints the list of keys as JSON instead.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(join(root, "dist", "advanced-area-card.js"), "utf8");

const BEGIN = "// <translations-begin>";
const END = "// <translations-end>";
const begin = source.indexOf(BEGIN);
const end = source.indexOf(END);
if (begin < 0 || end < begin) {
  console.error(`Could not find the ${BEGIN} ... ${END} markers in dist/advanced-area-card.js`);
  process.exit(1);
}
const code = source.slice(0, begin) + source.slice(end + END.length);
const block = source.slice(begin + BEGIN.length, end);

const STR = String.raw`"((?:[^"\\]|\\.)*)"`;
const unescape = (raw) => JSON.parse(`"${raw}"`);
const keys = new Set();
const plurals = new Map(); // singular key -> plural English text

for (const m of code.matchAll(new RegExp(String.raw`(?<![\w$])N_\(\s*${STR}\s*\)`, "g"))) keys.add(unescape(m[1]));
for (const m of code.matchAll(new RegExp(String.raw`(?<![\w$])_te?\(\s*${STR}`, "g"))) keys.add(unescape(m[1]));
for (const m of code.matchAll(new RegExp(String.raw`(?<![\w$])translate\(\s*[\w.?$]+\s*,\s*${STR}`, "g"))) keys.add(unescape(m[1]));
for (const m of code.matchAll(new RegExp(String.raw`(?<![\w$])_tn\(\s*${STR}\s*,\s*${STR}`, "g"))) {
  keys.add(unescape(m[1]));
  plurals.set(unescape(m[1]), unescape(m[2]));
}

if (process.argv.includes("--keys")) {
  console.log(JSON.stringify([...keys].map((key) => ({ key, plural: plurals.get(key) ?? null })), null, 2));
  process.exit(0);
}

let TRANSLATIONS;
try {
  TRANSLATIONS = new Function(`${block}\nreturn TRANSLATIONS;`)();
} catch (error) {
  console.error(`The TRANSLATIONS block does not evaluate: ${error.message}`);
  process.exit(1);
}

const tokens = (text) => (String(text).match(/\{\{[^{}]+\}\}|\{[A-Za-z_]\w*\}/g) || []).sort().join("|");
const errors = [];
const languages = Object.keys(TRANSLATIONS);

for (const lang of languages) {
  let categories;
  try {
    categories = new Intl.PluralRules(lang).resolvedOptions().pluralCategories;
  } catch {
    errors.push(`${lang}: not a valid language tag`);
    continue;
  }
  const dict = TRANSLATIONS[lang];
  for (const key of keys) {
    if (!(key in dict)) { errors.push(`${lang}: missing "${key}"`); continue; }
    const value = dict[key];
    if (plurals.has(key)) {
      if (!value || typeof value !== "object") { errors.push(`${lang}: "${key}" must be an object with the plural forms ${categories.join(", ")}`); continue; }
      for (const category of categories) {
        if (typeof value[category] !== "string" || !value[category].trim()) errors.push(`${lang}: "${key}" has no "${category}" form`);
      }
      for (const category of Object.keys(value)) {
        if (!categories.includes(category)) errors.push(`${lang}: "${key}" has an unused plural form "${category}"`);
      }
      const expected = tokens(key);
      for (const category of categories) {
        const text = value[category];
        if (typeof text !== "string") continue;
        if (tokens(text) !== expected) {
          errors.push(`${lang}: "${key}" [${category}] placeholders differ (${tokens(text) || "none"} instead of ${expected})`);
        }
      }
    } else {
      if (typeof value !== "string" || !value.trim()) { errors.push(`${lang}: "${key}" is empty or not a string`); continue; }
      if (tokens(value) !== tokens(key)) errors.push(`${lang}: "${key}" placeholders differ (${tokens(value) || "none"} instead of ${tokens(key) || "none"})`);
    }
  }
  for (const key of Object.keys(dict)) {
    if (!keys.has(key)) errors.push(`${lang}: "${key}" is not used by the card (remove or fix the key)`);
  }
}

if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`\n${errors.length} translation problem(s) in ${languages.length} language(s).`);
  process.exit(1);
}
console.log(`OK: ${keys.size} texts, ${languages.length} language(s): ${languages.join(", ") || "none"}`);
