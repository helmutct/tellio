/**
 * Learned per-channel PREVIEW suitability — so the windowed live preview quietly gives
 * way to "press OK to watch" only for channels that genuinely FAILED to open, while a
 * channel that previewed successfully (even slowly) keeps previewing on return. Format
 * does NOT gate (any source can preview, TiviMate-style); `decidePreview` refuses only
 * Stalker (per-tap portal link) + a channel learned 'failed'. The 'slow' outcome is
 * informational (perf), NOT a skip — a working preview must keep working.
 *
 * Mirrors `streamPref.ts`: device-local, versioned key, TTL, write-throttled, and
 * MEASURE-ONLY (never speculatively inferred — only written from a real preview
 * open's outcome). Shorter TTL than streamPref because preview-worthiness drifts with
 * the network faster than a channel's feed identity does. Keyed by the envelope `id`
 * (same key as streamPref's profile) — but the two are independent: a channel can be
 * profiled to play well full-screen (via proxy) yet be preview-skipped (its direct
 * feed first-framed slowly). Preview only ever opens the direct `src`, never the proxy.
 *
 * INVARIANT: this store can only SKIP a preview — it can NEVER make a channel
 * unplayable. OK always opens the full player (which has the heal ladder).
 */
import { CACHE_KEYS } from './cacheRegistry';
import type { ErrKind } from '../player/avplay';

const LS_KEY = CACHE_KEYS.previewLat;
const TTL_MS = 3 * 24 * 3600_000;     // 3 days — preview-worthiness drifts with the network
const WRITE_THROTTLE_MS = 600_000;    // 10 min per key
const FAILED_RETEST_MS = 900_000;     // 15 min — re-attempt a 'failed' channel after this so it SELF-HEALS

export type PreviewOutcome = 'ok' | 'slow' | 'failed';
/** WHY a 'failed' outcome happened (codec/forbidden/unreachable/connection/generic — see
 *  avplay.ts's ErrKind). Undefined for 'ok'/'slow' (there's nothing to classify — it worked).
 *  Lets a failure be diagnosed from exported telemetry alone, without live device access. */
export type PreviewRecord = { outcome: PreviewOutcome; ms: number; at: number; kind?: ErrKind };
type Store = Record<string, PreviewRecord>;

function load(): Store {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}') as Store; } catch { return {}; }
}
function save(m: Store): void {
  try { localStorage.setItem(LS_KEY, JSON.stringify(m)); } catch { /* quota — ignore */ }
}

/** The last preview outcome for this channel, or null (unknown / expired). */
export function getPreviewRecord(channelKey: string): PreviewRecord | null {
  if (!channelKey) return null;
  const m = load();
  const r = m[channelKey];
  if (!r) return null;
  if (Date.now() - r.at > TTL_MS) { delete m[channelKey]; save(m); return null; }
  return r;
}

/** Record how a preview open actually went. `ms` = time-to-first-frame for 'ok'/'slow',
 *  time-to-fail for 'failed'. `kind` classifies WHY a 'failed' happened (omit for ok/slow).
 *  Throttled (10 min/key) + TTL-pruned. Measure-only. */
export function learnPreview(channelKey: string, outcome: PreviewOutcome, ms: number, kind?: ErrKind): void {
  if (!channelKey) return;
  const m = load();
  const now = Date.now();
  const prev = m[channelKey];
  if (prev && prev.outcome === outcome && now - prev.at < WRITE_THROTTLE_MS) return;
  for (const k of Object.keys(m)) if (now - m[k].at > TTL_MS) delete m[k]; // prune while here
  const rec: PreviewRecord = { outcome, ms, at: now };
  if (kind) rec.kind = kind;
  m[channelKey] = rec;
  save(m);
}

/** Pure gate: is this channel ELIGIBLE for an auto-preview attempt? Format does NOT
 *  gate here — reachability does, via an async probe before the blocking open (see
 *  `probePreviewReachable`), so any reachable channel of any source/format can
 *  preview (matching TiviMate). We only refuse:
 *   - Stalker (needs a per-tap portal link — too costly per focus), and
 *   - a channel learned 'failed' (its open errored/timed out / was unreachable) —
 *     NOT merely 'slow'. A preview that WORKED (even slowly) keeps previewing; only
 *     a genuine failure is remembered as "press OK to watch" (until the TTL re-tests). */
export function decidePreview(input: {
  srcKind?: string | null;
  channelKey: string;
}): 'preview' | 'skip' {
  if (input.srcKind === 'stalker') return 'skip';
  const r = getPreviewRecord(input.channelKey);
  // A 'failed' channel skips — but only for a COOLDOWN, then it re-attempts. Skipping is
  // what prevents re-learning, so a permanent skip would trap a channel that failed once
  // (transient blip, provider recovery, or a player-logic change like the proxy hop) as
  // "press OK" for the full TTL. The cooldown lets it self-heal: re-open → re-learn.
  if (r && r.outcome === 'failed' && Date.now() - r.at < FAILED_RETEST_MS) return 'skip';
  return 'preview';
}
