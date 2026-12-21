/**
 * inputMode — tracks whether the user's MOST RECENT input was a mouse/trackpad
 * (pointer) or the D-pad/keyboard/remote, so focus-driven side effects (auto
 * scrollIntoView, rail/list transform slides) can tell "the cursor merely
 * crossed this item" apart from "the user actually navigated here".
 *
 * WHY THIS EXISTS: `FocusButton` sets focus on `onMouseEnter` (so cards light
 * up under the cursor, the streaming-web standard). But several places also
 * key an auto-scroll/slide effect off "focus changed" — Rail.tsx/PosterRail.tsx
 * (translateX to keep the focused card one-in-from-left), Tv.tsx's channel
 * list + GuideGrid (translateY to keep the focused row `KEEP_TOP` from the
 * top), and FocusButton's own `scrollOnFocus` (`scrollIntoView`). Since hover
 * fires focus on every single item the mouse passes over — including ones
 * ALREADY on screen — those auto-scrolls fired constantly while just moving
 * the mouse across a list, with no click/intent at all: the exact "scroll
 * happens just from moving the mouse" bug reported 2026-07-19.
 *
 * Keyboard/remote navigation must keep auto-scrolling (that's the entire
 * reason it exists — D-pad focus can jump beyond the visible/virtualized
 * window). Pointer-driven focus changes should NOT force a scroll/slide: the
 * cursor is already visible feedback, and an item can only be hovered if it's
 * already on screen, so there is nothing useful to scroll to.
 *
 * MOUSE WHEEL is the one mouse input that IS deliberate navigation intent
 * (ChannelList/GuideGrid page channels/time on `deltaY`/`deltaX`, calling the
 * SAME `onFocusRow`/`setFocusedRow` that hover also drives) — so `wheel` is
 * treated like a keydown here, NOT like a hover. Without this, the very last
 * mouse move before scrolling (near-guaranteed, since you scroll where your
 * cursor already is) would leave `lastInputWasPointer` true and the gate
 * above would suppress the wheel-driven scroll too — the "wheel doesn't
 * work" regression this would otherwise cause.
 *
 * A mouse CLICK/PRESS (`pointerdown`) is likewise deliberate intent, not
 * passive hover — e.g. clicking a rail's ›/‹ paging arrow calls the exact
 * same `setCol`/slide path a hover would, and that click must still be
 * allowed to move the rail. Only `pointermove` (the cursor merely passing
 * over something, no button involved) counts as "hover" here.
 *
 * SCROLL-INDUCED PHANTOM HOVER (found 2026-07-19): while the user scrolls a
 * rail with the trackpad, their mouse CURSOR stays put on screen — but the
 * CARDS move underneath it. The browser re-runs hit-testing on every scroll
 * frame and fires real `mouseenter`/`mouseover` on whatever card now sits
 * under that stationary cursor, with NO accompanying `pointermove` (the
 * pointer's own coordinates never changed, only what's beneath them). Since
 * the user's last genuine input was the `wheel` gesture itself — which
 * `markIntentional` correctly treats as deliberate, non-hover intent — every
 * one of these phantom mouseenters fires while `isPointerDriven()` is
 * (correctly, per the wheel rule) FALSE. `FocusButton` then reads that as "a
 * keyboard/remote-like focus change" and forces its scripted `scrollTo`,
 * once PER CARD the scroll passes under the cursor — a feedback loop that
 * looks exactly like an unstoppable, accelerating scroll ("cursor do mouse
 * interfere no trackpad"). Fix: track the timestamp of the last REAL
 * `pointermove` and require one to have just happened (within
 * `HOVER_FRESH_MS`) before trusting a `mouseenter` as genuine hover intent —
 * see `wasRealPointerMoveRecent()`, used by `FocusButton` to gate its
 * mouse-driven `setFocus`.
 */

let lastInputWasPointer = false;
let lastPointerMoveAt = 0;

function markHover(e: PointerEvent) {
  // Only a genuine mouse/trackpad counts — touch has no hover, so treating a
  // touch tap as "pointer-driven" here is harmless either way, but excluding
  // it keeps the intent precise (this is specifically about the mouse-hover
  // side effect, not touch).
  if (e.pointerType === 'mouse' || e.pointerType === '') {
    lastInputWasPointer = true;
    lastPointerMoveAt = performance.now();
  }
}

function markIntentional() {
  // Keyboard/remote keys, mouse wheel, AND mouse clicks/presses are all
  // deliberate navigation intent, unlike passive hover — see notes above.
  lastInputWasPointer = false;
}

if (typeof window !== 'undefined') {
  window.addEventListener('pointermove', markHover, { capture: true, passive: true });
  window.addEventListener('pointerdown', markIntentional, { capture: true, passive: true });
  window.addEventListener('keydown', markIntentional, { capture: true });
  window.addEventListener('wheel', markIntentional, { capture: true, passive: true });
}

/** True if the most recent input was a mouse/trackpad, false if keyboard/remote. */
export function isPointerDriven(): boolean {
  return lastInputWasPointer;
}

// How fresh a real `pointermove` must be for a `mouseenter` to be trusted as
// genuine cursor motion. Real hovers fire pointermove + mouseenter in the same
// frame (a few ms apart at most); a scroll-induced phantom mouseenter (cursor
// stationary, content moving under it) has no recent pointermove at all — so
// this margin is generous for the real case while still rejecting the phantom
// one (a scroll gesture lasts hundreds of ms to seconds, far longer than this).
const HOVER_FRESH_MS = 120;

/** True if a genuine mouse/trackpad `pointermove` happened within the last
 *  `HOVER_FRESH_MS` — i.e. this `mouseenter` correlates with the cursor
 *  actually moving, not with content scrolling underneath a stationary
 *  cursor (see the "scroll-induced phantom hover" note above). */
export function wasRealPointerMoveRecent(): boolean {
  return performance.now() - lastPointerMoveAt < HOVER_FRESH_MS;
}
