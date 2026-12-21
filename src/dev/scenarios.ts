/**
 * DEV-ONLY scenario catalogue for the mock-native AVPlay harness. Each scenario
 * models a real Tizen failure/timing mode so the production engine (watchdog, heal
 * ladder, preview-latency learning, perf timing) can be exercised in a desktop
 * browser. Dead-code-eliminated from the `.wgt` (only imported behind import.meta.env.DEV).
 */
import type { MockScenario } from './mockNativeAvplay';

export const SCENARIOS: MockScenario[] = [
  // Healthy raw .ts — fast open, quick first frame. The baseline.
  { name: 'healthy_ts', openLatencyMs: 40, prepareMs: 300, firstFrameMs: 200, outcome: 'play' },
  // Slow HLS — a heavy synchronous open that would freeze the cursor if previewed.
  { name: 'slow_hls', openLatencyMs: 1800, block: 'busywait', prepareMs: 1200, firstFrameMs: 1400, outcome: 'play' },
  // Slow first frame on a cheap open — opens fine but takes >PREVIEW_SLOW_MS to show
  // → preview-learn should mark it 'slow' so it's skipped next time.
  { name: 'slow_first_frame', openLatencyMs: 50, prepareMs: 400, firstFrameMs: 2200, outcome: 'play' },
  // prepareAsync never calls back — the canonical hang. The never-hang watchdog MUST fire.
  { name: 'hang_prepare', openLatencyMs: 40, prepareMs: 'never', outcome: 'play' },
  // Connection failure on prepare — heal ladder retries/refreshes then terminates.
  { name: 'unreachable', openLatencyMs: 60, prepareMs: 500, outcome: 'unreachable' },
  // HEVC the panel can't decode — should fail over fast (codec-caps), not poison forever.
  { name: 'codec_hevc', openLatencyMs: 50, prepareMs: 350, firstFrameMs: 200, outcome: 'codec', hevc: true },
  // Audio decodes, video doesn't — audio-only detection.
  { name: 'audio_only', openLatencyMs: 50, prepareMs: 350, outcome: 'audio_only' },
  // Live drop after a good stretch — must reconnect, never exit by itself.
  { name: 'live_drop', openLatencyMs: 50, prepareMs: 350, firstFrameMs: 200, outcome: 'live_ended' },
  // A VOD movie (has duration) — resume/scrub semantics.
  { name: 'vod_movie', openLatencyMs: 80, prepareMs: 600, firstFrameMs: 400, outcome: 'play', durationMs: 90 * 60_000 },
  // PREVIEW TOTAL-BUDGET regression pair: the direct hop fails slow-but-within-its-OWN
  // per-hop prepare budget (1.6s < PREVIEW_PREPARE_TIMEOUT_MS's 2.5s), then the ONE
  // preview proxy hop is ALSO slow-but-within-ITS-own per-hop budget individually —
  // yet the two summed exceed what a glance should ever take. Models the real field
  // data (learned preview failures up to 31s) that a single per-hop watchdog can't
  // catch because no ONE hop is individually "too slow". See envFor() in perfHarness
  // for how these two are wired into one envelope's src + proxiedUrl.
  { name: 'preview_two_hop_direct', openLatencyMs: 60, prepareMs: 1_600, outcome: 'unreachable' },
  { name: 'preview_two_hop_proxy', openLatencyMs: 60, prepareMs: 2_600, firstFrameMs: 2_600, outcome: 'play' },
];

/** Named multi-step sequences the harness can run end-to-end. */
export const SEQUENCES: Record<string, string[]> = {
  // Rapid browse across channels (each previewed) — cursor must stay responsive.
  browse_storm: ['healthy_ts', 'healthy_ts', 'slow_first_frame', 'healthy_ts', 'codec_hevc', 'healthy_ts'],
  // The hang must be terminated by the watchdog, not freeze forever.
  hang_then_watchdog: ['hang_prepare'],
  // A failing feed heals/terminates within budget.
  fail_then_heal: ['unreachable'],
  // Full sweep of every scenario once.
  all: SCENARIOS.map((s) => s.name),
};
