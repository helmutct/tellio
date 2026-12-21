/**
 * DEV-ONLY mock of the native `window.webapis.avplay` surface, so the REAL
 * `AvplayPlayer` (with its never-hang watchdog, heal ladder, codec-caps learning,
 * and preview-latency learning) runs unchanged in a desktop browser against
 * SIMULATED Tizen behavior. We mock the NATIVE layer — not the player — precisely
 * so the production engine logic is what's under test, with zero drift.
 *
 * Dead-code-eliminated from the `.wgt`: only imported behind `import.meta.env.DEV`
 * gates (main.tsx / PerfHarness), so `vite build` (DEV === false) drops it entirely.
 *
 * Scenarios are resolved from the opened URL: a channel/envelope whose `src` is
 * `mock://<scenarioName>` selects that scenario; anything else falls back to a
 * healthy raw-.ts tune. The harness registers scenarios via `registerScenarios`.
 */

export type MockOutcome = 'play' | 'codec' | 'unreachable' | 'audio_only' | 'live_ended';

export interface MockScenario {
  name: string;
  /** Synchronous open() cost (ms). Reproduces the JS-thread block ONLY when block:'busywait'. */
  openLatencyMs: number;
  /** 'busywait' actually spins the main thread in open() (capped) so a real freeze is observable. */
  block?: 'none' | 'busywait';
  /** Delay before prepareAsync's success callback; 'never' = the callback never fires (watchdog target). */
  prepareMs: number | 'never';
  /** Delay after play() before the first oncurrentplaytime tick (slow-first-frame). */
  firstFrameMs?: number;
  outcome: MockOutcome;
  /** Marks the (single) video track as HEVC in getTotalTrackInfo. */
  hevc?: boolean;
  /** >0 = VOD (getDuration); 0/undefined = live. */
  durationMs?: number;
}

const DEFAULT_SCENARIO: MockScenario = {
  name: 'healthy_ts', openLatencyMs: 40, prepareMs: 350, firstFrameMs: 250, outcome: 'play',
};

const _registry: Record<string, MockScenario> = {};
/** Harness registers its scenario set here so `mock://<name>` resolves. */
export function registerScenarios(list: MockScenario[]): void {
  for (const s of list) _registry[s.name] = s;
}

function scenarioFor(url: string): MockScenario {
  const m = /mock:\/\/([a-z0-9_]+)/i.exec(url || '');
  return (m && _registry[m[1]]) || DEFAULT_SCENARIO;
}

type Listener = Record<string, (...a: unknown[]) => void>;
type AvState = 'NONE' | 'IDLE' | 'READY' | 'PLAYING' | 'PAUSED';

/** The fake native engine — a single stateful object (webapis.avplay is a global). */
class MockNative {
  private state: AvState = 'NONE';
  private listener: Listener = {};
  private scn: MockScenario = DEFAULT_SCENARIO;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private posMs = 0;

  private clearTimers(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    if (this.tickTimer) { clearInterval(this.tickTimer); this.tickTimer = null; }
  }
  private later(fn: () => void, ms: number): void {
    this.timers.push(setTimeout(fn, ms));
  }

  open(url: string): void {
    this.clearTimers();
    this.scn = scenarioFor(url);
    this.posMs = 0;
    // Reproduce a SYNCHRONOUS blocking open (the cursor-freeze) when asked — capped
    // so the browser always recovers. Default scenarios stay non-blocking (we assert
    // the GATE decision instead of harshly freezing the page).
    if (this.scn.block === 'busywait') {
      const end = Date.now() + Math.min(this.scn.openLatencyMs, 1200);
      while (Date.now() < end) { /* spin — models avplay.open() blocking the JS thread */ }
    }
    this.state = 'IDLE';
  }
  prepareAsync(onSuccess: () => void, onError: (e: unknown) => void): void {
    if (this.scn.prepareMs === 'never') return; // hang — the engine watchdog must fire
    const ms = this.scn.prepareMs;
    this.later(() => {
      if (this.scn.outcome === 'unreachable') {
        this.state = 'NONE';
        onError('PLAYER_ERROR_CONNECTION_FAILED');
      } else {
        this.state = 'READY';
        onSuccess();
      }
    }, ms);
  }
  play(): void {
    if (this.state !== 'READY' && this.state !== 'PAUSED') { /* tolerate */ }
    this.state = 'PLAYING';
    const ff = this.scn.firstFrameMs ?? 200;
    this.later(() => this.listener.onbufferingstart?.(), 0);
    this.later(() => {
      if (this.scn.outcome === 'codec') {
        // Decoded "nothing" → the panel can't decode this codec (the silent black screen).
        this.listener.onerror?.('PLAYER_ERROR_INVALID_OPERATION: decoder/codec');
        return;
      }
      this.listener.onbufferingcomplete?.();
      // audio_only: never advance video; the engine's codec check (getTotalTrackInfo →
      // no VIDEO track) flips it to audio_only on its own — so we just don't tick video.
      if (this.scn.outcome === 'audio_only') return;
      // Drive playtime so the engine sees first-frame + ongoing progress.
      this.posMs = 1;
      this.listener.oncurrentplaytime?.(this.posMs);
      this.tickTimer = setInterval(() => { this.posMs += 1000; this.listener.oncurrentplaytime?.(this.posMs); }, 1000);
      if (this.scn.outcome === 'live_ended') {
        this.later(() => { if (this.tickTimer) { clearInterval(this.tickTimer); this.tickTimer = null; } this.listener.onstreamcompleted?.(); }, 4000);
      }
    }, ff);
  }
  pause(): void { if (this.state === 'PLAYING') this.state = 'PAUSED'; if (this.tickTimer) { clearInterval(this.tickTimer); this.tickTimer = null; } }
  stop(): void { this.clearTimers(); this.state = 'IDLE'; }
  close(): void { this.clearTimers(); this.state = 'NONE'; this.listener = {}; }
  seekTo(ms: number): void { this.posMs = Math.max(0, ms); this.later(() => this.listener.onbufferingcomplete?.(), 120); }
  getDuration(): number { return this.scn.durationMs ?? 0; }
  getCurrentTime(): number { return this.posMs; }
  getState(): AvState { return this.state; }
  setDisplayRect(): void { /* no-op */ }
  setStreamingProperty(): void { /* no-op */ }
  setBufferingParam(): void { /* no-op */ }
  setSelectStreamProperty(): void { /* no-op */ }
  setSilentSubtitle(): void { /* no-op */ }
  setListener(l: Listener): void { this.listener = l || {}; }
  getTotalTrackInfo(): Array<{ type: string; index: number; extra_info: string }> {
    const audio = { type: 'AUDIO', index: 0, extra_info: JSON.stringify({ language: 'eng', fourCC: 'mp4a' }) };
    if (this.scn.outcome === 'audio_only') return [audio];
    const video = {
      type: 'VIDEO', index: 0,
      extra_info: JSON.stringify({ Height: 1080, Width: 1920, fourCC: this.scn.hevc ? 'hev1' : 'avc1', codec: this.scn.hevc ? 'hevc' : 'h264' }),
    };
    return [video, audio];
  }
}

let _installed = false;

/** Install the mock native AVPlay (+ a stub productinfo) onto window so the real
 *  AvplayPlayer runs against it. Idempotent. DEV-only callers. */
export function installMockAvplay(): void {
  if (_installed) return;
  _installed = true;
  const native = new MockNative();
  const w = window as unknown as { webapis?: Record<string, unknown> };
  w.webapis = {
    ...(w.webapis || {}),
    avplay: native,
    productinfo: { isUdPanelSupported: () => false, getVersion: () => 'mock' },
  };
}
