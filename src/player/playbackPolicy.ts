/**
 * Playback policy — the ONE place where preview / live-full-screen / VOD behavior
 * differences live. `AvplayPlayer` used to decide these per-method via scattered
 * `this.preview ? … : (isLive ? … : …)` ternaries (10+ call sites across the file) —
 * easy to update 2 of 3 and silently break the third. Every mode-dependent constant
 * or behavior toggle now lives in exactly one of the three policy objects below;
 * `AvplayPlayer` only ever reads `this.policy.<field>`, never re-derives the mode.
 *
 * IMPORTANT: `preview` only ever applies to LIVE channels (the windowed channel-list
 * glance) — there is no "preview" of a movie/series. So the three modes are:
 *   PREVIEW  — a glance at a live channel while browsing (this.preview === true)
 *   LIVE     — a committed, full-screen live channel (isLive === true, not preview)
 *   VOD      — a movie or series episode (isLive === false)
 *
 * This is a pure extraction: values match the previous inline constants/ternaries
 * exactly, so behavior is unchanged. Adding a NEW mode-specific rule means adding a
 * field here (typed, so TypeScript forces every mode to have an explicit value) —
 * never adding another inline `if (this.preview)` in avplay.ts.
 */

export type PlaybackMode = 'preview' | 'live' | 'vod';

export interface PlaybackPolicy {
  readonly mode: PlaybackMode;

  // --- Timeouts / native tuning -------------------------------------------------
  /** ms: reachability pre-gate budget for a risky raw http:// origin before the
   *  blocking native open() — see probeReachable() in avplay.ts. */
  readonly probeTimeoutMs: number;
  /** ms: NEVER-HANG watchdog armed after open(); fires a synthetic error into the
   *  heal ladder if prepareAsync never calls back. */
  readonly prepareTimeoutMs: number;
  /** seconds: native pre-roll buffer depth requested before first playback. */
  readonly bufferForPlaySec: number;
  /** seconds: native hard bound on the buffering state (setTimeoutForBuffering). */
  readonly nativeBufferingBoundSec: number;
  /** ms: whole-chain reconnect backoff cap — null = no cap (use the raw backoff
   *  ladder as-is). A long black screen is worse than escalating, so live modes cap it. */
  readonly backoffCapMs: number | null;
  /** ms: LIVE-only — after the heal ladder gives up, how often to keep quietly
   *  re-trying so an over-subscribed source auto-recovers. Unused (0) elsewhere. */
  readonly liveRecoverBackoffMs: number;
  /** ms: HARD wall-clock ceiling for the WHOLE attempt (every hop combined), from
   *  play() to a terminal outcome — null = no extra ceiling (the existing per-hop
   *  prepare watchdog + heal budget already bound it). PREVIEW-only: performance
   *  matters more than reliability for a glance (explicit product requirement), so
   *  a preview must give up on a fixed, tight schedule NO MATTER how many hops or
   *  what native call is slow — it does not retry-its-way past this regardless of
   *  per-hop budgets summing higher. Independent of prepareTimeoutMs (which only
   *  bounds a SINGLE hop) — this bounds the whole preview, direct hop + proxy hop
   *  together, closing the gap where two in-budget hops could still add up to more
   *  than a glance should ever take. */
  readonly totalBudgetMs: number | null;

  // --- Behavior toggles ----------------------------------------------------------
  /** Arm the periodic codec inspection (getTotalTrackInfo) after prepare. Preview
   *  stays light — a glance must not tax the panel's single decoder with native
   *  track-info polling while browsing. */
  readonly monitorsAfterPrepared: boolean;
  /** Arm the cheap JS-only stall watchdog (a Date.now() comparison, no native calls)
   *  after prepare. Unlike monitorsAfterPrepared, this is ALSO on for preview: a
   *  glance that renders one frame then silently freezes (decoder wedged / feed
   *  stopped delivering) must not sit frozen forever — see stallTimeoutMs. On fire,
   *  it routes through the EXISTING preview-safe onAvError branch (one proxy hop,
   *  then fail() — never the full heal ladder), so this adds no extra decode load,
   *  just an honest give-up instead of an indefinite frozen frame. */
  readonly monitorsStallAfterPrepared: boolean;
  /** ms: no playtime progress this long after prepare → treat as a stall (see
   *  monitorsStallAfterPrepared). Preview uses a short fuse — a glance should never
   *  sit on a frozen first frame for as long as a committed watch would tolerate. */
  readonly stallTimeoutMs: number;
  /** Reveal (hide the loading overlay) as soon as the first real frame lands. */
  readonly revealsOnFirstFrame: boolean;
  /** Record the onQuality telemetry verdict once the stream proves it plays. */
  readonly reportsQuality: boolean;
  /** Also record the verdict when the stream FAILS.
   *
   * ⚠️ SEPARADO DE `reportsQuality` DE PROPÓSITO, e a assimetria é o ponto. O
   * PREVIEW abre com orçamento apertado (`totalBudgetMs` 4.200 ms contra os
   * 13.000 ms de `prepareTimeoutMs` da sintonia cheia), e há canais REAIS
   * medidos que tocam em 5,5 s e 11,0 s. Se o preview reportasse falha, o
   * watchdog de 4,2 s condenaria canais perfeitamente bons — e o veredito é
   * CROSS-USER: envenenaria a lição de todos os aparelhos.
   *
   * Já o SUCESSO do preview é prova forte na direção segura: se o feed tocou no
   * aperto, toca no confortável. Na dúvida, não escreva — uma base pequena e
   * correta vale mais que uma grande e envenenada. */
  readonly reportsFailureQuality: boolean;
  /** Record per-channel preview-outcome learning (see lib/previewPref). */
  readonly learnsPreviewOutcome: boolean;
  /** Run the FULL heal ladder (retry → mirror/cross-source → codec-audio-failover →
   *  chain-retry → source-refresh) on error. False = a single direct→proxy hop, then
   *  give up — a glance is near single-shot by design (see onAvError's preview branch). */
  readonly runsHealLadder: boolean;
  /** Try alternate audio tracks after a codec failure once video already decoded. */
  readonly triesAudioFailover: boolean;
  /** On a terminal failure, never dead-end: keep low-frequency reconnecting forever
   *  instead of surfacing a stuck error (a blipping/over-subscribed live source
   *  recovers on its own). VOD/preview still terminate — a finite asset that won't
   *  load IS an error, and a glance simply moves on. */
  readonly neverDeadEndsOnFailure: boolean;
  /** ms: LIVE-only ceiling on `neverDeadEndsOnFailure`'s perpetual retry — but ONLY
   *  while the channel has never once rendered a real frame since this watch began
   *  (see `tuneStartAt`/`everPlayedThisTune`). A channel that WAS playing and then
   *  blips keeps retrying forever, exactly as before (that's the whole point of
   *  never-dead-ends: a popular/over-subscribed source recovers on its own). But a
   *  channel that NEVER produced a single frame — a genuinely dead source, not a
   *  blip — has nothing to "recover" from; retrying it forever just burns battery/
   *  bandwidth and (worse) leaves the user staring at an indefinite "Reconnecting…"
   *  with no idea whether to keep waiting or give up. After this many ms with zero
   *  frames ever shown, surface an honest `error` (code 'timeout') with Retry/Back
   *  instead of continuing to spin — re-entering the channel starts a brand new
   *  budget. null = no ceiling (VOD/preview don't use neverDeadEndsOnFailure at all,
   *  so this is moot for them). */
  readonly neverPlayedGiveUpMs: number | null;
  /** On a terminal CODEC failure, offer the one-gesture phone handoff instead of a
   *  dead-end error (the phone decodes far more formats than this TV's hardware). */
  readonly offersPhoneHandoffOnCodecFail: boolean;
  /** How the "this channel previously wedged the native player" crasher guard
   *  reacts: silently skip (a glance never hands off) or offer the phone handoff
   *  with a "try on TV anyway" escape (the user explicitly chose this). */
  readonly onCrasherDetected: 'disable' | 'phoneHandoff';
}

const PREVIEW_POLICY: PlaybackPolicy = {
  mode: 'preview',
  probeTimeoutMs: 1_200,
  // 3_200 (was 2_500): real-TV measurement against a live Xtream origin showed a
  // CONSISTENT, fully-successful prepare() taking 2.1–2.4s (6/6 trials, direct webapis.avplay
  // calls bypassing the app) — i.e. genuinely reliable channels (CazéTV, Combate) were losing
  // a near-coin-flip race against the old 2_500ms budget, getting misclassified 'failed' and
  // locked into the 15-min preview skip. 3_200ms restores a real ~800-1100ms safety margin
  // over the observed latency while still giving up well before it'd feel sluggish.
  prepareTimeoutMs: 3_200,
  bufferForPlaySec: 1.5,   // preview only ever targets a live channel
  nativeBufferingBoundSec: 10,
  backoffCapMs: null,
  liveRecoverBackoffMs: 0,
  totalBudgetMs: 4_200, // ~2 hops' worth of prepareTimeoutMs+probeTimeoutMs, not the sum of a
                        // possible retry pile-up — the hard "a glance NEVER blocks the D-pad
                        // this long" ceiling (real field data showed 1.3–31s failures, far past
                        // any single hop's budget; see PREVIEW_TOTAL_BUDGET_MS note in avplay.ts).
                        // Raised alongside prepareTimeoutMs (2_500→3_200) to keep the same
                        // "~1 hop + a bit" ratio, not the old (now too-tight) absolute value.
  monitorsAfterPrepared: false,
  // 3_500 (not the live/VOD 8_000): a glance renders its first frame in ~1-3s when
  // healthy (see PREVIEW_SLOW_MS). Real-TV reports showed previews rendering one
  // (or a few) frames then freezing solid — nothing ever cut them loose, because
  // this watchdog was previously OFF entirely for preview (monitorsAfterPrepared
  // gated both the heavy codec-inspect AND the cheap stall check together). A
  // frozen preview tile is worse than a quick, honest give-up back to the tile art.
  monitorsStallAfterPrepared: true,
  stallTimeoutMs: 3_500,
  revealsOnFirstFrame: false,
  reportsQuality: true,        // o glance PROVA que o feed toca — ver reportsFailureQuality
  reportsFailureQuality: false, // …mas o orçamento de 4,2 s condenaria canais bons
  learnsPreviewOutcome: true,
  runsHealLadder: false,
  triesAudioFailover: false,
  neverDeadEndsOnFailure: false,
  neverPlayedGiveUpMs: null,
  offersPhoneHandoffOnCodecFail: false,
  onCrasherDetected: 'disable',
};

const LIVE_POLICY: PlaybackPolicy = {
  mode: 'live',
  probeTimeoutMs: 2_000,
  prepareTimeoutMs: 13_000,
  bufferForPlaySec: 1.5,   // thin pre-roll: live should appear sooner; stall watchdog covers it
  nativeBufferingBoundSec: 10,
  backoffCapMs: 4_500,     // BACKOFF_MAX_LIVE_MS — escalate rather than sit on a long black screen
  liveRecoverBackoffMs: 12_000,
  totalBudgetMs: null,     // the existing heal budget (25s) + never-dead-end already govern this
  monitorsAfterPrepared: true,
  monitorsStallAfterPrepared: true,
  stallTimeoutMs: 8_000,   // STALL_TIMEOUT_MS — a committed watch tolerates a longer blip
  revealsOnFirstFrame: true,
  reportsQuality: true,
  reportsFailureQuality: true,  // orçamento generoso + escada de heal completa: uma falha aqui é real
  learnsPreviewOutcome: false,
  runsHealLadder: true,
  triesAudioFailover: true,
  neverDeadEndsOnFailure: true,
  neverPlayedGiveUpMs: 60_000, // 1 minute of never showing a single frame → give up, don't spin forever
  offersPhoneHandoffOnCodecFail: true,
  onCrasherDetected: 'phoneHandoff',
};

const VOD_POLICY: PlaybackPolicy = {
  mode: 'vod',
  probeTimeoutMs: 2_000,
  prepareTimeoutMs: 25_000, // VOD may legitimately take longer to start than live
  bufferForPlaySec: 3,      // seek/scrub benefits from a fatter pre-roll
  nativeBufferingBoundSec: 30,
  backoffCapMs: null,       // no long-black-screen concern once committed to a movie/episode
  liveRecoverBackoffMs: 0,
  totalBudgetMs: null,      // a committed VOD watch waits out prepareTimeoutMs/heal budget instead
  monitorsAfterPrepared: true,
  monitorsStallAfterPrepared: true,
  stallTimeoutMs: 8_000,    // STALL_TIMEOUT_MS — same tolerance as live
  revealsOnFirstFrame: true,
  reportsQuality: true,
  reportsFailureQuality: true,  // idem LIVE: o orçamento é generoso, a falha é real
  learnsPreviewOutcome: false,
  runsHealLadder: true,
  triesAudioFailover: true,
  neverDeadEndsOnFailure: false, // a finite asset that won't load IS an error
  neverPlayedGiveUpMs: null,
  offersPhoneHandoffOnCodecFail: false,
  onCrasherDetected: 'phoneHandoff',
};

/** Select the policy for this play(). `preview` always wins (it only ever applies
 *  to a live channel); otherwise it's LIVE vs VOD by content type. */
export function pickPolicy(preview: boolean, isLive: boolean): PlaybackPolicy {
  if (preview) return PREVIEW_POLICY;
  return isLive ? LIVE_POLICY : VOD_POLICY;
}
