/**
 * The ONE preview-state contract, shared by every surface that shows a focus
 * preview (the TV guide pane and the Discover billboard) so they can't drift.
 *
 *  idle    — resting info hero, nothing to peek
 *  loading — a glance is coming (open in flight)
 *  playing — the windowed video is showing
 *  failed  — the glance errored, but the channel is still watchable full-screen
 *  skipped — we deliberately did NOT auto-preview (Stalker / HLS / learned-slow);
 *            same affordance as failed: "press OK to watch"
 *
 * `failed` and `skipped` both surface the "press OK to watch" prompt — the channel
 * is fine, we just didn't auto-open it.
 */
export type PreviewState = 'idle' | 'loading' | 'playing' | 'failed' | 'skipped';

/** Centralised derivation (was inlined per-surface). `phase` is the player status
 *  phase string. */
export function derivePreviewState(a: { previewing: boolean; phase: string; skipped: boolean }): PreviewState {
  if (!a.previewing) return a.skipped ? 'skipped' : 'idle';
  // 'audio_only' is a genuinely-playing stream (audio decoding fine, just no video
  // frame) — NOT a load-in-progress. Treating it as 'loading' left the preview stuck
  // showing "Carregando a prévia…" forever for a channel whose video track fails to
  // decode (e.g. blocked/cert-invalid segments) while its audio keeps ticking.
  if (a.phase === 'playing' || a.phase === 'audio_only') return 'playing';
  if (a.phase === 'error') return 'failed';
  return 'loading';
}

/** True when the surface should show the "press OK to watch" prompt. */
export function showsWatchPrompt(s: PreviewState): boolean {
  return s === 'failed' || s === 'skipped';
}
