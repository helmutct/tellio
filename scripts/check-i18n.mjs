/**
 * TV i18n parity guard — every locale in src/lib/i18n.ts must define the SAME keys
 * as EN. t() falls back to EN[key] for a missing key, so a gap silently shows English
 * to a non-English user ("same experience" regression). Runs in the build; exits 1 on
 * any missing/extra key. Mirrors the website's messages check-i18n.mjs.
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, '..', 'src', 'lib', 'i18n.ts');
const lines = readFileSync(file, 'utf8').split('\n');

const LOCALES = ['EN', 'PT', 'ES', 'HI', 'JA', 'KO', 'FR', 'DE'];

// ⚠️ DUAS FORMAS, e ignorar a segunda deixou este script CEGO.
//
// EN continua um literal `const EN: Dict = { … }`. Os outros 7 viraram strings
// JSON (`const PT_JSON = '{…}'`), parseadas só quando alguém usa o idioma —
// construí-los como literais custava ~33 ms em toda abertura, para dicionários
// que a sessão nunca usa.
//
// Este script varria só a forma literal. Depois da mudança ele reportou "0
// keys" para os 7 e declarou paridade perfeita — e então acusou 184 chaves
// órfãs, porque nenhum locale as definia. Um verificador que não entende o
// formato não falha: ele APROVA tudo e depois acusa o inocente.
const keysOf = {};

// (a) o literal — EN
{
  const s = lines.findIndex((l) => /^const EN: Dict = \{/.test(l));
  const keyRe = /^\s*(['"])(.+?)\1\s*:/;
  const set = new Set();
  for (let i = s + 1; i < lines.length; i++) {
    if (/^\};/.test(lines[i])) break;
    const m = lines[i].match(keyRe);
    if (m) set.add(m[2]);
  }
  keysOf.EN = set;
}

// (b) as strings JSON — os outros 7
for (const loc of LOCALES) {
  if (loc === 'EN') continue;
  const line = lines.find((l) => l.startsWith(`const ${loc}_JSON = '`));
  if (!line) { keysOf[loc] = new Set(); continue; }
  const raw = line.slice(line.indexOf("'") + 1, line.lastIndexOf("'"));
  // o gerador escapou `\` e `'` para caber num literal de string TS
  const json = raw.replace(/\\'/g, "'").replace(/\\\\/g, '\\');
  try {
    keysOf[loc] = new Set(Object.keys(JSON.parse(json)));
  } catch (e) {
    console.error(`[check-i18n] ✗ ${loc}_JSON não é JSON válido: ${e.message}`);
    process.exit(1);
  }
}

const ref = keysOf.EN;
console.log(`[check-i18n] reference=EN (${ref.size} keys)`);
let ok = true;
for (const loc of LOCALES) {
  if (loc === 'EN') continue;
  const set = keysOf[loc];
  const missing = [...ref].filter((k) => !set.has(k));
  const extra = [...set].filter((k) => !ref.has(k));
  if (missing.length || extra.length) {
    ok = false;
    console.error(`  ✗ ${loc}: ${set.size} keys`);
    if (missing.length) console.error(`     MISSING (${missing.length}): ${missing.join(', ')}`);
    if (extra.length) console.error(`     EXTRA (${extra.length}): ${extra.join(', ')}`);
  } else {
    console.log(`  ✓ ${loc}: ${set.size} keys`);
  }
}
if (!ok) {
  console.error('[check-i18n] ✗ TV locale parity FAILED');
  process.exit(1);
}
console.log('[check-i18n] ✓ all locales at parity with EN');
// Parity alone is NOT enough. Every locale can agree perfectly while the CODE
// calls a key none of them defines — `t()` then falls back to returning the
// KEY, so the screen renders "signin.title" as literal text.
//
// That shipped once: a sibling app was forked from this one with only its own
// keys, but it also inherited two screens whose 37 keys were left behind. Parity passed, both builds passed, and the deployed sign-in
// page rendered raw key names. Only opening it in a browser caught it.
//
// So: scan the source for `t('...')` and require every key to exist.
import { readdirSync, statSync } from 'fs';

const SRC = join(here, '..', 'src');
function walk(dir) {
  return readdirSync(dir).flatMap((e) => {
    const full = join(dir, e);
    return statSync(full).isDirectory() ? walk(full) : /\.tsx?$/.test(full) ? [full] : [];
  });
}

const used = new Map();
for (const file of walk(SRC)) {
  if (/\.test\.tsx?$/.test(file)) continue;
  if (file.includes("/src/controle/")) continue; // tem textos próprios, conferidos em porteiro.test.ts
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(/\bt\(\s*['"]([a-zA-Z0-9_.]+)['"]/g)) {
    if (!used.has(m[1])) used.set(m[1], file);
  }
}

const undefinedKeys = [...used].filter(([k]) => !ref.has(k));
if (undefinedKeys.length) {
  console.error(`[check-i18n] ✗ ${undefinedKeys.length} key(s) used in code but defined in NO locale:`);
  for (const [k, file] of undefinedKeys) {
    console.error(`     ${k}   (${file.split('/src/')[1]})`);
  }
  console.error('[check-i18n]   t() returns the KEY for these — the UI renders it as literal text.');
  process.exit(1);
}
console.log(`[check-i18n] ✓ all ${used.size} keys used in code are defined`);

