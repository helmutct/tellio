/**
 * Throttle for the LIVE heal ladder's "rung 5" full-source refresh (`healSource()`):
 * a device-local cooldown per channel so we don't repeat the EXPENSIVE, awaited,
 * full-catalog + full-EPG backend refresh every single heal cycle.
 *
 * IMPORTANT — this does NOT reduce retry resilience. It never blocks or skips a
 * PLAYBACK attempt: LIVE still retries forever (`neverDeadEndsOnFailure`), at the
 * same cadence, on the same candidates. It only rate-limits the ONE disproportionate
 * diagnostic sub-step (re-fetching the ENTIRE 2000+-channel catalog + the XMLTV EPG,
 * up to a 20s timeout, just to possibly get one channel's rotated URL) — a cost that
 * is equally wasteful whether the failure is transient or systemic, and that a
 * genuinely-dead origin cannot be fixed by anyway. Skipping the throttled refresh
 * simply falls through to the normal reconnect timer, which keeps trying the
 * existing (already-fetched) sources at the usual pace.
 *
 * Device-local, in-memory only (not persisted): a cooldown only needs to survive
 * for the lifetime of a single "stuck on this channel" session, not across app
 * restarts — an app restart is a natural, cheap reset of the cooldown.
 */
const COOLDOWN_MS = 3 * 60_000; // don't re-run the full catalog+EPG refresh more than ~1x/3min per channel

const lastAttemptAt = new Map<string, number>();

/** True if a full healSource() refresh is due for this channel (never attempted,
 *  or the cooldown has elapsed). Does not itself record anything — call
 *  `markHealAttempted` once the refresh is actually kicked off. */
export function shouldRunHealSource(channelKey: string): boolean {
  if (!channelKey) return true;
  const last = lastAttemptAt.get(channelKey);
  return last === undefined || Date.now() - last >= COOLDOWN_MS;
}

export function markHealAttempted(channelKey: string): void {
  if (!channelKey) return;
  lastAttemptAt.set(channelKey, Date.now());
}
