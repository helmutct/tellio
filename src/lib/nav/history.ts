/**
 * Platform-aware history adapter — the ONE seam between the app's navigation
 * state and the browser's real address bar / session history.
 *
 * On the Tizen build there is no address bar, no Back/Forward buttons, and no
 * link-sharing — the app is a single opaque webapp window. Touching
 * `window.history`/`location` there is pure risk for zero benefit, so this
 * adapter is a complete no-op on Tizen (every method is a safe do-nothing;
 * `subscribe` never fires). On the web/PWA build it's a thin wrapper over the
 * real History API, so `/title/movie/...` is a real, bookmarkable,
 * shareable, refresh-safe URL, and the OS/browser Back button works.
 *
 * Call sites in App.tsx never branch on platform themselves — they just call
 * `navHistory.push/replace/back()` unconditionally; the adapter is what's
 * platform-specific, so a mistake here can't leak into app logic.
 */
import { getCurrentFocusKey } from '@noriginmedia/norigin-spatial-navigation';

/**
 * Does this build run somewhere with a real History API?
 *
 * Deliberately NOT named `IS_WEB`. That name reads as "is a browser", and on
 * Android TV — which ships this exact `dist-web` bundle inside a Capacitor
 * WebView — the two come apart: there is no address bar and no user-visible
 * Back button, but `history.pushState`/`popstate` work normally, which is what
 * this flag actually gates. Conflating those meanings under one name is how
 * three browser-only affordances leaked onto real Android TVs on 2026-07-22.
 *
 * For "is this a plain browser, not a TV?" — the question those bugs were
 * really asking — use `isBrowserWeb()` from `webShell/deviceClass.ts`, which
 * is runtime and excludes Android TV.
 */
const HAS_HISTORY_API = __TELLIO_PLATFORM__ === 'web';

export interface NavHistory {
  /** Add a new entry (a deliberate "go deeper" navigation: new tab, opened
   *  title/actor, started watching something). No-op if already at that path. */
  push(path: string): void;
  /** Swap the CURRENT entry without adding a new one (e.g. the very first sync
   *  on boot, or a lateral change that isn't a "back-able" step). */
  replace(path: string): void;
  /** Ask the browser to go back one real history entry — the ONE mechanism
   *  that drives both the physical remote's Back key (web build) and the
   *  browser's own Back button to the exact same place, via `subscribe`. */
  back(): void;
  /** Fires on every real Back/Forward navigation (browser button, swipe,
   *  keyboard shortcut) with the resulting path — NEVER fires for our own
   *  push/replace calls (`pushState`/`replaceState` don't trigger `popstate`),
   *  so there's no feedback loop to guard against. */
  subscribe(cb: (path: string) => void): () => void;
  /** Current path (pathname + search), read once at boot for the initial
   *  deep-link parse. */
  current(): string;
  /** O item que tinha o foco quando esta página foi deixada para trás; só existe
   *  depois de um Voltar. É o que devolve a pessoa ao cartaz que ela abriu. */
  foco(): string | undefined;
}

function currentPath(): string {
  return window.location.pathname + window.location.search;
}

const webHistory: NavHistory = {
  push(path) {
    if (currentPath() === path) return;
    const foco = getCurrentFocusKey();
    if (foco && !foco.startsWith('nav-')) window.history.replaceState({ foco }, '');
    window.history.pushState(null, '', path);
  },
  replace(path) {
    if (currentPath() === path) return;
    window.history.replaceState(null, '', path);
  },
  back() {
    window.history.back();
  },
  subscribe(cb) {
    const onPop = () => cb(currentPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  },
  current: currentPath,
  foco: () => (window.history.state as { foco?: string } | null)?.foco,
};

// Tizen (and any non-web build): entirely inert. Every call is a safe no-op;
// `current()` returns '/' since there's no meaningful URL to read.
const noopHistory: NavHistory = {
  push() {},
  replace() {},
  back() {},
  subscribe() { return () => {}; },
  current: () => '/',
  foco: () => undefined,
};

export const navHistory: NavHistory = HAS_HISTORY_API ? webHistory : noopHistory;
