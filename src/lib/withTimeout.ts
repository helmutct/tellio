/**
 * Resolve `p`, but never later than `ms` — on timeout OR rejection, resolve
 * `fallback` instead.
 *
 * WHY THIS IS NOT `try/catch`
 * ===========================
 * A `catch` only fires when a promise REJECTS. It does nothing for a promise
 * that simply never settles, and both places this is used talk to a bridge
 * that can do exactly that:
 *
 *  - Tizen's IndexedDB (a blocked open, a wedged transaction) — the original
 *    caller, `channelCache.ts`, where a stall would hold up the channel load.
 *  - Capacitor's native plugin bridge (`androidTv.ts`) — if the native side is
 *    missing or wedged, `AndroidTvInfo.isTv()` returns a promise that never
 *    settles. That one was fatal: `main.tsx` awaits it BEFORE `createRoot`, so
 *    a hang meant the app never rendered at all — a permanent black screen on
 *    a TV, with a `try/catch` sitting right there that could never fire.
 *
 * Shared rather than copied: this was `channelCache.ts`'s private helper until
 * 2026-08-04, and the boot hang was the second instance of the same problem.
 */
export function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; resolve(fallback); } }, ms);
    p.then((v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } },
      () => { if (!done) { done = true; clearTimeout(t); resolve(fallback); } });
  });
}
