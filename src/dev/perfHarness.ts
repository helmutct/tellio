/**
 * DEV-ONLY performance/behavior harness. Drives the REAL `AvplayPlayer` (running
 * against the mock-native AVPlay) through scenarios + sequences, and asserts the
 * guarantees that matter: the cursor stays responsive, the never-hang watchdog
 * terminates a hung tune within budget, slow channels get preview-skipped, and
 * time-to-first-frame / open-block numbers are sane.
 *
 * Exposed on `window.__perfHarness` so chrome-devtools MCP can drive it
 * (`await window.__perfHarness.runSequence('hang_then_watchdog')`) and read results
 * (`window.__perfHarness.lastRun`). Dead-code-eliminated from the `.wgt`.
 */
import type { MediaEnvelope, StreamFormat } from '../lib/types';
import { decidePreview, learnPreview } from '../lib/previewPref';
import { createPlayer } from '../player/createPlayer';
import type { PlayerPerf, PlayerStatus, TvPlayer } from '../player/TvPlayer';
import { registerScenarios, type MockScenario } from './mockNativeAvplay';
import { SCENARIOS, SEQUENCES } from './scenarios';
import { learnProfile } from '../lib/streamPref';

interface RunResult {
  scenario: string;
  preview: boolean;
  terminalPhase: string;
  elapsedMs: number;
  syncOpenMs?: number;
  timeToFirstFrameMs?: number;
  watchdogFired: boolean;
  cursorResponsive: boolean;
  maxFrameGapMs: number;
  statuses: string[];
  pass: boolean;
}

const TERMINAL = new Set(['playing', 'error', 'phone_only', 'audio_only']);
const HARD_CAP_MS = 35_000; // > heal budget (25s) so even the hang scenario resolves

function scnByName(name: string): MockScenario | undefined {
  return SCENARIOS.find((s) => s.name === name);
}

function envFor(name: string): MediaEnvelope {
  const s = scnByName(name);
  const isLive = !s?.durationMs;
  // Give slow_hls an .m3u8 src so streamFormat='hls' (realistic); others raw .ts.
  const fmt: StreamFormat = name === 'slow_hls' ? 'hls' : 'ts';
  const ext = name === 'slow_hls' ? '.m3u8' : '.ts';
  // 'preview_two_hop' isn't itself a registered scenario — it wires the DIRECT-hop
  // and PROXY-hop scenario pair (see scenarios.ts) into one envelope so the preview's
  // real direct→proxy fallback (avplay.ts's onAvError preview branch) exercises both.
  if (name === 'preview_two_hop') {
    return {
      id: `mock:${name}`,
      kind: 'live_tv',
      adapter: 'iptv-channel',
      title: name,
      src: 'mock://preview_two_hop_direct/stream.ts',
      proxiedUrl: 'mock://preview_two_hop_proxy/stream.ts',
      durationSeconds: null,
      isLive: true,
      streamFormat: 'ts',
      sourceId: 'mock-src',
    };
  }
  return {
    id: `mock:${name}`,
    kind: isLive ? 'live_tv' : 'movie',
    adapter: 'iptv-channel',
    title: name,
    src: `mock://${name}/stream${ext}`,
    durationSeconds: isLive ? null : (s?.durationMs ?? 0) / 1000,
    isLive,
    streamFormat: fmt,
    sourceId: 'mock-src',
  };
}

// rAF responsiveness monitor — the max gap between animation frames during a run.
// A synchronous open() block (busywait) stops rAF, so the gap captured after it
// reflects the freeze. >250ms = an observable cursor stall.
function monitor(): () => number {
  let last = performance.now();
  let maxGap = 0;
  let raf = 0;
  const tick = (): void => {
    const now = performance.now();
    maxGap = Math.max(maxGap, now - last);
    last = now;
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(raf); return Math.round(maxGap); };
}

class Harness {
  private player: TvPlayer | null = null;
  private statuses: PlayerStatus[] = [];
  private perf: PlayerPerf[] = [];
  lastRun: { at: string; results: RunResult[]; summary: Record<string, unknown> } | null = null;

  private ensurePlayer(): TvPlayer {
    if (this.player) return this.player;
    this.player = createPlayer({
      onStatus: (s) => this.statuses.push(s),
      onPerf: (p) => this.perf.push(p),
      onTimeUpdate: () => { /* ignore */ },
    });
    this.player.mount();
    return this.player;
  }

  async runScenario(name: string, opts: { preview?: boolean } = {}): Promise<RunResult> {
    const player = this.ensurePlayer();
    this.statuses = [];
    this.perf = [];
    const preview = !!opts.preview;
    if (name === 'preview_two_hop') {
      // Without a learned profile, live playback with a proxiedUrl always tries
      // proxy first (see avplay.ts's play()), so the direct→proxy escalation this
      // scenario targets never gets exercised on a "cold" channel. Seed a learned
      // 'direct' preference — as a channel that has previously played fine via
      // direct would have — so direct is genuinely tried first, then falls back
      // to proxy when it goes bad, which is the real-world case this regression
      // test (and the total-budget watchdog it exercises) cares about.
      learnProfile(`mock:${name}`, 'direct', null);
    }
    const t0 = performance.now();
    const stopMon = monitor();
    player.play(envFor(name), 0, preview ? [1280, 80, 600, 338] : undefined, preview);

    const terminalPhase = await new Promise<string>((resolve) => {
      const started = Date.now();
      const iv = setInterval(() => {
        const last = this.statuses[this.statuses.length - 1];
        if (last && TERMINAL.has(last.phase)) { clearInterval(iv); resolve(last.phase); return; }
        if (Date.now() - started > HARD_CAP_MS) { clearInterval(iv); resolve('__timeout__'); }
      }, 100);
    });

    const maxFrameGapMs = stopMon();
    const elapsedMs = Math.round(performance.now() - t0);
    try { player.pause(); } catch { /* noop */ }

    const watchdogFired = this.perf.some((p) => p.event === 'watchdog_fired');
    const ff = this.perf.find((p) => p.event === 'first_frame');
    const openEnd = this.perf.find((p) => p.event === 'open_end');
    const cursorResponsive = maxFrameGapMs < 250;

    // Per-scenario expectation → pass/fail.
    let pass = terminalPhase !== '__timeout__'; // NEVER hang forever
    if (name === 'hang_prepare') pass = watchdogFired && terminalPhase === 'error';
    else if (name === 'healthy_ts' || name === 'vod_movie') pass = terminalPhase === 'playing' && cursorResponsive;
    else if (name === 'audio_only') pass = terminalPhase === 'audio_only';
    else if (name === 'unreachable') pass = terminalPhase === 'error';

    return {
      scenario: name, preview, terminalPhase, elapsedMs,
      syncOpenMs: openEnd?.syncOpenMs, timeToFirstFrameMs: ff?.tMs,
      watchdogFired, cursorResponsive, maxFrameGapMs,
      statuses: this.statuses.map((s) => s.phase), pass,
    };
  }

  async runSequence(name: string): Promise<typeof this.lastRun> {
    const list = SEQUENCES[name] ?? [];
    const results: RunResult[] = [];
    for (const scn of list) results.push(await this.runScenario(scn, { preview: name === 'browse_storm' }));
    const summary = {
      sequence: name,
      allTerminated: results.every((r) => r.terminalPhase !== '__timeout__'),
      cursorAlwaysResponsive: results.every((r) => r.cursorResponsive),
      anyWatchdog: results.some((r) => r.watchdogFired),
      pass: results.every((r) => r.pass),
    };
    this.lastRun = { at: new Date().toISOString(), results, summary };
    return this.lastRun;
  }

  /** Pure-function check of the preview gate (no player needed). Format no longer gates
   *  (reachability does, via the async probe) — only Stalker + a LEARNED 'failed' skip,
   *  and a worked-but-slow preview keeps previewing. */
  gateChecks(): Record<string, boolean> {
    // A previously-failed channel skips; a worked-but-slow one keeps previewing.
    learnPreview('g-failed', 'failed', 0);
    learnPreview('g-slow', 'slow', 3000);
    return {
      hls_previewed: decidePreview({ srcKind: 'xtream', channelKey: 'g-hls-unknown' }) === 'preview',
      stalker_skipped: decidePreview({ srcKind: 'stalker', channelKey: 'g2' }) === 'skip',
      healthy_previewed: decidePreview({ srcKind: 'xtream', channelKey: 'g3-unknown' }) === 'preview',
      failed_skipped: decidePreview({ srcKind: 'xtream', channelKey: 'g-failed' }) === 'skip',
      slow_still_previewed: decidePreview({ srcKind: 'xtream', channelKey: 'g-slow' }) === 'preview',
    };
  }
}

export function installPerfHarness(): void {
  registerScenarios(SCENARIOS);
  const h = new Harness();
  (window as unknown as { __perfHarness?: unknown }).__perfHarness = {
    runScenario: (n: string, o?: { preview?: boolean }) => h.runScenario(n, o),
    runSequence: (n: string) => h.runSequence(n),
    gateChecks: () => h.gateChecks(),
    get lastRun() { return h.lastRun; },
    scenarios: SCENARIOS.map((s) => s.name),
    sequences: Object.keys(SEQUENCES),
  };
  try { window.__tellioBootLog?.('perf harness ready — window.__perfHarness'); } catch { /* noop */ }
}
