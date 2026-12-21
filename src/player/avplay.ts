/**
 * AvplayPlayer — wraps Samsung Tizen's native `webapis.avplay` media engine with
 * the reliability a BYO-IPTV player needs so it "always plays, or says why."
 *
 * AVPlay handles HLS / DASH / Smooth / raw MPEG-TS (and DRM) natively — far more
 * robust than an HTML5 <video> for IPTV, which is why the TV app exists. It
 * renders into a transparent screen region behind the UI; React draws overlays.
 *
 * What this layer adds over a bare open()/prepare():
 *  - Format-aware open: tells AVPlay the streaming type (HLS/DASH) instead of
 *    letting it guess (wrong guesses cause audio-only / failed prepare).
 *  - Error classification: maps AVPlay error codes to {connection|unreachable|
 *    unsupported_format|generic}; transient errors retry with backoff, fatal
 *    ones fail fast — never a raw "PLAYER_ERROR_*" shown to the user.
 *  - Fallback chain: raw home-IP URL → server proxied_url.
 *  - Codec / audio-only detection: inspects getTotalTrackInfo() after prepare to
 *    flag "audio only" streams and warn on H.265/HEVC video that many TVs can't
 *    decode (the classic "audio plays, screen black").
 *  - Stall watchdog: if playback time stops advancing, reconnect with backoff.
 * All states are emitted via onStatus so the React layer renders plain-English,
 * localized overlays.
 */

import type { MediaEnvelope } from '../lib/types';
import { CACHE_KEYS } from '../lib/cacheRegistry';
import { learnPreview } from '../lib/previewPref';
import {
  demotedFeeds, getProfile, learnFeedFailure, learnProfile, type FeedKind,
} from '../lib/streamPref';
import { armCrashCookie, clearCrashCookie, clearCrasher, isAvplayCrasher } from '../lib/avplayCrash';
import { shouldRunHealSource, markHealAttempted } from '../lib/healThrottle';
import type {
  TrackOption, PlayerErrorCode, PlayerPhase, HealStage, PlayerStatus, PlayQuality, PlayerPerf, PlayerCallbacks, TvPlayer, AspectMode,
} from './TvPlayer';
import { pickPolicy, type PlaybackPolicy } from './playbackPolicy';

// Picture-aspect → Tizen AVPlay display method. 'fit' letterboxes (never stretches).
const _DISPLAY_METHOD: Record<AspectMode, string> = {
  fit: 'PLAYER_DISPLAY_MODE_LETTER_BOX',
  fill: 'PLAYER_DISPLAY_MODE_FULL_SCREEN',
  zoom: 'PLAYER_DISPLAY_MODE_CROPPED_FULL',
};

// RAW pass-through. AVPlay's setDisplayRect uses the panel's LOGICAL 1920×1080 coordinate
// space — the SAME fixed CSS canvas the whole app lays out in — on every Samsung panel. The
// earlier canvas→physical `_RS` scaling was a REGRESSION: a bogus Tizen `resolutionWidth`
// (often 1, sometimes 1920 even on 768p) collapsed the rect to ~[0,0,0,0], which AVPlay
// reset to full-screen, and pushed the windowed preview off the right edge. Origin-anchored
// rects (`[0,0,w,h]`) are pixel-correct on every panel WITHOUT scaling — proven on-device.
function _scaleRect(x: number, y: number, w: number, h: number): [number, number, number, number] {
  return [x, y, w, h];
}
// Re-export the neutral player contract so existing `from './avplay'` imports keep working
// while the codebase migrates to importing from './TvPlayer' directly.
export type { TrackOption, PlayerErrorCode, PlayerPhase, HealStage, PlayerStatus, PlayQuality, PlayerCallbacks, TvPlayer };

type AvplayState = 'NONE' | 'IDLE' | 'READY' | 'PLAYING' | 'PAUSED';
interface Avplay {
  open(url: string): void;
  close(): void;
  prepareAsync(onSuccess: () => void, onError: (e: unknown) => void): void;
  play(): void;
  pause(): void;
  stop(): void;
  seekTo(ms: number): void;
  getDuration(): number;
  getState(): AvplayState;
  setDisplayRect(x: number, y: number, w: number, h: number): void;
  /** Aspect handling inside the display rect. LETTER_BOX preserves the source's
   *  aspect (bars) — so a non-16:9 stream never STRETCHES to fill the rect. */
  setDisplayMethod?(mode: string): void;
  setStreamingProperty(type: string, value: string): void;
  setBufferingParam?(option: string, type: string, size: number): void;
  /** Native buffering timeout (seconds): forces onbufferingcomplete after this long
   *  irrespective of progress — a hard native bound on a starved/stuck buffer. */
  setTimeoutForBuffering?(seconds: number): void;
  getCurrentTime(): number;
  getTotalTrackInfo(): Array<{ type: string; index: number; extra_info: string }>;
  setSelectStreamProperty(type: string, index: number): void;
  setSilentSubtitle?(on: boolean): void;
  setListener(l: Record<string, (...a: unknown[]) => void>): void;
}
declare global {
  interface Window { webapis?: { avplay?: Avplay } }
}

/** One selectable audio or subtitle track. */
// Common ISO-639 language codes → readable names for track labels. Streams tag
// audio/subtitle tracks with a code (eng/spa/…); show the language, not "und".
const LANG_NAMES: Record<string, string> = {
  eng: 'English', en: 'English', spa: 'Español', es: 'Español', por: 'Português',
  pt: 'Português', fra: 'Français', fre: 'Français', fr: 'Français', deu: 'Deutsch',
  ger: 'Deutsch', de: 'Deutsch', ita: 'Italiano', it: 'Italiano', rus: 'Русский',
  ru: 'Русский', ara: 'العربية', ar: 'العربية', hin: 'हिन्दी', hi: 'हिन्दी',
  jpn: '日本語', ja: '日本語', kor: '한국어', ko: '한국어', zho: '中文', chi: '中文',
  zh: '中文', tur: 'Türkçe', tr: 'Türkçe', nld: 'Nederlands', dut: 'Nederlands',
  pol: 'Polski', pl: 'Polski', swe: 'Svenska', ron: 'Română', rum: 'Română',
};

function langLabel(code: string): string {
  if (!code) return '';
  const c = code.toLowerCase();
  if (LANG_NAMES[c]) return LANG_NAMES[c];
  // "eng" / "en-US" → try the base; else show the code as given (uppercased).
  const base = c.split(/[-_]/)[0];
  return LANG_NAMES[base] || code.toUpperCase();
}

/** Internal classification of a single AVPlay error (drives the next heal rung).
 *  The user-facing PlayerErrorCode + every shared player type live in ./TvPlayer. */
export type ErrKind = 'codec' | 'forbidden' | 'unreachable' | 'connection' | 'generic';

// Retry policy (hls.js/ExoPlayer pattern): few same-resource retries, then
// ESCALATE — never hammer one URL. A hard wall-clock budget guarantees the
// player ALWAYS terminates (no infinite spin).
const CHAIN_RETRIES = 2;          // whole-chain retries after stepping every candidate
const BACKOFF_MS = [600, 1500, 3000, 4500];
const HEAL_BUDGET_MS = 25_000;    // total heal time before an honest terminal error
const WATCHDOG_TICK_MS = 2000;
const CODEC_CHECK_MS = 3500;      // inspect track info this long after prepare
const PREVIEW_SLOW_MS = 1500;     // preview first-frame slower than this = not preview-worthy
// NEVER-HANG watchdog budget, native buffering tuning, and the reachability pre-gate
// budget are all mode-dependent (preview/live/VOD) — see playbackPolicy.ts, the single
// place those three modes' values live. This file only ever reads `this.policy.*`.

function avplay(): Avplay {
  const a = window.webapis?.avplay;
  if (!a) throw new Error('AVPlay not available (run on a Tizen TV)');
  return a;
}

/** AVPlay STREAMING_TYPE for a candidate URL — or null for a progressive file
 *  (raw .ts / .mp4 / .mkv, which AVPlay plays WITHOUT a streaming type). Detection
 *  order: the URL extension, then the proxy's `f=` hint (the relay URL is opaque /
 *  extension-less), then the envelope's format. Per-candidate because the fallback
 *  chain mixes native HLS, raw TS, and the proxied relay. */
function streamingTypeFor(url: string, fmt?: string): 'HLS' | 'DASH' | null {
  const path = url.split('?')[0].toLowerCase();
  if (path.endsWith('.m3u8') || path.endsWith('.m3u')) return 'HLS';
  if (path.endsWith('.mpd')) return 'DASH';
  if (path.endsWith('.ts') || path.endsWith('.mp4') || path.endsWith('.mkv') || path.endsWith('.mov')) return null;
  const hint = url.match(/[?&]f=(hls|dash)\b/i);
  if (hint) return hint[1].toUpperCase() as 'HLS' | 'DASH';
  if (fmt === 'hls') return 'HLS';
  if (fmt === 'dash') return 'DASH';
  return null;
}

/** Guard a display rect against NaN/Infinity/zero (a DOM measurement before layout
 *  can yield NaN, which AVPlay rejects with INVALID_PARAMETER) → full-screen fallback. */
function _finiteRect(r: [number, number, number, number]): [number, number, number, number] {
  return r.every((n) => Number.isFinite(n)) && r[2] > 0 && r[3] > 0 ? r : [0, 0, 1920, 1080];
}

function classifyError(raw: string): ErrKind {
  const m = raw.toUpperCase();
  // Checked BEFORE the codec bucket: a confirmed dead-origin response (see probeReachable's
  // 'dead' tier — a readable 4xx/5xx straight from the provider) must never fall through to
  // 'codec' just because the word DECODE/FORMAT never appears — it's not a decode problem at
  // all, it's a "this stream doesn't exist right now" problem, everywhere, phone included.
  if (m.includes('DEAD:')) {
    return 'unreachable';
  }
  if (m.includes('NOT_SUPPORTED') || m.includes('UNSUPPORTED') || m.includes('NOT_SUPPORT')
    || m.includes('DECODE') || m.includes('CODEC')) {
    return 'codec';
  }
  if (m.includes('403') || m.includes('FORBIDDEN') || m.includes('UNAUTHOR')) {
    return 'forbidden';
  }
  if (m.includes('INVALID_ACCESS') || m.includes('INVALIDACCESS') || m.includes('404') || m.includes('NOT_FOUND')) {
    return 'unreachable';
  }
  if (m.includes('CONNECTION') || m.includes('NETWORK') || m.includes('TIMEOUT') || m.includes('CONNECT')) {
    return 'connection';
  }
  return 'generic';
}

// --- Learned per-device codec capability (free; gets smarter over time) ------
// Samsung exposes no per-codec query, so we LEARN: a confirmed HEVC decode marks
// the panel HEVC-capable; an HEVC stream that black-screens/stalls marks it not.
// Persisted per device so future HEVC channels fail over FAST instead of hanging.
// Self-healing so a one-off black-screen (often a flaky NETWORK moment misread as
// codec) can't permanently downgrade HEVC on this device:
//  - require 2 consecutive failures before committing hevc:false (one bad tune ≠ a
//    codec verdict),
//  - a committed hevc:false self-expires after CAPS_FALSE_TTL_MS so it re-tests,
//  - a confirmed decode (hevc:true) is permanent (panels don't lose codec support).
interface CodecCaps { hevc?: boolean; at?: number; fails?: number }
const CAPS_KEY = CACHE_KEYS.codecCaps; // -v2 (shape changed; -v1 reaped by the boot sweep)
const CAPS_FALSE_TTL_MS = 14 * 24 * 3600_000; // re-test a "no HEVC" verdict after 14 days
let _caps: CodecCaps = (() => {
  try {
    const c = JSON.parse(localStorage.getItem(CAPS_KEY) || '{}') as CodecCaps;
    // Decay a stale hevc:false to "unknown" so the next HEVC stream is re-attempted.
    if (c.hevc === false && (!c.at || Date.now() - c.at > CAPS_FALSE_TTL_MS)) {
      return { fails: 0 };
    }
    return c;
  } catch { return {}; }
})();
/** True decode confirmed → permanent. A failure increments a counter and only
 *  commits the negative verdict after the SECOND consecutive failure. */
function learnHevc(ok: boolean): void {
  if (ok) {
    if (_caps.hevc === true) return;
    _caps = { hevc: true, at: Date.now(), fails: 0 };
  } else {
    const fails = (_caps.fails ?? 0) + 1;
    _caps = fails >= 2
      ? { hevc: false, at: Date.now(), fails }
      : { ..._caps, fails }; // first failure: record it but DON'T pre-empt HEVC yet
  }
  try { localStorage.setItem(CAPS_KEY, JSON.stringify(_caps)); } catch { /* quota */ }
}

let _panel4k: boolean | null = null;
/** True on a UHD panel (ABR may climb to 4K); false → cap renditions at 1080p so
 *  ABR never selects an undecodable UHD/HEVC stream. */
function is4kPanel(): boolean {
  if (_panel4k !== null) return _panel4k;
  try {
    const pi = (window as unknown as { webapis?: { productinfo?: { isUdPanelSupported?: () => boolean } } }).webapis?.productinfo;
    _panel4k = !!pi?.isUdPanelSupported?.();
  } catch { _panel4k = false; }
  return _panel4k;
}

// A sane desktop-ish UA — many IPTV origins 403 the default Tizen webview UA.
const STREAM_UA = 'Mozilla/5.0 (SMART-TV; Linux; Tizen) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/76.0.3809.146 TV Safari/537.36';

/** Wrap an AVPlay NATIVE callback so a JS throw can NEVER escape into the Tizen
 *  platform. An exception propagating out of an AVPlay listener kills the whole app
 *  (the reported "recovery closes the app") — swallow + log, and recovery/playback
 *  continues. Every callback we hand to `setListener`/`prepareAsync` goes through this. */
function guard<A extends unknown[]>(fn: (...a: A) => void): (...a: A) => void {
  return (...a: A) => {
    try { fn(...a); } catch (e) { try { console.warn('avplay callback error (swallowed):', e); } catch { /* noop */ } }
  };
}

/** ASYNC reachability pre-gate for a RISKY raw origin. AVPlay's `open()` is SYNCHRONOUS
 *  and blocks the JS thread while it connects; a dead/half-open IPTV origin (the many
 *  black-holing 24h loops, esp. in the adult category) makes that open() hang the whole
 *  event loop — remote dead, "had to power-cycle" — and the prepare watchdog (a setTimeout)
 *  can NEVER fire because the loop itself is frozen. So we confirm the origin ANSWERS within
 *  a tight budget BEFORE the blocking open, and skip straight to the next feed if it doesn't.
 *  `no-cors` + a 1-byte Range: we only need proof the socket replied, not the body (an opaque
 *  cross-origin response still resolves; a network fail / timeout / abort rejects → false).
 *  The proxy (our always-up Lambda) is exempt at the call site — it can't black-hole this way.
 *
 *  IMPORTANT (on-device evidence): a `cors`-mode fetch was tried here as a first tier (to read
 *  the REAL http status and catch a dead/5xx origin before ever reaching AVPlay), but on this
 *  Tizen build it froze the WHOLE renderer on a hostile plain-http origin — the exact wedge
 *  this pre-gate exists to prevent, just moved one layer up into `fetch()`'s own CORS/preflight
 *  machinery. `no-cors` is the only mode proven safe on this webkit; keep it that way. */
function probeReachable(url: string, timeoutMs: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (ok: boolean) => { if (done) return; done = true; resolve(ok); };
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => { try { ctrl.abort(); } catch { /* noop */ } finish(false); }, timeoutMs);
      fetch(url, { method: 'GET', headers: { Range: 'bytes=0-0' }, mode: 'no-cors', signal: ctrl.signal })
        .then(() => { clearTimeout(timer); finish(true); })
        .catch(() => { clearTimeout(timer); finish(false); });
    } catch { finish(false); } // fetch itself unavailable/threw → don't block; let open() try
  });
}

export class AvplayPlayer implements TvPlayer {
  private cb: PlayerCallbacks;
  private current: MediaEnvelope | null = null;
  private sources: string[] = [];   // fallback chain: [raw, proxied, ...alts, cross-source]
  private sourceIdx = 0;
  private attempt = 0;              // whole-chain reconnect attempts
  private healStartAt = 0;          // wall-clock heal budget anchor (reset on real progress)
  private healed = false;           // source-refresh (rung 5) already used this play
  // Give-up tracking (see playbackPolicy.ts neverPlayedGiveUpMs) — mirrors
  // BrowserVideoPlayer exactly, so Tizen and web give up on a truly-dead channel the
  // same way. `tuneStartAt` anchors to when THIS watch attempt began and, unlike
  // `healStartAt`, is NOT reset by every heal cycle. `healContinuation` distinguishes
  // an internal `this.play(fresh)` (from a successful healSource() refresh) from a
  // genuine new user-initiated play() — only the latter resets the give-up clock.
  private tuneStartAt = 0;
  private everPlayedThisTune = false;
  private healContinuation = false;
  private preview = false;          // lightweight focus-preview mode (one direct open + one proxy hop, no heal)
  private policy: PlaybackPolicy = pickPolicy(false, false); // mode rules — see playbackPolicy.ts; set for real in play()
  private previewProxyTried = false; // preview already fell back to the proxy relay (cap = 1 hop)
  private opened = false;           // an AVPlay source is currently open (skip stop/close on the FIRST tune)
  private curIsHevc = false;        // current candidate's video track is HEVC
  private codecRetriedIdx = -1;     // sourceIdx already given its one immediate re-open after a 'codec' error (see onAvError)
  private learnedFmt = false;       // already recorded this play's working format pref
  private sawVideo = false;         // codec check saw a video track (video decodes OK)
  private knownAudioTracks: number[] = []; // audio track indices seen at codec check
  private audioTried = new Set<number>();  // audio tracks already attempted (failover)
  private audioPref: number | null = null; // audio track to select on the next prepare
  private lastTime = 0;
  private lastProgressAt = 0;
  private resumeAt = 0;             // VOD resume position; 0 = none
  private resumeSeekDone = false;   // the resume seek has been issued
  private qualityReported = false;  // emitted this play's quality verdict (once)
  private usedProxyThisPlay = false; // current candidate is the proxy relay
  private playGen = 0;              // bumped each play()/stop() — guards a deferred teardown against re-entry
  private userPaused = false;       // the USER paused (vs an internal buffer stall) — the only legit no-progress state
  private revealTimer: ReturnType<typeof setTimeout> | null = null; // safety reveal
  private resumeTimer: ReturnType<typeof setTimeout> | null = null; // resume seek
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private codecTimer: ReturnType<typeof setTimeout> | null = null;
  // NEVER-HANG: a free-running wall-clock timer armed after prepareAsync(). The
  // 25s heal budget is event-driven (only checked inside onAvError), and the stall
  // watchdog only arms in onPrepared — so a prepareAsync whose callback NEVER fires
  // (half-open socket, swallowed HLS 302, dead proxy) would hang forever. This timer
  // injects a synthetic error into the existing heal ladder so that can't happen.
  private prepareWatchdog: ReturnType<typeof setTimeout> | null = null;
  // PREVIEW TOTAL-BUDGET WATCHDOG: bounds the WHOLE preview attempt (direct hop +
  // proxy hop combined), independent of prepareWatchdog (which only bounds ONE
  // hop). Per-hop budgets summing higher than a glance should ever take is exactly
  // the gap real field data showed (learned preview failures up to 31s — 8-25x the
  // designed per-hop budget); this is the hard backstop. See policy.totalBudgetMs.
  private previewBudgetWatchdog: ReturnType<typeof setTimeout> | null = null;
  private openStartAt = 0;          // wall-clock when openCurrent() issued a.open() (perf + watchdog)
  private firstFrameSeen = false;   // gates the once-per-play first-frame perf emit + preview learn
  private ttffMs?: number;          // TTFF desta sintonia (telemetria: o servidor e o
                                    // unico canal de observacao numa TV de varejo)
  private aliveSeen = false;        // any avplay callback fired this open → clear the crash cookie once
  private destroyed = false;
  // The video plane's on-screen rectangle (1920×1080 canvas coords). Full-screen
  // by default; a live-channel PREVIEW windows it into the hero rect while browsing.
  private rect: [number, number, number, number] = [0, 0, 1920, 1080];
  // User-chosen picture aspect. 'fit' = letterbox (default — never stretches);
  // re-applied on every open + live when toggled.
  private aspect: AspectMode = 'fit';

  constructor(callbacks: PlayerCallbacks = {}) {
    this.cb = callbacks;
  }

  mount(width = 1920, height = 1080): void {
    const [dx, dy, dw, dh] = _scaleRect(0, 0, width, height);
    try { avplay().setDisplayRect(dx, dy, dw, dh); } catch { /* set on prepare */ }
  }

  /** Reposition/resize the video plane live (the windowed preview ↔ full-screen).
   *  `this.rect` stays in 1920-canvas coords; the native call is screen-scaled. */
  setDisplayRect(x: number, y: number, w: number, h: number): void {
    this.rect = _finiteRect([Math.round(x), Math.round(y), Math.round(w), Math.round(h)]);
    const [dx, dy, dw, dh] = _scaleRect(this.rect[0], this.rect[1], this.rect[2], this.rect[3]);
    try { avplay().setDisplayRect(dx, dy, dw, dh); } catch { /* set on next prepare */ }
  }

  play(envelope: MediaEnvelope, startAt = 0, rect?: [number, number, number, number], preview = false): void {
    this.rect = _finiteRect(rect ?? [0, 0, 1920, 1080]);
    this.stopTimers();
    this.playGen++; // supersede any deferred stop()-teardown so it can't tear down this new play
    this.current = envelope;
    this.preview = preview;
    // Single source of truth for every preview/live/VOD behavior difference from
    // here on — see playbackPolicy.ts. Preview only ever applies to a live channel.
    this.policy = pickPolicy(preview, !!envelope.isLive);
    this.aliveSeen = false; // re-arm the crash-cookie clear for this play
    // AVPLAY-CRASHER GUARD: a channel that previously WEDGED the native player (froze the
    // whole renderer → OS killed the app; see avplayCrash) must NOT be re-opened in avplay —
    // no JS timeout can catch a native wedge, so the only safe move is to route it straight to
    // the phone (which decodes far more). A glance simply doesn't preview it. TTL-re-tested so
    // a one-off blip can't trap a channel forever.
    if (isAvplayCrasher(envelope.id)) {
      if (this.policy.onCrasherDetected === 'disable') { this.preview = false; return; }
      // Full-screen: the user explicitly chose this channel, so DON'T dead-end. Offer the
      // phone AND a "Try on TV anyway" escape (retryOnTv) — a wedge is often a transient IPTV
      // blip, not a permanent defect, so a stable channel must never get trapped here.
      this.emit({ phase: 'phone_only', retryOnTv: true, detail: 'channel previously froze the TV player' });
      return;
    }
    this.attempt = 0;
    this.sourceIdx = 0;
    this.codecRetriedIdx = -1;
    this.healStartAt = Date.now();
    if (!this.healContinuation) {
      this.tuneStartAt = Date.now();
      this.everPlayedThisTune = false;
    }
    this.healContinuation = false;
    this.healed = false;
    this.curIsHevc = false;
    this.sawVideo = false;
    this.knownAudioTracks = [];
    this.audioTried.clear();
    this.audioPref = null;
    this.resumeAt = startAt > 0 ? startAt : 0;
    this.resumeSeekDone = false;
    this.qualityReported = false;
    this.usedProxyThisPlay = false;
    this.previewProxyTried = false;
    this.userPaused = false;
    // Fallback chain: the given src first, then the channel's alternate DIRECT feeds
    // (other qualities/servers, the raw-.ts sibling) — and the server proxy LAST.
    // The proxy is the slowest, least-native path (a Lambda relay hop + throttle), so
    // it's the last resort; the direct alternates play natively over the home network.
    this.sources = [envelope.src];
    for (const alt of envelope.altUrls ?? []) {
      if (alt && !this.sources.includes(alt)) this.sources.push(alt);
    }
    if (envelope.proxiedUrl && !this.sources.includes(envelope.proxiedUrl)) {
      this.sources.push(envelope.proxiedUrl);
    }
    // LIVE → HLS/PROXY FIRST. A raw progressive `.ts` is unreliable on Tizen AVPlay for a
    // LIVE stream: it opens and shows a keyframe, then can't hold the live edge and surfaces
    // the false "no compatible format" (the "procurando um formato…" heal loop). Native HLS
    // (segmented) holds live correctly. So for LIVE, try the HLS + proxy feeds BEFORE any raw
    // progressive direct feed (the documented "TV live primary = native HLS" rule). Every feed
    // stays in the chain as a fallback; only the ORDER changes. A learned profile below can
    // still override this with real per-channel proof. Stable partition (Chromium 69).
    if (this.current?.isLive && this.sources.length > 1) {
      const hlsOrProxy = this.sources.filter((u) => this.feedKindOf(u) !== 'direct');
      const rawDirect = this.sources.filter((u) => this.feedKindOf(u) === 'direct');
      if (hlsOrProxy.length && rawDirect.length) this.sources = [...hlsOrProxy, ...rawDirect];
    }
    // NOTE: feed ORDER is now decided server-side per SOURCE (the serializer reads the
    // probe's playbackProfile and makes the redirect-normalizing proxy the primary ONLY
    // for sources whose direct feeds are AVPlay-unreliable — clean-HLS sources still play
    // direct). So we no longer blanket-reorder HLS→proxy here (that over-routed clean HLS
    // through the relay). We just honor the order we were given + the device-learned
    // per-channel proof below.
    // LEARNED PROFILE: if we have proof of HOW this channel last played (direct / HLS /
    // proxy), hoist that proven feed to the FRONT so the first open lands on what
    // actually works — no doomed direct-then-fallback detour. Every feed stays in the
    // chain (a TTL re-discovers drift); we only REORDER. (Overrides the HLS default
    // above when we have real evidence.) The windowed preview calls this same play().
    this.learnedFmt = false;
    // REBAIXAR o que falhou recentemente, ANTES de promover o vencedor — assim
    // um perfil provado sempre ganha do rebaixamento, mesmo que o mesmo feed
    // apareça nos dois (uma vitória limpa as marcas, mas a ordem importa se a
    // escrita do perfil tiver sido engolida pela cota).
    //
    // ⚠️ REORDENA, NÃO FILTRA: a cadeia mantém TODOS os feeds. Uma marca errada
    // (origem em manutenção, blip de rede) custa alguns segundos na pior
    // hipótese, nunca um canal inatingível — e expira em 2h.
    if (envelope.id) {
      const rebaixados = new Set(demotedFeeds(envelope.id));
      if (rebaixados.size) {
        const ok = this.sources.filter((u) => !rebaixados.has(this.feedKindOf(u)));
        const ruins = this.sources.filter((u) => rebaixados.has(this.feedKindOf(u)));
        if (ok.length) this.sources = [...ok, ...ruins];
      }
    }
    const prof = envelope.id ? getProfile(envelope.id) : null;
    if (prof) {
      const i = this.sources.findIndex((u) => this.feedKindOf(u) === prof.feed);
      if (i > 0) { const [proven] = this.sources.splice(i, 1); this.sources.unshift(proven); }
    }
    this.emit({ phase: 'connecting' });
    this.armPreviewBudgetWatchdog();
    this.openCurrent();
  }

  /** See policy.totalBudgetMs's doc comment. No-op (clears/skips) outside preview. */
  private armPreviewBudgetWatchdog(): void {
    this.clearPreviewBudgetWatchdog();
    const ms = this.policy.totalBudgetMs;
    if (ms == null) return;
    this.previewBudgetWatchdog = setTimeout(() => {
      if (this.destroyed) return;
      this.previewBudgetWatchdog = null;
      this.perf({ event: 'watchdog_fired', reason: 'preview total budget' });
      this.fail('generic', 'preview: total budget exceeded');
    }, ms);
  }

  private clearPreviewBudgetWatchdog(): void {
    if (this.previewBudgetWatchdog) { clearTimeout(this.previewBudgetWatchdog); this.previewBudgetWatchdog = null; }
  }


  /** ANY avplay callback fired → the JS thread is alive → this open did NOT wedge the
   *  native layer, so clear the crash cookie (once per play). Only a real native freeze,
   *  where NO callback ever fires and the OS kills the app, leaves it armed for the boot reap. */
  private aliveOnce(): void {
    if (this.aliveSeen) return;
    this.aliveSeen = true;
    clearCrashCookie();
  }

  /** Classify a chain URL relative to the current envelope: the server proxy relay,
   *  an HLS variant, or a direct feed — the vocabulary the learned profile reorders by. */
  private feedKindOf(url: string): FeedKind {
    if (this.current?.proxiedUrl && url === this.current.proxiedUrl) return 'proxy';
    if (/\.m3u8(\?|$)/i.test(url) || streamingTypeFor(url, this.current?.streamFormat) === 'HLS') return 'hls';
    return 'direct';
  }

  private openCurrent(): void {
    if (this.destroyed) return;
    this.curIsHevc = false;
    const url = this.sources[this.sourceIdx];
    this.usedProxyThisPlay = !!this.current?.proxiedUrl && url === this.current.proxiedUrl;
    // Streaming type, computed ONCE: 'HLS'/'DASH' for adaptive, null for raw .ts/.mp4
    // (the common Xtream live case). Gates the ABR-only properties below off the fast path.
    const st = streamingTypeFor(url, this.current?.streamFormat);
    const a = avplay();
    // Only tear down an object we actually opened. On the FIRST tune there is nothing to
    // stop/close — skipping that pair removes two blocking native calls from the most
    // latency-sensitive open. (Re-opens still stop/close: AVPlay must close before re-open.)
    if (this.opened) {
      try { a.stop(); } catch { /* noop */ }
      try { a.close(); } catch { /* noop */ }
      this.opened = false;
      // NEVER blind-open() after a close that may have FAILED on a flaky source: opening
      // AVPlay while it isn't back to NONE/IDLE crashes the native layer and takes the
      // WHOLE app down (the reported "recovery closes the app"). Verify the state; if it's
      // not clean, close once more, and if STILL not clean, bail to the heal ladder to
      // retry later rather than the crashing open().
      let state = 'NONE';
      try { state = String((a.getState && a.getState()) || 'NONE'); } catch { state = 'UNKNOWN'; }
      if (state !== 'NONE' && state !== 'IDLE') {
        try { a.close(); } catch { /* noop */ }
        try { state = String((a.getState && a.getState()) || 'NONE'); } catch { state = 'UNKNOWN'; }
        if (state !== 'NONE' && state !== 'IDLE') {
          this.onAvError('avplay not idle after close — retrying via heal ladder');
          return;
        }
      }
    }
    // REACHABILITY PRE-GATE (never-hang): a raw origin that black-holes makes the SYNCHRONOUS
    // a.open() in openNow() freeze the whole event loop — remote dead, and the prepare watchdog
    // (a setTimeout) can NEVER fire because the loop itself is blocked (the reported "hung, had
    // to power-cycle" — rife in the adult category's many dead 24h loops, and directly
    // reproduced on real hardware: a raw open() to a non-answering origin froze the panel hard
    // enough that even sdb/CDP lost the app — nothing short-of a power-cycle brought it back).
    // The proxy is our always-up Lambda (exempt, stays instant). EVERY OTHER raw origin is
    // probed FIRST regardless of scheme — this app plays arbitrary user-registered IPTV panels
    // (any host, any scheme), and a cheap/unreliable https:// panel can black-hole a TCP/TLS
    // handshake exactly like an http:// one; scoping the gate to http-only would leave https
    // sources (and any scheme we haven't seen yet) fully exposed to the same freeze. A no-answer
    // routes straight into the heal ladder WITHOUT the blocking open. Gen/idx-guarded so a focus
    // move or a new play() during the (brief) probe supersedes this now-stale open.
    if (!this.usedProxyThisPlay && /^https?:\/\//i.test(url)) {
      const gen = this.playGen; const idx = this.sourceIdx;
      void probeReachable(url, this.policy.probeTimeoutMs).then((ok) => {
        if (this.destroyed || gen !== this.playGen || idx !== this.sourceIdx) return; // superseded
        if (ok) this.openNow(url, st);
        else this.onAvError('unreachable: origin did not answer (pre-open probe)');
      });
      return;
    }
    this.openNow(url, st);
  }

  /** The SYNCHRONOUS open + property set + prepareAsync — split from openCurrent so the
   *  reachability pre-gate can run (async) BEFORE this blocking sequence for a risky raw feed.
   *  On a reachable/exempt feed it runs immediately (the tiny probe is the only added cost). */
  private openNow(url: string, st: 'HLS' | 'DASH' | null): void {
    if (this.destroyed) return;
    const a = avplay();
    try {
      // Time the SYNCHRONOUS open() — the call that blocks the JS thread (HLS manifest
      // fetch/parse + 302). openStartAt also anchors time-to-first-frame + the watchdog.
      this.openStartAt = Date.now();
      this.firstFrameSeen = false;
      this.ttffMs = undefined;   // por sintonia — nunca herdar o tempo da anterior
      // Arm the crash cookie: if the native layer WEDGES on this stream (a freeze no JS
      // timeout can catch), the OS kill leaves this set and the next boot marks the channel
      // a crasher → phone handoff. Cleared the instant any callback proves the thread alive.
      // Re-armed PER OPEN (each heal step re-opens), so aliveSeen resets here too.
      this.aliveSeen = false;
      armCrashCookie(this.current?.id);
      a.open(url);
      this.opened = true;
      this.perf({ event: 'open_end', syncOpenMs: Date.now() - this.openStartAt });
      { const [dx, dy, dw, dh] = _scaleRect(this.rect[0], this.rect[1], this.rect[2], this.rect[3]); a.setDisplayRect(dx, dy, dw, dh); }
      // ASPECT: letterbox inside the rect so a non-16:9 source (4:3 SD, vertical, etc.)
      // preserves its shape instead of stretching to fill our 16:9 preview/full rect.
      try { a.setDisplayMethod?.(_DISPLAY_METHOD[this.aspect]); } catch { /* optional — older Tizen */ }
      // FORMAT-AWARE OPEN: tell AVPlay the streaming type explicitly. Without it an
      // extension-less proxied URL — or even some raw live URLs — gets mis-detected
      // and AVPlay reports "not supported" for a stream it could actually play (the
      // classic false "not compatible with this device"). A raw progressive file
      // (.ts/.mp4) correctly gets none.
      try { if (st) a.setStreamingProperty('STREAMING_TYPE', st); } catch { /* optional — older Tizen may reject */ }
      // PICKY ORIGINS: many IPTV servers 403 the default Tizen UA. A sane UA (plus
      // any source-supplied cookie) turns "forbidden / won't open" into a play, for
      // free. Set before prepare (IDLE state) so it applies to the request.
      try { a.setStreamingProperty('USER_AGENT', this.current?.headers?.['User-Agent'] || STREAM_UA); } catch { /* optional */ }
      try { const ck = this.current?.headers?.['Cookie']; if (ck) a.setStreamingProperty('COOKIE', ck); } catch { /* optional */ }
      // QUALITY + COMPATIBILITY (ABR-only): cap the rendition at 1080p on a non-4K panel
      // so ABR never selects an undecodable UHD/HEVC stream. This governs MULTI-rendition
      // selection — a no-op on single-bitrate raw .ts — so we SKIP it entirely on the fast
      // path (st===null) to shave a blocking native call off the common live open.
      if (st) {
        try {
          const adaptive = is4kPanel()
            ? 'STARTBITRATE=AVERAGE'
            : 'STARTBITRATE=AVERAGE|FIXED_MAX_RESOLUTION=1920x1080';
          a.setStreamingProperty('ADAPTIVE_INFO', adaptive);
        } catch { /* optional */ }
      }
      // BUFFERING: a THIN pre-roll so live appears sooner (the stall watchdog covers the
      // rare under-buffer); a fatter resume buffer for steady playback after a blip. VOD
      // keeps a 3s pre-roll (seek/scrub benefits from depth).
      try {
        a.setBufferingParam?.('PLAYER_BUFFER_FOR_PLAY', 'PLAYER_BUFFER_SIZE_IN_SECOND', this.policy.bufferForPlaySec);
        a.setBufferingParam?.('PLAYER_BUFFER_FOR_RESUME', 'PLAYER_BUFFER_SIZE_IN_SECOND', 10);
      } catch { /* optional */ }
      // NATIVE BUFFERING BOUND: a stream that joins but never fills its buffer (an over-
      // subscribed / throttled source) must not sit in the native buffering state forever.
      // setTimeoutForBuffering forces onbufferingcomplete after this long irrespective of
      // progress, so a stuck buffer surfaces (no playtime advance → the stall watchdog
      // recovers) instead of freezing. Slightly above the JS stall timeout so the watchdog
      // leads; this is the native backstop. Older Tizen may lack it (optional-chained).
      try { a.setTimeoutForBuffering?.(this.policy.nativeBufferingBoundSec); } catch { /* optional */ }
      a.setListener({
        onbufferingstart: guard(() => { this.aliveOnce(); this.emit({ phase: 'buffering' }); }),
        onbufferingcomplete: guard(() => {
          this.aliveOnce();
          if (a.getState() !== 'PLAYING') return;
          // RESUME: the FIRST buffer means playback is ready — now seek to the saved
          // position (seeking before this point can stall). Keep the overlay up; the
          // seek's own re-buffer fires onbufferingcomplete again, which reveals at
          // the resume point — so the user never sees the movie start at 0.
          // While a resume seek is still pending, keep the overlay up (otherwise the
          // movie flashes at 0). The seek itself is timer-driven in onPrepared — when
          // it lands, its re-buffer fires this again with resumeSeekDone set → reveal.
          if (this.resumeAt > 0 && !this.resumeSeekDone) return;
          this.reveal();
        }),
        oncurrentplaytime: guard((ms: unknown) => this.onProgress(Number(ms) || 0)),
        // A LIVE stream never truly "completes" — `onstreamcompleted` here means the
        // upstream connection dropped (proxy/CDN cutoff, provider blip). RECONNECT
        // and re-join the live edge instead of ending playback (which would exit the
        // player back to the list — the "it leaves the video by itself" bug). Only a
        // VOD stream genuinely ends → onEnded (mark watched + exit).
        onstreamcompleted: guard(() => {
          if (this.current?.isLive) this.onAvError('live stream ended (connection dropped)');
          else this.cb.onEnded?.();
        }),
        onerror: guard((e: unknown) => this.onAvError(String(e))),
      });
      a.prepareAsync(
        guard(() => { this.onPrepared(); }),
        guard((e) => this.onAvError(`prepare: ${String(e)}`)),
      );
      // NEVER-HANG: prepareAsync may never call back. Arm a free-running timer that
      // injects a synthetic error into the heal ladder (preview → single-shot fail).
      this.armPrepareWatchdog();
    } catch (e) {
      this.onAvError(`open: ${String(e)}`);
    }
  }

  /** Emit a perf/timing event (best-effort; never throws into the engine). */
  private perf(p: { event: PlayerPerf['event']; tMs?: number; syncOpenMs?: number; reason?: string }): void {
    // DIAGNOSTIC (rare by design): Tizen docs say open() is a lightweight URI assignment
    // and prepareAsync() does the (async, non-blocking) network work. IF open() ever blocks
    // the JS thread this long, THAT is the real "one sync open freezes the TV" cause — and
    // it would justify an async reachability pre-gate. It surfaces to dlog so we can confirm
    // on real hardware instead of guessing. Silent in the expected (lightweight-open) case.
    if (p.event === 'open_end' && (p.syncOpenMs ?? 0) > 1500) {
      try { console.warn(`[tellio-perf] open() blocked ${p.syncOpenMs}ms ch=${this.current?.id ?? '?'}`); } catch { /* noop */ }
    }
    try {
      this.cb.onPerf?.({
        event: p.event,
        channelId: this.current?.id,
        tMs: p.tMs ?? (this.openStartAt ? Date.now() - this.openStartAt : 0),
        syncOpenMs: p.syncOpenMs,
        preview: this.preview,
        reason: p.reason,
      });
    } catch { /* telemetry never breaks playback */ }
  }

  private armPrepareWatchdog(): void {
    this.clearPrepareWatchdog();
    const ms = this.policy.prepareTimeoutMs;
    this.prepareWatchdog = setTimeout(() => {
      if (this.destroyed) return;
      this.prepareWatchdog = null;
      this.perf({ event: 'watchdog_fired', reason: 'prepare timeout' });
      // Route through the existing classify→heal ladder; preview short-circuits to fail().
      this.onAvError('prepare timeout: no prepared/progress/error');
    }, ms);
  }

  private clearPrepareWatchdog(): void {
    if (this.prepareWatchdog) { clearTimeout(this.prepareWatchdog); this.prepareWatchdog = null; }
  }

  private onPrepared(): void {
    if (this.destroyed) return;
    this.aliveOnce();
    this.clearPrepareWatchdog();
    this.clearPreviewBudgetWatchdog(); // "prepared" is the success milestone for preview too —
                                        // matches the existing lenient design (preview doesn't
                                        // monitor post-prepare; see policy.monitorsAfterPrepared)
    this.perf({ event: 'prepared' });
    try { avplay().play(); } catch { /* state may race */ }
    // Audio-codec failover: if a prior attempt's default audio track was undecodable
    // (DTS/E-AC3/TrueHD), we re-opened asking for a different track — select it now.
    if (this.audioPref != null) {
      try { avplay().setSelectStreamProperty('AUDIO', this.audioPref); } catch { /* noop */ }
    }
    this.lastTime = 0;
    this.lastProgressAt = Date.now();
    if (this.resumeAt > 0) {
      // Hold the loading overlay and seek to the saved position a beat after play
      // starts. The seek is TIMER-driven (not tied to a buffering event, which some
      // streams never fire) so resume reliably lands — the earlier event-driven seek
      // is why playback was starting at 0. The seek's re-buffer + onProgress reaching
      // the point reveal the video; a safety timer reveals regardless.
      this.emit({ phase: 'buffering' });
      this.resumeTimer = setTimeout(() => {
        try { avplay().seekTo(this.resumeAt); } catch { /* noop */ }
        this.resumeSeekDone = true;
      }, 700);
      this.revealTimer = setTimeout(() => this.reveal(), 6000);
    } else {
      this.emit({ phase: 'playing' });
    }
    // PREVIEW stays LIGHT — a glance must not tax the panel's single decoder with
    // native track-info polling (getTotalTrackInfo) while you browse, and skips
    // telemetry. It DOES still get the cheap stall watchdog (see
    // monitorsStallAfterPrepared) — a frozen first frame that never recovers is
    // worse than the small cost of a plain Date.now() comparison every couple
    // seconds. Full codec inspection + the heavier recovery ladder remain the
    // FULL-SCREEN player's job (press OK).
    if (this.policy.monitorsStallAfterPrepared) this.startWatchdog();
    if (this.policy.monitorsAfterPrepared) this.scheduleCodecCheck();
  }

  /** Reveal the video (hide the loading overlay). Idempotent. */
  private reveal(): void {
    if (this.revealTimer) { clearTimeout(this.revealTimer); this.revealTimer = null; }
    this.emit({ phase: 'playing' });
  }

  /** Emit this play's real-quality verdict (once). On success we read the resolution
   *  + codecs the decoder already exposes via getTotalTrackInfo; on failure we report
   *  the error class.
   *
   *  ⚠️ O PREVIEW REPORTA SUCESSO, NUNCA FALHA (`reportsFailureQuality`). Ele abre
   *  com `totalBudgetMs` de 4.200 ms, e há canais reais medidos que tocam em 5,5 s
   *  e 11,0 s — o watchdog os condenaria como falha, e o veredito é CROSS-USER:
   *  envenenaria a lição de todos os aparelhos por causa de um orçamento que só
   *  vale para o glance. O sucesso é seguro na direção oposta: tocou no aperto,
   *  toca no confortável (a sintonia cheia espera 13.000 ms). */
  private reportQuality(played: boolean, errorClass?: string): void {
    if (this.qualityReported || !this.policy.reportsQuality || !this.current) return;
    if (!played && !this.policy.reportsFailureQuality) return;
    this.qualityReported = true;
    const q: PlayQuality = {
      played,
      usedProxy: this.usedProxyThisPlay,
      usedHevcFailover: this.curIsHevc,
      errorClass: played ? undefined : errorClass,
      ttffMs: played ? this.ttffMs : undefined,
    };
    if (played) {
      try {
        const tracks = avplay().getTotalTrackInfo();
        const v = tracks.find((t) => t.type === 'VIDEO');
        const a = tracks.find((t) => t.type === 'AUDIO');
        if (v) {
          const raw = v.extra_info || '';
          let info: Record<string, unknown> = {};
          try { info = JSON.parse(raw); } catch { /* not JSON — regex below */ }
          const h = Number(info.Height ?? info.height ?? 0)
            || Number(raw.match(/height["'=:\s]*?(\d{3,4})/i)?.[1] || 0);
          if (h > 0) q.resolutionH = h;
          q.videoCodec = this.curIsHevc ? 'hevc'
            : (raw.match(/(hevc|h\.?265|hvc1|h\.?264|avc1?|av1|vp9|mpeg-?2|mpeg-?4)/i)?.[1]);
        }
        if (a) q.audioCodec = (a.extra_info || '').match(/(e-?ac-?3|ac-?3|aac|mp3|mp2|dts|opus|flac)/i)?.[1];
      } catch { /* best-effort — resolution/codec optional */ }
    }
    try { this.cb.onQuality?.(this.current, q); } catch { /* telemetry never throws */ }
  }

  private onProgress(ms: number): void {
    this.aliveOnce();
    if (ms !== this.lastTime) {
      this.lastTime = ms;
      this.lastProgressAt = Date.now();
      // Real progress → the never-hang prepare watchdog can stand down (covers
      // streams that emit playtime before/without a clean onPrepared). Same for the
      // preview total-budget watchdog — real frames ARE success, don't fail it later.
      this.clearPrepareWatchdog();
      this.clearPreviewBudgetWatchdog();
      if (!this.firstFrameSeen) {
        this.firstFrameSeen = true;
        this.everPlayedThisTune = true;
        const ttf = Date.now() - this.openStartAt;
        this.ttffMs = ttf;
        this.perf({ event: 'first_frame', tMs: ttf });
        // Record the real first-frame time. A success (ok OR slow) keeps the channel
        // previewing on return — only a genuine open FAILURE (learned in fail()) skips
        // it to "press OK". 'slow' is informational (perf), NOT a skip.
        if (this.policy.learnsPreviewOutcome && this.current?.id) {
          learnPreview(this.current.id, ttf <= PREVIEW_SLOW_MS ? 'ok' : 'slow', ttf);
        }
        // DISMISS THE LOADING OVERLAY on the first real frame. onPrepared normally emits
        // 'playing', but some feeds deliver playtime WITHOUT a clean onPrepared callback
        // (see the watchdog note above) — then the phase would stay 'connecting' and the
        // "Sintonizando…" overlay would sit over visibly-playing video (the reported bug).
        // Real frames advancing IS the definition of playing. A pending VOD resume seek is
        // the one exception (revealed below once it lands, so it never shows position 0).
        if (this.policy.revealsOnFirstFrame && this.resumeAt === 0) this.reveal();
      }
      // The resume seek has landed (position jumped to ~resumeAt) → reveal. Gate on
      // "near the target" so we don't reveal during the 0→700ms pre-seek window.
      if (this.resumeAt > 0 && this.resumeSeekDone && ms >= this.resumeAt - 5000) this.reveal();
      // First confirmed frame of this play → LEARN the proven feed + streaming type for
      // next time, captured from the CURRENT (winning) chain index BEFORE the recovery
      // reset below rewinds sourceIdx to 0. Fires once per play, from success only.
      if (!this.learnedFmt && this.current?.id) {
        this.learnedFmt = true;
        const winUrl = this.sources[this.sourceIdx] || '';
        learnProfile(this.current.id, this.feedKindOf(winUrl), streamingTypeFor(winUrl, this.current.streamFormat));
      }
      // Healthy playback recovered the stream → reset the reconnect budget AND the
      // wall-clock heal anchor so a LATER blip (after a good stretch) gets the full
      // allowance again. This lets a flaky live channel reconnect indefinitely while
      // a stream that NEVER plays still hits the budget and surfaces an honest error.
      //
      // ⚠️ MAS NÃO A POSIÇÃO NA CADEIA. Isto zerava `sourceIdx` também, e o
      // argumento contra está CINCO LINHAS ACIMA: `learnProfile` acabou de
      // tratar `this.sourceIdx` como o VENCEDOR e persisti-lo por uma semana —
      // o próprio comentário de lá diz "captured from the CURRENT (winning)
      // chain index BEFORE the recovery reset below rewinds sourceIdx to 0".
      // Rebobinar joga fora o mesmo fato que a linha de cima acabou de decidir
      // que valia guardar, e a próxima falha re-anda a cadeia desde o começo,
      // re-tentando hops que acabaram de morrer (no Tizen: `probeTimeoutMs` 2s
      // + `prepareTimeoutMs` até 13s CADA).
      //
      // E a condição só disparava quando `sourceIdx > 0` — exatamente o caso em
      // que rebobinar é mais caro.
      //
      // O motor da web já convergiu para isto (`browserVideo.ts`), e o
      // comentário de lá registra o sintoma reproduzido: "this alone reproduced
      // the 'playback stops constantly' symptom". O `sourceIdx > 0` sai da
      // condição junto: sem o rewind, não é mais um estado a limpar.
      if (this.attempt > 0 || this.codecRetriedIdx >= 0) { this.attempt = 0; this.codecRetriedIdx = -1; }
      this.healStartAt = Date.now();
      // An HEVC stream that is actually ADVANCING proves this panel can decode HEVC.
      if (this.curIsHevc) learnHevc(true);
      // First confirmed frame → record the real quality the decoder just measured.
      this.reportQuality(true);
    }
    this.cb.onTimeUpdate?.(ms);
  }

  /** Inspect tracks once playback has had time to populate them: detect an
   *  audio-only stream and warn on HEVC video (a common silent black-screen). */
  private scheduleCodecCheck(): void {
    if (this.codecTimer) clearTimeout(this.codecTimer);
    this.codecTimer = setTimeout(() => {
      if (this.destroyed) return;
      let tracks: Array<{ type: string; index: number; extra_info: string }> = [];
      try { tracks = avplay().getTotalTrackInfo(); } catch { return; }
      const video = tracks.find((t) => t.type === 'VIDEO');
      const audio = tracks.find((t) => t.type === 'AUDIO');
      // Remember the audio tracks (global indices, matching setAudioTrack) + that
      // video decoded — so a LATER codec error can be treated as a bad AUDIO track
      // and failed over to a sibling track rather than killing the whole stream.
      this.knownAudioTracks = tracks.filter((t) => t.type === 'AUDIO').map((t) => t.index);
      if (video) this.sawVideo = true;
      if (!video && audio) {
        // No video track where one is expected → on a live channel this is a codec/
        // feed problem; fail over to an alternate feed rather than sit on audio-only.
        if (this.current?.isLive && this.sourceIdx < this.sources.length - 1) {
          this.onAvError('codec: video track absent');
        } else {
          this.emit({ phase: 'audio_only' });
        }
        return;
      }
      if (video) {
        const info = (video.extra_info || '').toUpperCase();
        const isHevc = info.includes('HEVC') || info.includes('H265') || info.includes('H.265') || info.includes('HVC1');
        this.curIsHevc = isHevc;
        if (isHevc && _caps.hevc === false) {
          // This panel has FAILED HEVC before — don't sit on a guaranteed black
          // screen; escalate immediately to the next (likely H.264) candidate.
          this.onAvError('codec: HEVC on a panel that cannot decode it');
          return;
        }
        if (isHevc) {
          // First HEVC on an unknown panel: surface a non-fatal advisory so a black
          // picture has an explanation; onProgress will confirm capability (or the
          // stall watchdog will classify it as a codec failure → fail over + learn).
          this.emit({ phase: 'playing', advisory: 'hevc' });
        }
      }
    }, CODEC_CHECK_MS);
  }

  private startWatchdog(): void {
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = setInterval(() => {
      if (this.destroyed) return;
      // The ONLY legitimate no-progress states: the user paused, or a VOD resume seek
      // hasn't landed yet. Everything else with frozen playtime is a real STALL — and
      // crucially that includes a stream stuck BUFFERING (an over-subscribed / throttled
      // live source that joined but never delivers frames). The old guard `state ===
      // PLAYING` MISSED that case: a permanent buffer-stall reports a non-PLAYING state,
      // so the watchdog never fired and the picture froze forever. We now recover from it.
      if (this.userPaused) return;
      if (this.resumeAt > 0 && !this.resumeSeekDone) return; // VOD still seeking to resume point
      if (Date.now() - this.lastProgressAt <= this.policy.stallTimeoutMs) return; // advancing fine
      // Confirmed stall. Stand the watchdog DOWN (the reconnect's onPrepared restarts it)
      // so the relaxed guard can't double-fire and over-step the chain before we reopen.
      if (this.watchdog) { clearInterval(this.watchdog); this.watchdog = null; }
      // An HEVC stream that reached play but NEVER advanced a frame is the classic
      // "audio plays, screen black" decode failure → learn this panel can't do HEVC.
      if (this.curIsHevc && this.lastTime === 0) {
        learnHevc(false);
        this.onAvError('codec: HEVC stream never advanced (undecodable on this panel)');
      } else {
        this.onAvError('stall: no playtime progress');
      }
    }, WATCHDOG_TICK_MS);
  }

  /** The heal ladder. Knows WHY it failed and escalates to the right next rung —
   *  few same-resource retries, then step feeds/sources, then refresh the source,
   *  then an honest terminal error. A wall-clock budget guarantees it ALWAYS ends. */
  private onAvError(raw: string): void {
    if (this.destroyed) return;
    this.aliveOnce(); // an error callback fired → thread alive → not a native wedge
    // The failing candidate's prepare watchdog is moot now; the next openCurrent re-arms.
    this.clearPrepareWatchdog();
    const kind = classifyError(raw);

    // GIVE-UP CEILING — checked FIRST, before any recovery branch below. Mirrors the
    // BrowserVideoPlayer fix: this used to live only inside fail()'s neverDeadEndsOnFailure
    // branch, which is unreachable as long as the healSource()-refresh branch further down
    // keeps succeeding (it calls play(fresh) directly, resetting healed/attempt/sourceIdx
    // and restarting a fresh heal sub-cycle, never reaching fail() again). A provider whose
    // /refresh endpoint keeps handing back a "new" but equally-dead URL could therefore spin
    // right past neverPlayedGiveUpMs forever. tuneStartAt is NOT reset by any of these
    // sub-cycles (see play()'s healContinuation guard), so it remains the correct anchor.
    if (this.policy.neverPlayedGiveUpMs != null && !this.everPlayedThisTune
      && Date.now() - this.tuneStartAt > this.policy.neverPlayedGiveUpMs) {
      this.stopTimers();
      try { const a = avplay(); a.stop(); } catch { /* noop */ }
      this.reportQuality(false, 'timeout');
      this.emit({ phase: 'error', errorCode: 'timeout', detail: raw });
      return;
    }

    // PREVIEW MODE — a glance while browsing, NOT a committed watch. It is near-single-
    // shot, with ONE deliberate exception: the proxy relay. A direct-only glance misses
    // every AVPlay-hostile feed — HLS restreams, redirecting / UA-gated / mixed-origin
    // sources (CazéTV-class restreams, premium sports feeds) — whose DIRECT open fails in
    // avplay but which play fine through the redirect-normalizing relay. Those are the
    // bulk of "won't preview" channels, so a glance tries direct → proxy (ONE extra async
    // open) before giving up. That is NOT the open-STORM the single-shot rule guards
    // against: no quality-variant stepping, no reconnect/retry/source-refresh ladder —
    // just the single hop hard channels actually need. On a win the proxy profile is
    // LEARNED (onProgress → learnProfile), so the NEXT glance opens it in one shot. The
    // full heal ladder still belongs to the FULL-SCREEN player (press OK). A glance stays
    // light; the prepare watchdog bounds each open so neither hop can hang.
    if (!this.policy.runsHealLadder) {
      const proxyUrl = this.current?.proxiedUrl;
      if (proxyUrl && !this.previewProxyTried && this.sources[this.sourceIdx] !== proxyUrl) {
        const pi = this.sources.indexOf(proxyUrl);
        if (pi >= 0) {
          this.previewProxyTried = true;
          this.sourceIdx = pi;
          this.emit({ phase: 'connecting' });
          this.stepOpen(); // ASYNC — yields so loading renders + the cursor never freezes
          return;
        }
      }
      this.fail(kind, raw);
      return;
    }

    // HARD CEILING — never spin forever. Past the budget, terminate honestly.
    if (Date.now() - this.healStartAt > HEAL_BUDGET_MS) { this.fail(kind, raw); return; }

    // TRANSIENT NOT_SUPPORTED_FORMAT — confirm before condemning the candidate.
    // AVPlay's content auto-sniff (the fallback path whenever setStreamingProperty
    // ('STREAMING_TYPE', …) is rejected by this Tizen build — see openCurrent, it
    // happens routinely) can misreport a perfectly mainstream H.264/AAC feed as
    // "not supported" on a COLD open, yet succeed instantly on an immediate retry
    // of the SAME URL — on-device confirmed: identical channel, identical content,
    // fail then pass seconds apart with nothing else different. Writing a candidate
    // off as codec-incompatible on the FIRST report throws away channels that were
    // never actually broken. So a 'codec' verdict is only trusted once it reproduces
    // on THIS candidate a SECOND time — one immediate re-open first, gated per
    // sourceIdx so a genuinely-incompatible stream still fails fast (one retry,
    // not a loop). Generic: any source/channel gets this, not a per-channel hack.
    if (kind === 'codec' && this.sourceIdx !== this.codecRetriedIdx) {
      this.codecRetriedIdx = this.sourceIdx;
      this.emit({ phase: 'reconnecting', attempt: this.attempt + 1, healStage: 'codec' });
      this.stepOpen();
      return;
    }

    // Step to the next candidate (raw → proxied → other qualities → other sources).
    // This is the FIRST move for codec (a sibling may be H.264) and for any feed
    // that won't be fixed by re-hitting the same URL.
    if (this.sourceIdx < this.sources.length - 1) {
      const stage: HealStage = kind === 'codec' ? 'codec'
        : this.sourceIdx === 0 ? 'mirror' : 'cross_source';
      // A OUTRA METADE DA LIÇÃO. Este módulo já persistia o feed que VENCEU
      // (`learnProfile`, lá em cima), mas nunca o que perdeu — então um canal
      // que só toca no proxy re-pagava os hops mortos em toda sintonia: probe
      // (2s) + prepare (até 13s) cada, antes de chegar ao que funciona.
      //
      // Aqui o fato já está em mãos e era descartado. Marcá-lo faz a próxima
      // sintonia começar pelo que não se provou morto.
      //
      // ⚠️ SÓ REBAIXA, NUNCA REMOVE — `play()` reordena uma cadeia que continua
      // com todos os feeds, e a marca expira em 2h. É o invariante que o
      // `cacheRegistry` declara: um cache pode reordenar, pular ou sinalizar,
      // jamais tornar um conteúdo inatingível.
      if (this.current?.id) {
        const perdedor = this.sources[this.sourceIdx];
        if (perdedor) learnFeedFailure(this.current.id, this.feedKindOf(perdedor));
      }
      this.sourceIdx += 1;
      this.emit({ phase: 'reconnecting', attempt: this.attempt + 1, healStage: stage });
      this.stepOpen(); // ASYNC — yields so the loading status renders + the app never freezes
      return;
    }

    // Codec exhausted every feed. Before giving up: if the stream's VIDEO decoded
    // fine (we saw a video track), a 'codec' error is most often an unsupported
    // AUDIO track (DTS / E-AC3 / TrueHD) — try the stream's OTHER audio tracks
    // before failing. Only runs on an already-failing stream, so it can't disturb
    // playback that works.
    if (kind === 'codec' && this.tryAudioFailover()) return;
    if (kind === 'codec') { this.fail('codec', raw); return; }

    // Chain exhausted → a couple of short whole-chain retries (transient/offline).
    // Backoff stays short for LIVE (a long black screen is worse than escalating).
    if (this.attempt < CHAIN_RETRIES) {
      const raw_delay = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)];
      const delay = this.policy.backoffCapMs != null ? Math.min(raw_delay, this.policy.backoffCapMs) : raw_delay;
      this.attempt += 1;
      this.sourceIdx = 0;
      this.codecRetriedIdx = -1;
      this.emit({ phase: 'reconnecting', attempt: this.attempt, healStage: 'retry' });
      this.stopTimers();
      this.retryTimer = setTimeout(() => this.openCurrent(), delay);
      return;
    }

    // Rung 5: looks like URL rot (IPTV URLs rotate) → refresh JUST this source once
    // and retry with fresh URLs. App resolves the fresh envelope (it has the creds).
    // Cooldown-gated (NOT a "give up" gate): healSource() is a heavy, awaited,
    // full-catalog + full-EPG backend refresh (see healThrottle.ts doc) that's
    // equally wasteful on every 25s heal cycle whether the outage is a transient
    // blip or a dead origin — a dead origin can't be fixed by re-fetching the same
    // catalog every ~37s either way. Skipping it here does NOT skip retrying: it
    // falls through to fail()'s normal reconnect timer, which keeps cycling the
    // known sources at the same pace. LIVE never stops trying to actually PLAY.
    if ((kind === 'unreachable' || kind === 'connection') && this.cb.healSource && this.current && !this.healed
        && shouldRunHealSource(this.current.id)) {
      this.healed = true;
      markHealAttempted(this.current.id);
      this.emit({ phase: 'reconnecting', healStage: 'refreshing' });
      this.stopTimers();
      const env = this.current;
      this.cb.healSource(env).then((fresh) => {
        if (this.destroyed) return;
        if (fresh) { this.healStartAt = Date.now(); this.healContinuation = true; this.play(fresh); }
        else this.fail(kind, raw);
      }).catch(() => { if (!this.destroyed) this.fail(kind, raw); });
      return;
    }

    this.fail(kind, raw);
  }

  /** Audio-codec failover: re-open the BEST source asking for an untried audio
   *  track. Returns true if it started another attempt. Gated on having seen video
   *  (so we don't burn the budget cycling audio on a VIDEO-codec failure), on real
   *  watching (not a focus preview), and on the wall-clock heal budget. The selected
   *  track is applied in onPrepared. Bounded by the set of tracks we actually saw. */
  private tryAudioFailover(): boolean {
    // Skip when: a focus preview (cheap glance), no video was seen (then it's a
    // video/feed problem, not audio), or the video is HEVC (that's THE common video-
    // codec failure on these panels — handled by the HEVC path, not audio cycling).
    if (!this.policy.triesAudioFailover || !this.sawVideo || this.curIsHevc) return false;
    if (Date.now() - this.healStartAt > HEAL_BUDGET_MS) return false;
    const next = this.knownAudioTracks.find((i) => !this.audioTried.has(i));
    if (next === undefined) return false;
    this.audioTried.add(next);
    this.audioPref = next;
    this.sourceIdx = 0;     // retry from the best (first) source with the new audio
    this.codecRetriedIdx = -1;
    this.sawVideo = false;  // re-evaluate video on the new attempt
    this.emit({ phase: 'reconnecting', healStage: 'codec' });
    this.stepOpen(120); // ASYNC re-open with the new audio track — yields, never freezes
    return true;
  }

  /** Map the internal error kind to the terminal, user-facing class + surface it.
   *  Live "can't reach / connection" after the whole ladder reads as "offline"
   *  (the streamer's side, often temporary) — softer + truer than "unreachable". */
  private fail(kind: ErrKind, detail: string): void {
    this.stopTimers();
    // A preview that failed/timed out → remember it so we don't auto-peek it again
    // (it'll show "press OK to watch" instead). Preview reaches fail() single-shot.
    if (this.policy.learnsPreviewOutcome && this.current?.id) {
      learnPreview(this.current.id, 'failed', this.openStartAt ? Date.now() - this.openStartAt : 0, kind);
    }
    try { const a = avplay(); a.stop(); } catch { /* noop */ }
    let code: PlayerErrorCode = kind;
    if ((kind === 'unreachable' || kind === 'connection') && this.current?.isLive) code = 'offline';
    this.reportQuality(false, code);
    // A LIVE channel the heal ladder couldn't decode on ANY feed (a format this TV's
    // hardware can't admit — e.g. a vertical/phone stream) isn't a dead channel: the
    // phone decodes far more. Turn the terminal codec failure into the one-gesture phone
    // handoff instead of a dead-end error. Not in preview (a glance never hands off).
    if (code === 'codec' && this.policy.offersPhoneHandoffOnCodecFail) {
      this.emit({ phase: 'phone_only', detail });
      return;
    }
    // LIVE NEVER DEAD-ENDS. An over-subscribed / blipping live source (frozen, dropped,
    // or throttled — a popular channel at peak) should KEEP trying so it auto-recovers
    // the moment the source frees up. A perpetual low-frequency reconnect (with a visible
    // "Reconnecting…" + a responsive Back that cancels it via stop()) is far better than
    // a stuck error the user can't escape. Each cycle gets a FRESH heal budget + restarts
    // at the best feed, so the in-cycle ladder still finds the proxy/alt that works. VOD
    // still terminates (a finite asset that won't load IS an error). 'forbidden' (auth /
    // connection-cap) is a real block, not a blip — show the honest hint, don't spin.
    if (this.policy.neverDeadEndsOnFailure && code !== 'forbidden') {
      // NOTE: the "never played a frame past neverPlayedGiveUpMs" ceiling used to be
      // checked ONLY here — moved to the TOP of onAvError (see the comment there)
      // because this fail()-internal check was unreachable whenever the healSource()
      // refresh branch kept succeeding (it calls play(fresh) directly, never fail()).
      this.attempt = 0; this.healed = false;
      this.healStartAt = Date.now();
      // Recover THROUGH THE PROXY when we have one. The proxy URL terminates at our
      // always-reachable relay, which does the risky upstream connect
      // SERVER-SIDE under a bounded 7s timeout — so the reconnect's open() can't block the
      // JS thread on a black-holing origin the way a direct re-open can (that's the core
      // "single sync open freezes the TV" risk). Direct is still tried on the first play;
      // sustained recovery prefers the safe path. No proxy → normal chain head.
      const pidx = this.current?.proxiedUrl ? this.sources.indexOf(this.current.proxiedUrl) : -1;
      this.sourceIdx = pidx >= 0 ? pidx : 0;
      this.emit({ phase: 'reconnecting', healStage: 'retry', detail });
      this.retryTimer = setTimeout(() => { if (!this.destroyed) this.openCurrent(); }, this.policy.liveRecoverBackoffMs);
      return;
    }
    this.emit({ phase: 'error', errorCode: code, detail });
  }

  /** Manual retry from the UI (an error-card "Retry" or the phone-handoff "Try on TV
   *  anyway"). Clears any crasher mark first so an explicitly-requested retry actually
   *  re-opens the channel in the native player instead of bouncing straight back to phone. */
  retry(): void {
    if (!this.current) return;
    clearCrasher(this.current.id);
    this.play(this.current);
  }

  // State-guarded so the phone can fire pause/resume around its mic with no
  // effect when nothing is playing (barge-in: pause video to talk, resume after).
  pause(): void { try { if (avplay().getState() === 'PLAYING') { avplay().pause(); this.userPaused = true; this.emit({ phase: 'paused' }); } } catch { /* noop */ } }
  resume(): void { try { if (avplay().getState() === 'PAUSED') { avplay().play(); this.userPaused = false; this.lastProgressAt = Date.now(); this.emit({ phase: 'playing' }); } } catch { /* noop */ } }

  /** Leave the player WITHOUT destroying it (reusable for the next play). The CRITICAL
   *  part runs synchronously: stopTimers() cancels any in-flight heal ladder NOW, so a
   *  reconnect loop can't keep firing blocking native open()s against the screen the
   *  user just left (the "Back hangs on the video player" bug). The native stop/close
   *  blocks ~hundreds of ms, so it's deferred off the keypress's critical path — and
   *  generation-guarded so a fast re-entry (a new play()) isn't torn down by this stale
   *  teardown (that play()'s own openCurrent stop/closes the old source first). */
  stop(): void {
    this.stopTimers();
    clearCrashCookie(); // a deliberate stop is a clean exit — never a native wedge
    this.current = null;
    this.preview = false;
    this.userPaused = false;
    const gen = ++this.playGen;
    setTimeout(() => {
      if (this.destroyed || gen !== this.playGen) return; // superseded by a new play()/stop()
      try { const a = avplay(); a.stop(); a.close(); } catch { /* noop */ }
      this.opened = false;
    }, 0);
  }
  isPaused(): boolean { try { return avplay().getState() === 'PAUSED'; } catch { return false; } }

  seek(ms: number): void {
    if (this.current?.isLive) return; // live: no seek
    try { avplay().seekTo(Math.max(0, ms)); } catch { /* noop */ }
  }

  /** Total duration in ms (VOD). 0/unknown for live streams. */
  durationMs(): number { try { return avplay().getDuration() || 0; } catch { return 0; } }

  audioTracks(): Array<{ index: number; label: string }> {
    return this.tracks().audio;
  }

  /** Audio + subtitle (TEXT) tracks the stream carries, with human labels —
   *  feeds the "Audio & Subtitles" menu (the streaming-app standard). Language is
   *  read from each track's extra_info (a JSON blob or a bare code) and mapped to
   *  a readable name. */
  tracks(): { audio: TrackOption[]; text: TrackOption[] } {
    let raw: Array<{ type: string; index: number; extra_info: string }> = [];
    try { raw = avplay().getTotalTrackInfo(); } catch { return { audio: [], text: [] }; }
    const opt = (t: { index: number; extra_info: string }, n: number, kind: string): TrackOption => {
      let lang = '';
      try {
        const j = JSON.parse(t.extra_info || '{}');
        lang = String(j.language || j.lang || j.track_lang || '').trim();
      } catch { lang = (t.extra_info || '').trim(); }
      return { index: t.index, label: langLabel(lang) || `${kind} ${n + 1}` };
    };
    const audio = raw.filter((t) => t.type === 'AUDIO');
    const text = raw.filter((t) => t.type === 'TEXT' || t.type === 'SUBTITLE');
    return {
      audio: audio.map((t, i) => opt(t, i, 'Audio')),
      text: text.map((t, i) => opt(t, i, 'Subtitle')),
    };
  }

  setAudioTrack(index: number): void {
    try { avplay().setSelectStreamProperty('AUDIO', index); } catch { /* noop */ }
  }

  /** Turn a subtitle (TEXT) track on. */
  setTextTrack(index: number): void {
    try { avplay().setSilentSubtitle?.(false); } catch { /* optional */ }
    try { avplay().setSelectStreamProperty('TEXT', index); } catch { /* noop */ }
  }

  /** Hide subtitles ("Off"). */
  disableSubtitles(): void {
    try { avplay().setSilentSubtitle?.(true); } catch { /* noop */ }
  }

  /** VOD: jump back to the start (the "Restart" control). */
  restart(): void {
    try { avplay().seekTo(0); } catch { /* noop */ }
  }

  /** User-toggled picture aspect. Applies live when the native method is available
   *  and remembers the choice for subsequent opens. 'fit' never stretches. */
  setAspect(mode: AspectMode): void {
    this.aspect = mode;
    try { avplay().setDisplayMethod?.(_DISPLAY_METHOD[mode]); } catch { /* optional — older Tizen */ }
  }

  private emit(s: PlayerStatus): void { this.cb.onStatus?.(s); }

  /** Open the current candidate ASYNCHRONOUSLY (next macrotask). The native AVPlay
   *  open/stop/close are synchronous and block the JS thread; stepping feeds by
   *  calling openCurrent() in a tight loop froze the app (no status rendered, the
   *  browse cursor stuck). Yielding between attempts keeps the UI live: emitted
   *  status ("Reconnecting…") paints in real time and D-pad navigation never freezes.
   *  A reliable channel plays on the FIRST candidate (no stepping); only a bad one
   *  steps — and it does so without locking the app. Cancellable via stopTimers. */
  private stepOpen(delay = 220): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => { if (!this.destroyed) this.openCurrent(); }, delay);
  }

  private stopTimers(): void {
    if (this.watchdog) { clearInterval(this.watchdog); this.watchdog = null; }
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    if (this.codecTimer) { clearTimeout(this.codecTimer); this.codecTimer = null; }
    if (this.revealTimer) { clearTimeout(this.revealTimer); this.revealTimer = null; }
    if (this.resumeTimer) { clearTimeout(this.resumeTimer); this.resumeTimer = null; }
    this.clearPrepareWatchdog();
    this.clearPreviewBudgetWatchdog();
  }

  destroy(): void {
    this.destroyed = true;
    this.stopTimers();
    clearCrashCookie();
    try { const a = avplay(); a.stop(); a.close(); } catch { /* noop */ }
    this.opened = false;
    this.current = null;
  }
}
