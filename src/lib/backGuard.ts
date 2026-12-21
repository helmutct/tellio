/**
 * Back-guard registry — lets a screen with INTERNAL pop-able state (a drill-in, a
 * sub-view) intercept the remote Back key BEFORE the app's section-level Back
 * ladder runs. Without this, the app can't see a screen's private state (e.g.
 * BrowseScreen's genre drill) and over-navigates straight to Home.
 *
 * A screen registers a guard that returns true when it consumed Back (it popped
 * its own state, e.g. an in-screen drill or filter). The app's Back handler calls
 * `consumeBack()` first; if any guard (most-recently-registered first) returns
 * true, the app does nothing further.
 */

type BackGuard = () => boolean;

const guards: BackGuard[] = [];

/** Register a guard; returns an unregister fn (call on unmount). */
export function pushBackGuard(fn: BackGuard): () => void {
  guards.push(fn);
  return () => {
    const i = guards.indexOf(fn);
    if (i >= 0) guards.splice(i, 1);
  };
}

/** Run guards (innermost/most-recent first); true once one consumes the Back. */
export function consumeBack(): boolean {
  for (let i = guards.length - 1; i >= 0; i--) {
    try { if (guards[i]()) return true; } catch { /* a broken guard never blocks Back */ }
  }
  return false;
}
