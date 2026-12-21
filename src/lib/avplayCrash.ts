/**
 * Learn-and-avoid for streams that NATIVELY WEDGE Tizen AVPlay.
 *
 * Some channels — proven on-device with certain 24h-loop feeds whose codec is otherwise
 * benign (clean H.264 Main 720p, same profile as channels that play perfectly) — freeze
 * AVPlay's native demuxer/renderer during prepare (almost always an unmarked PTS
 * discontinuity where the loop restarts). When that happens the whole renderer wedges:
 * CDP dies, the remote goes dead, and the Tizen OS watchdog KILLS the app.
 *
 * A native wedge CANNOT be caught by a JS timeout — the JS thread lives in the SAME
 * renderer process that just froze, so no setTimeout/watchdog can ever fire. The only
 * possible defense is to REMEMBER which channel killed us and route it to the phone next
 * time instead of re-freezing on it.
 *
 * Mechanism (crash cookie): arm a cookie in localStorage right before the blocking open;
 * clear it the instant ANY avplay callback fires (proof the JS thread is still alive) or
 * on a clean stop/exit. If the app is killed while the cookie is still armed, the NEXT
 * boot reaps it → that channel is a confirmed AVPlay-crasher → phone handoff. A freshness
 * window rejects a stale cookie (so an unrelated kill can't false-mark), and a TTL
 * re-tests a crasher later (loops + servers change; a one-off blip shouldn't be permanent).
 *
 * INVARIANT (matches cacheRegistry's rule): this may only ROUTE-TO-PHONE, never make a
 * channel permanently unplayable — the TTL re-test guarantees recovery.
 */

const COOKIE = 'tellio-open-cookie';
const CRASHERS = 'tellio-avplay-crashers-v1';
const COOKIE_FRESH_MS = 90_000;      // a cookie older than this at boot ≠ this session's crash
const CRASH_TTL_MS = 24 * 3600_000;  // re-test a crasher after a day (loops/servers drift)

type Crashers = Record<string, { at: number; count: number }>;
function loadCrashers(): Crashers { try { return JSON.parse(localStorage.getItem(CRASHERS) || '{}') as Crashers; } catch { return {}; } }
function saveCrashers(m: Crashers): void { try { localStorage.setItem(CRASHERS, JSON.stringify(m)); } catch { /* quota */ } }

/** Arm right before the blocking open(). Cheap sync write. */
export function armCrashCookie(channelId?: string | null): void {
  if (!channelId) return;
  try { localStorage.setItem(COOKIE, JSON.stringify({ id: channelId, at: Date.now() })); } catch { /* quota */ }
}

/** Clear on ANY sign the JS thread is alive (any avplay callback) or a clean stop. */
export function clearCrashCookie(): void {
  try { localStorage.removeItem(COOKIE); } catch { /* noop */ }
}

/** Boot-time reap: a cookie that SURVIVED means the app was killed mid-open → mark that
 *  channel a crasher (only if the cookie is fresh — a stale one is not this crash). */
export function reapCrashCookie(): void {
  try {
    const raw = localStorage.getItem(COOKIE);
    if (!raw) return;
    localStorage.removeItem(COOKIE);
    const c = JSON.parse(raw) as { id?: string; at?: number };
    if (!c.id || !c.at || Date.now() - c.at > COOKIE_FRESH_MS) return; // stale → not a real crash
    const m = loadCrashers();
    m[c.id] = { at: Date.now(), count: (m[c.id]?.count ?? 0) + 1 };
    saveCrashers(m);
  } catch { /* noop */ }
}

/** Forget a channel's crasher mark — the escape hatch. IPTV is unstable even on good
 *  channels, so a single wedge can be a transient blip, NOT a persistent defect. When the
 *  user chooses "Try on TV anyway", we clear the mark and let the native player retry: if
 *  it plays, the false positive is gone; if it wedges again, the next boot re-marks it. */
export function clearCrasher(channelId?: string | null): void {
  if (!channelId) return;
  try { const m = loadCrashers(); if (m[channelId]) { delete m[channelId]; saveCrashers(m); } } catch { /* noop */ }
}

/** True if this channel wedged AVPlay recently (within the re-test TTL) → route to phone
 *  instead of opening it in the native player and freezing again. */
export function isAvplayCrasher(channelId?: string | null): boolean {
  if (!channelId) return false;
  try {
    const m = loadCrashers();
    const r = m[channelId];
    if (!r) return false;
    if (Date.now() - r.at > CRASH_TTL_MS) { delete m[channelId]; saveCrashers(m); return false; }
    return true;
  } catch { return false; }
}
