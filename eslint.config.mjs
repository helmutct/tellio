/**
 * A DELIBERATELY SMALL lint config: three rules, each earning its place.
 *
 * This is not a style linter. `tsc` runs in strict mode on every build and
 * catches the type errors; formatting is not enforced because there is nobody
 * to enforce it against. What is here are the three classes `tsc` provably
 * cannot see, each of which has already cost this codebase something.
 *
 * 1. `react-hooks/rules-of-hooks` (ERROR)
 *    `webShell/WebShellGate.tsx` carries the comment "so this stays lint-clean
 *    under rules-of-hooks" — written for a linter that was never installed, so
 *    the convention survived on memory alone. It did not survive: the website's
 *    `party/page.tsx` shipped "Rendered more hooks than during the previous
 *    render" by calling hooks after an early return. `WebShellGate` returns
 *    early on the platform constant, so one hook added above that line is the
 *    same crash. Zero false positives, no type information needed.
 *
 * 2. `react-hooks/exhaustive-deps` (WARN)
 *    `lib/party.ts` and the karaoke stage are dense with
 *    `useCallback`/`useRef`/`useEffect` over a WebSocket lifecycle, where a
 *    stale closure does not throw — it silently does nothing. That is exactly
 *    the bug `party.ts` documents: the skip button was wired end to end and
 *    dead. WARN, not ERROR: this rule has real false positives, and a
 *    deliberately-omitted dep should be explained in a comment rather than
 *    blocking a build.
 *
 * 3. `@typescript-eslint/no-floating-promises` (ERROR)
 *    The one type-aware rule, and worth its cost. This codebase is full of
 *    `void somePromise()` at boot and in effects; a dropped rejection there is
 *    invisible — no console error, no crash, just a step that silently did not
 *    happen. Requires `projectService`, which is why the type-aware block below
 *    is scoped to `src/`.
 *
 * Everything else is off ON PURPOSE. If a fourth rule is added, it should come
 * with the same kind of evidence: a bug this repo actually had.
 */
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    // Build output and vendored assets — never linted.
    ignores: ['dist/**', 'dist-web/**', 'android/**', 'node_modules/**', 'web/**', 'public-web/**'],
  },
  js.configs.recommended,
  {
    // Applies everywhere, so it must sit OUTSIDE the `files: ['src/**']` block
    // below — `js.configs.recommended` is global, and a scoped override cannot
    // switch off a rule for the files it does not match.
    rules: {
      // `no-undef` cannot see TypeScript's global declarations, so it reports
      // `console`, `setTimeout`, `WebSocket`, `process` and `Buffer` as
      // undefined — 46 findings, none of them real. Resolving identifiers is
      // `tsc`'s job and it does it correctly via `lib`/`types`;
      // typescript-eslint recommends disabling this on TS for exactly this.
      'no-undef': 'off',
      // `tsc` already reports unused locals (noUnusedLocals), with better
      // messages and without a second pass.
      'no-unused-vars': 'off',
      // Style opinions that duplicate `tsc` or conflict with how this codebase
      // is deliberately written. Off so the three rules that matter stay
      // legible — a linter nobody reads protects nothing.
      'no-useless-assignment': 'off',
      'prefer-const': 'off',
      'no-irregular-whitespace': 'off',
      // Empty catch blocks are a deliberate idiom here: a failed cache read, a
      // dead socket or an unsupported AVPlay call must never break playback.
      // Every one carries a comment saying so.
      'no-empty': 'off',
    },
  },
  {
    // Type-aware linting is scoped to src/: it needs a TS program, and the
    // config files at the repo root are not in tsconfig's `include`.
    files: ['src/**/*.{ts,tsx}'],
    extends: [
      ...tseslint.configs.recommended,
      ...tseslint.configs.recommendedTypeChecked,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      // --- The three that earn their keep (see the header) ---
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // ERROR since the 23 inherited sites were cleared. They were almost all
      // ONE call — Norigin's `setFocus(key): Promise<void>` used as a
      // statement — so `void` is the honest annotation: focus is fire-and-
      // forget, and nothing was ever going to await it.
      //
      // Enforcing matters because the NEXT floating promise will not be a
      // focus call. A dropped rejection here is invisible: no console error,
      // no crash, just a step that silently did not happen.
      '@typescript-eslint/no-floating-promises': 'error',

      // --- Everything below is deliberately OFF ---
      //
      // `recommendedTypeChecked` is pulled in only to make
      // `no-floating-promises` available. Its other rules are style and
      // strictness opinions that `tsc --noEmit` already covers or that this
      // codebase deliberately does not follow. Turning them on would produce
      // hundreds of findings in working, shipped code — which trains everyone
      // to ignore the linter, defeating the point of the three above.
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-empty-function': 'off',
      '@typescript-eslint/restrict-template-expressions': 'off',
      '@typescript-eslint/no-misused-promises': 'off',
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
      '@typescript-eslint/unbound-method': 'off',
      // `tsc` already reports unused locals (noUnusedLocals), with better
      // messages and without a second pass.
      '@typescript-eslint/no-unused-vars': 'off',
      'no-unused-vars': 'off',
      // `no-undef` cannot see TypeScript's global declarations, so it reports
      // `console`, `setTimeout`, `WebSocket`, `process` and `Buffer` as
      // undefined — 46 findings, none of them real. Resolving identifiers is
      // `tsc`'s job and it does it correctly via `lib`/`types`; typescript-eslint
      // recommends disabling this rule on TS for exactly this reason.
      'no-undef': 'off',
      // Style opinions `tsc` either covers or that conflict with how this
      // codebase is deliberately written. Off so the three rules above stay
      // legible — a linter nobody reads protects nothing.
      'no-useless-assignment': 'off',
      'prefer-const': 'off',
      '@typescript-eslint/no-base-to-string': 'off',
      // Tizen's remote reports keycodes; `e.key` does not carry them. The
      // deprecation is acknowledged in `lib/remote.ts` and cannot be avoided.
      'no-deprecated': 'off',
      // Empty catch blocks are a deliberate idiom here: a failed cache read, a
      // dead socket, an unsupported AVPlay call must never break playback.
      // Every one carries a comment saying so.
      'no-empty': 'off',
    },
  },
  {
    // Node-run tests: the type-aware pass is scoped to app code, so these must
    // turn every type-requiring rule back off. Spreading `rules` INTO the
    // object matters — a bare `rules:` key after the spread would replace the
    // disabling wholesale and reintroduce the "rule requires type information"
    // crash.
    files: ['src/**/*.test.ts'],
    ...tseslint.configs.disableTypeChecked,
    rules: {
      ...tseslint.configs.disableTypeChecked.rules,
      '@typescript-eslint/no-floating-promises': 'off',
    },
  },
);
