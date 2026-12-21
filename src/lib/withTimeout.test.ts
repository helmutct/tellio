/**
 * The boot-hang guard.
 *
 * WHY THIS TEST EXISTS
 * ====================
 * `main.tsx` awaits `detectAndroidTv()` before `createRoot`, so a promise that
 * never settles there is not a slow boot — it is a permanent black screen on a
 * television, with no error and no crash. A `try/catch` cannot catch it,
 * because nothing ever rejects.
 *
 * That is a failure mode you cannot observe by reading the code or by running
 * the app on working hardware: it only appears when the native bridge is
 * missing or wedged, which is exactly the case nobody tests. So it is pinned
 * here instead — the FIRST test in this app.
 *
 * The middle case is the one that matters. Delete the `setTimeout` from
 * `withTimeout` and the never-settling test hangs until the runner kills it.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { withTimeout } from './withTimeout';

describe('withTimeout', () => {
  it('passes a resolved value straight through', async () => {
    assert.equal(await withTimeout(Promise.resolve('real'), 1000, 'fallback'), 'real');
  });

  it('resolves the fallback when the promise NEVER settles', async () => {
    // The Android TV boot hang, exactly: a Capacitor bridge whose native side
    // is absent (an old APK without the plugin) returns this promise. No
    // rejection is ever delivered, so `catch` never runs.
    const neverSettles = new Promise<string>(() => {});
    assert.equal(await withTimeout(neverSettles, 20, 'fallback'), 'fallback');
  });

  it('resolves the fallback on rejection rather than propagating it', async () => {
    // The behaviour the old `try/catch` provided, preserved — otherwise
    // replacing it with a timeout would have swapped one failure for another.
    assert.equal(await withTimeout(Promise.reject(new Error('bridge')), 1000, 'fallback'), 'fallback');
  });

  it('keeps the first outcome when the promise settles after the timeout', async () => {
    // A late arrival must not overwrite the fallback the caller already acted
    // on — by then `main.tsx` has read the value and rendered.
    let resolveLate: (v: string) => void = () => {};
    const late = new Promise<string>((r) => { resolveLate = r; });
    const result = withTimeout(late, 10, 'fallback');
    await new Promise((r) => setTimeout(r, 40));
    resolveLate('too late');
    assert.equal(await result, 'fallback');
  });
});
