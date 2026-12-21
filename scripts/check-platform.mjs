/**
 * Platform-constant guard.
 *
 * THE BUG THIS EXISTS TO PREVENT
 * ==============================
 * Three ship targets, two bundles: Tizen builds `dist/`, while web/PWA AND the
 * Android TV APK ship the SAME `dist-web/`. So `__TELLIO_PLATFORM__ === 'web'`
 * is TRUE ON A REAL TELEVISION.
 *
 * On 2026-07-22 that shipped three bugs at once — PairScreen's "Continue on
 * this device" and ShareButton at two call sites — all browser-only
 * affordances leaking onto Android TV, where there is no address bar and no
 * way to open a link. The fix was `isBrowserWeb()` (`webShell/deviceClass.ts`),
 * which is `web && !isRealTv()` and consults the native UiModeManager answer.
 *
 * That rule was enforced only by doc comments, i.e. by memory. This makes it a
 * build failure instead.
 *
 * WHY A GREP AND NOT A LINT RULE
 * ==============================
 * Because this guard is only COMPLETE if there is no alias to hide behind. A
 * syntax rule cannot follow `const IS_WEB = __TELLIO_PLATFORM__ === 'web'` and
 * then see `IS_WEB && <ShareButton/>` at a call site — which is exactly the
 * shape the 07-22 bugs had. Catching that needs type-aware linting, which is a
 * disproportionate cost for six branch sites.
 *
 * So the alias was removed instead: `IS_WEB` became `HAS_HISTORY_API`, named
 * for what it actually gates (a real History API — true on Android TV), and
 * the remaining legal uses are enumerated below. With no general-purpose alias
 * in the codebase, a plain textual check is sufficient.
 *
 * ADDING A SITE: only if the question is genuinely "which BUNDLE is this?"
 * (a build-time fact). If the question is "is this a plain browser rather than
 * a TV?" the answer is `isBrowserWeb()`, and it does not belong here.
 */
import { readFileSync, readdirSync, statSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join, relative } from 'path';

const here = dirname(fileURLToPath(import.meta.url));
const srcDir = join(here, '..', 'src');

/**
 * Files permitted to read the raw build constant, each with the reason.
 * Paths are relative to `src/`, POSIX separators.
 */
const ALLOWED = new Map([
  ['webShell/env.d.ts', 'declares the constant'],
  ['webShell/deviceClass.ts', 'defines isBrowserWeb() — the correct predicate'],
  ['webShell/WebShellGate.tsx', 'Tizen never renders the web shell at all'],
  ['webShell/registerServiceWorker.ts', 'no service worker in a Tizen widget'],
  ['main.tsx', 'picks the root component per bundle'],
  ['lib/nav/history.ts', 'real History API vs a no-op adapter'],
  ['App.tsx', 'HAS_HISTORY_API — routes Back through popstate'],
]);

const CONSTANT = '__TELLIO_PLATFORM__';

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

/** Strip comments so a doc comment ABOUT the rule never trips the rule. */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const offenders = [];
for (const file of walk(srcDir)) {
  const rel = relative(srcDir, file).split('\\').join('/');
  if (ALLOWED.has(rel)) continue;
  const code = stripComments(readFileSync(file, 'utf8'));
  if (!code.includes(CONSTANT)) continue;
  const line = code.split('\n').findIndex((l) => l.includes(CONSTANT)) + 1;
  offenders.push({ rel, line });
}

if (offenders.length) {
  console.error(`\n[check-platform] ${CONSTANT} used outside the allowlist:\n`);
  for (const o of offenders) console.error(`  src/${o.rel}:${o.line}`);
  console.error(`
This constant is TRUE ON ANDROID TV — it means "this is the web BUNDLE", not
"this is a browser". Android TV ships the same dist-web/ bundle inside a
Capacitor WebView.

  Hiding something a TV cannot use?   ->  isBrowserWeb()   (webShell/deviceClass.ts)
  Asking whether this is a real TV?   ->  isRealTv()
  Genuinely a per-BUNDLE build fact?  ->  add the file to ALLOWED in this script,
                                          with the reason.
`);
  process.exit(1);
}

console.log(`[check-platform] OK — ${CONSTANT} confined to ${ALLOWED.size} declared sites`);
