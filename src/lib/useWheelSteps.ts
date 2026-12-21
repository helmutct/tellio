import { useCallback, useRef } from 'react';

/** Events older than this (vs. `performance.now()` when we finally get to handle
 *  them) are backlog, not intent — see the big comment below. */
const STALE_MS = 180;
/** Matches the speed the user asked us to specifically tune the channel/rail
 *  screens to earlier — this is about GENUINE, back-to-back real notches, not
 *  about backlog (that's handled separately by the staleness check above). */
const COOLDOWN_MS = 110;

/**
 * useWheelSteps — turns raw wheel events into discrete "advance one row/column"
 * steps: exactly ONE notch = exactly ONE step, always, with a hard guarantee
 * that motion actually STOPS a fixed, short time after the user's last input.
 *
 * This has been through FOUR prior, flawed designs:
 *
 * 1. A per-event time-cooldown (~110ms): reacted to every wheel event AS
 *    DISPATCHED, gated only by rate (not by total count or by HOW OLD each
 *    event actually was). On a screen doing real main-thread work (e.g.
 *    Tv.tsx decoding/painting the live preview), the browser can queue a
 *    BACKLOG of dozens of wheel events during a "mini freeze"; every one of
 *    them still eventually got processed (just paced by the cooldown), so the
 *    list kept crawling for a second or more AFTER the user had already let
 *    go — "the scroll doesn't stop".
 * 2. A per-animation-frame PIXEL accumulator: fixed the immediate-backlog case
 *    but real mice don't send a clean multiple of a fixed px-per-step — the
 *    leftover remainder carried over between notches, so the SAME physical
 *    click unpredictably produced 0, 1, or 2 rows depending on what had
 *    accumulated before it — "crazy / makes no sense".
 * 3. Counting NOTCHES instead of pixels (always ±1/event) with a leading+
 *    trailing-merge throttle: fixed the drift, but during a cooldown window
 *    it only remembered the LATEST direction, discarding how many real
 *    notches actually happened — a genuinely fast, sustained scroll felt
 *    under-responsive. Worse: it still didn't fully kill a backlog, because
 *    the browser doesn't deliver a backlog as one instant burst — it trickles
 *    it out over the whole jank-recovery period, and the re-arm-while-pending
 *    loop just kept faithfully reacting to each new trickle for as long as
 *    that lasted — "first scrolls barely move, then it keeps scrolling by
 *    itself for a long time".
 * 4. Added `event.timeStamp` staleness filtering (drop events whose ORIGINAL
 *    hardware timestamp is already old by the time we see them — true
 *    backlog, not intent) on top of design #3 — fixed the backlog/replay
 *    problem correctly, but design #3's closures were captured PER RENDER:
 *    `onStep` is a fresh inline function every render, so `arm`'s recursive
 *    trailing setTimeout chain could end up executing an OLD render's
 *    `onStep` — which closes over an now-outdated base value (e.g. a stale
 *    `focusedRow`/`col` read at the time THAT closure was created). Applying
 *    a step from a stale base against the CURRENT state either silently
 *    no-ops (looks like "stopped obeying") or jumps to the wrong place (still
 *    looks like "scrolling on its own"). This is what was left over.
 *
 * The fix here: keep `onStep` in a ref that's updated on every render, and
 * have every callsite that fires a step (leading edge AND the deferred
 * trailing flush) read `onStepRef.current` at the moment it actually runs —
 * never a value captured back when the timer was scheduled. Combined with the
 * timestamp-staleness drop from design #4, both failure modes are gone at
 * once: state is always read fresh, and backlog from a resolved jank spell
 * never gets a chance to replay.
 */
export function useWheelSteps(onStep: (steps: number) => void, cooldownMs = COOLDOWN_MS): (delta: number, timeStamp: number) => void {
  const onStepRef = useRef(onStep);
  onStepRef.current = onStep; // always the latest — read fresh wherever it's invoked below

  const pendingDir = useRef<0 | 1 | -1>(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const armRef = useRef<() => void>(() => {});
  armRef.current = () => {
    timer.current = setTimeout(() => {
      timer.current = null;
      if (pendingDir.current !== 0) {
        const dir = pendingDir.current;
        pendingDir.current = 0;
        onStepRef.current(dir); // always fresh — never a stale closure
        armRef.current(); // more (fresh) notches may have queued while this one was pending
      }
      // else: nothing queued — let the chain end here, so nothing lingers after release.
    }, cooldownMs);
  };

  return useCallback((delta: number, timeStamp: number) => {
    if (Math.abs(delta) < 4) return; // ignore sub-pixel jitter, not a real notch
    if (performance.now() - timeStamp > STALE_MS) return; // backlog, not intent — drop
    const dir = delta > 0 ? 1 : -1;
    if (timer.current == null) {
      onStepRef.current(dir); // leading edge — the first notch of a burst is always instant
      armRef.current();
    } else {
      pendingDir.current = dir; // still cooling down — remember the latest direction only
    }
  }, []); // stable forever — reads onStep/arm via refs, never needs to be recreated
}
