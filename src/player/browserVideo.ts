/**
 * BrowserVideoPlayer — the standards-browser TvPlayer engine.
 *
 * It implements the SAME platform-neutral contract as AvplayPlayer, but over an
 * HTML5 `<video>` element plus hls.js for adaptive HLS. The goal is the same:
 * always play, or say why — with bounded retries, a fallback chain, a stall
 * watchdog, source refresh support, and one-shot telemetry for quality/perf.
 */

import Hls, { ErrorDetails, ErrorTypes, type ErrorData, type Level } from 'hls.js';
import * as dashjs from 'dashjs';
import type { CommonMediaRequest } from '@svta/cml-request';
import type { MediaEnvelope, StreamFormat } from '../lib/types';
import { detectFormat } from '../lib/streamFormat';
import type {
  AspectMode, HealStage, PlayQuality, PlayerCallbacks, PlayerErrorCode, PlayerPerf, PlayerStatus, TrackOption, TvPlayer,
} from './TvPlayer';
import { pickPolicy, type PlaybackPolicy } from './playbackPolicy';
import { canHandOffToPhone } from '../webShell/deviceClass';

type ErrKind = 'codec' | 'forbidden' | 'unreachable' | 'connection' | 'generic';

type NativeAudioTrack = {
  enabled?: boolean;
  label?: string;
  language?: string;
};

type NativeAudioTrackList = {
  length: number;
  [index: number]: NativeAudioTrack;
};

const LOGICAL_W = 1920;
const LOGICAL_H = 1080;
const CHAIN_RETRIES = 2;
const BACKOFF_MS = [600, 1500, 3000, 4500];
const HEAL_BUDGET_MS = 25_000;
const WATCHDOG_TICK_MS = 2000;
// ms after real playback progress before we check for a decoded video frame. Mirrors
// avplay.ts's CODEC_CHECK_MS (native getTotalTrackInfo inspection) but as a DOM-only
// equivalent: hls.js/native <video> give no direct "video track absent" signal, so we
// infer it from videoHeight staying 0 despite currentTime advancing (audio decoding
// fine). Catches the case the manifest-level check (MANIFEST_PARSED's data.video) can't:
// a raw (non-HLS) .ts source, or an HLS source whose video FRAGMENTS fail to load/decode
// (e.g. a blocked/cert-invalid direct-origin hop) while its audio keeps ticking — audio
// alone would otherwise look identical to "playing" forever (currentTime still advances).
const AUDIO_ONLY_CHECK_MS = 3500;
// Safety net for the "continue watching" resume-seek: on some HLS/MSE origins, setting
// video.currentTime to the resume target before enough of the manifest is buffered
// around it gets silently ignored/clamped by the browser (no error, no event) instead
// of actually landing there. When that happens, playback proceeds fine from wherever
// it actually started, but the UI's phase state waited for currentTime to reach the
// resume target and would otherwise stay on the "buffering" overlay for the ENTIRE
// gap between 0 and the resume point (which can be many minutes for a "continue
// watching" deep into a movie) even though the video is genuinely playing underneath.
// After this bounded wait, if playback is progressing but nowhere near the resume
// target, stop gating the phase on it so the UI reflects reality instead.
const RESUME_SEEK_FALLBACK_MS = 8000;

const OBJECT_FIT: Record<AspectMode, string> = {
  fit: 'contain',
  fill: 'fill',
  zoom: 'cover',
};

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
  const base = c.split(/[-_]/)[0];
  return LANG_NAMES[base] || code.toUpperCase();
}

function finiteRect(r: [number, number, number, number]): [number, number, number, number] {
  return r.every((n) => Number.isFinite(n)) && r[2] > 0 && r[3] > 0 ? r : [0, 0, LOGICAL_W, LOGICAL_H];
}

function formatFor(url: string, hint?: StreamFormat | null): StreamFormat {
  const f = url.match(/[?&]f=(hls|dash|ts|direct)\b/i)?.[1]?.toLowerCase();
  if (f === 'hls' || f === 'dash' || f === 'ts' || f === 'direct') return f;
  return detectFormat(url, hint);
}

function codecLooksHevc(codec?: string): boolean {
  const c = (codec || '').toLowerCase();
  return c.includes('hevc') || c.includes('h265') || c.includes('h.265') || c.includes('hvc1') || c.includes('hev1');
}

function isNativeHlsSupported(video: HTMLVideoElement): boolean {
  return !!video.canPlayType('application/vnd.apple.mpegurl') || !!video.canPlayType('application/x-mpegURL');
}

function nativeAudioTracksOf(video: HTMLVideoElement): NativeAudioTrackList | null {
  return (video as HTMLVideoElement & { audioTracks?: NativeAudioTrackList }).audioTracks ?? null;
}

function labelForTrack(label?: string, language?: string, fallback = 'Track'): string {
  return label || langLabel(language || '') || fallback;
}

function codeFromResponse(status?: number): ErrKind | null {
  if (status === 401 || status === 403) return 'forbidden';
  if (status === 404 || status === 410) return 'unreachable';
  if (typeof status === 'number' && status >= 500) return 'unreachable';
  return null;
}

export class BrowserVideoPlayer implements TvPlayer {
  private cb: PlayerCallbacks;
  private video: HTMLVideoElement | null = null;
  private hls: Hls | null = null;
  private dash: dashjs.MediaPlayerClass | null = null;
  private current: MediaEnvelope | null = null;
  private sources: string[] = [];
  private sourceIdx = 0;
  private attempt = 0;
  private healStartAt = 0;
  private healed = false;
  // Give-up tracking (see playbackPolicy.ts neverPlayedGiveUpMs): `tuneStartAt` anchors
  // to when THIS watch attempt truly began and — unlike `healStartAt` — is NOT reset by
  // every heal cycle, so it can measure the whole unbroken "has this channel EVER shown
  // a frame" window. `healContinuation` distinguishes an internal `this.play(fresh)`
  // call (from a successful healSource() refresh) from a genuine new user-initiated
  // play() — only the latter should reset the give-up clock.
  private tuneStartAt = 0;
  private everPlayedThisTune = false;
  private healContinuation = false;
  private preview = false;
  private previewProxyTried = false;
  private policy: PlaybackPolicy = pickPolicy(false, false);
  private logicalSize: [number, number] = [LOGICAL_W, LOGICAL_H];
  private rect: [number, number, number, number] = [0, 0, LOGICAL_W, LOGICAL_H];
  private aspect: AspectMode = 'fit';
  private playGen = 0;
  private destroyed = false;
  private userPaused = false;
  private usedProxyThisPlay = false;
  // Sticky across the WHOLE player instance lifetime (survives play() resets, including
  // the fresh envelope handed back by healSource()). Once we've proven the direct/alt
  // origin is unreachable (cert/network failure) for this IPTV account's stream, it will
  // fail identically forever within this session — there's no point re-discovering that
  // via the ladder every single time a fresh envelope resets sourceIdx to 0. Without this,
  // every healSource() cycle (which is common on this flaky single-connection origin)
  // silently re-triggered the exact "constant reconnect" symptom this fix set out to cure.
  private directKnownBad = false;
  private qualityReported = false;
  private firstFrameSeen = false;
  private preparedSeen = false;
  private stallSeen = false;
  private sawVideo = false;
  private audioOnlyRetried = false;
  private manifestHasVideo: boolean | null = null;
  private manifestHasAudio: boolean | null = null;
  private lastTime = 0;
  private lastProgressAt = 0;
  private resumeAt = 0;
  private resumeSeekDone = false;
  private resumeAbandoned = false;
  private resumeFallbackWatchdog: ReturnType<typeof setTimeout> | null = null;
  private audioPref: number | null = null;
  private audioTried = new Set<number>();
  private codecRetriedIdx = -1;
  private currentVideoCodec: string | undefined;
  private currentAudioCodec: string | undefined;
  private openStartAt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private prepareWatchdog: ReturnType<typeof setTimeout> | null = null;
  private previewBudgetWatchdog: ReturnType<typeof setTimeout> | null = null;
  private audioOnlyWatchdog: ReturnType<typeof setTimeout> | null = null;
  private audioOnlyEmitted = false;
  private resizeBound = () => this.applyRect();

  constructor(callbacks: PlayerCallbacks = {}) {
    this.cb = callbacks;
  }

  mount(width = LOGICAL_W, height = LOGICAL_H): void {
    this.logicalSize = [Math.max(1, width), Math.max(1, height)];
    this.ensureVideo();
    this.applyRect();
    window.removeEventListener('resize', this.resizeBound);
    window.addEventListener('resize', this.resizeBound);
  }

  setDisplayRect(x: number, y: number, w: number, h: number): void {
    this.rect = finiteRect([Math.round(x), Math.round(y), Math.round(w), Math.round(h)]);
    this.applyRect();
  }

  play(envelope: MediaEnvelope, startAt = 0, rect?: [number, number, number, number], preview = false): void {
    this.ensureVideo();
    this.rect = finiteRect(rect ?? [0, 0, LOGICAL_W, LOGICAL_H]);
    this.stopTimers();
    this.playGen += 1;
    this.current = envelope;
    this.preview = preview;
    this.policy = pickPolicy(preview, !!envelope.isLive);
    this.sources = [envelope.src];
    for (const alt of envelope.altUrls ?? []) {
      if (alt && !this.sources.includes(alt)) this.sources.push(alt);
    }
    if (envelope.proxiedUrl && !this.sources.includes(envelope.proxiedUrl)) this.sources.push(envelope.proxiedUrl);
    // If a previous cycle already proved the direct/alt origin unreachable this session,
    // don't re-walk the doomed hops — start straight at the proxied source (see
    // `directKnownBad` for why this matters for fresh envelopes from healSource()).
    const knownBadStartIdx = this.directKnownBad && envelope.proxiedUrl
      ? this.sources.indexOf(envelope.proxiedUrl)
      : -1;
    this.sourceIdx = knownBadStartIdx >= 0 ? knownBadStartIdx : 0;
    this.attempt = 0;
    this.healStartAt = Date.now();
    if (!this.healContinuation) {
      this.tuneStartAt = Date.now();
      this.everPlayedThisTune = false;
    }
    this.healContinuation = false;
    this.healed = false;
    this.previewProxyTried = false;
    this.userPaused = false;
    this.usedProxyThisPlay = false;
    this.qualityReported = false;
    this.firstFrameSeen = false;
    this.preparedSeen = false;
    this.stallSeen = false;
    this.sawVideo = false;
    this.audioOnlyEmitted = false;
    this.audioOnlyRetried = false;
    this.manifestHasVideo = null;
    this.manifestHasAudio = null;
    this.lastTime = 0;
    this.lastProgressAt = Date.now();
    this.resumeAt = startAt > 0 ? startAt : 0;
    this.resumeSeekDone = false;
    this.resumeAbandoned = false;
    this.audioPref = null;
    this.audioTried.clear();
    this.codecRetriedIdx = -1;
    this.currentVideoCodec = undefined;
    this.currentAudioCodec = undefined;
    this.emit({ phase: 'connecting' });
    this.armPreviewBudgetWatchdog();
    this.openCurrent();
  }

  pause(): void {
    if (!this.video || this.video.paused) return;
    this.userPaused = true;
    void this.video.pause();
    this.emit({ phase: 'paused' });
  }

  resume(): void {
    if (!this.video || !this.video.paused) return;
    this.userPaused = false;
    this.lastProgressAt = Date.now();
    this.emit({ phase: 'playing' });
    void this.safePlay();
  }

  isPaused(): boolean {
    return !!this.video && this.video.paused && !this.video.ended;
  }

  stop(): void {
    this.stopTimers();
    this.playGen += 1;
    this.current = null;
    this.preview = false;
    this.userPaused = false;
    this.teardownPlayback();
  }

  seek(ms: number): void {
    if (!this.video || this.current?.isLive) return;
    try { this.video.currentTime = Math.max(0, ms) / 1000; } catch { /* noop */ }
  }

  restart(): void {
    if (!this.video || this.current?.isLive) return;
    try { this.video.currentTime = 0; } catch { /* noop */ }
  }

  retry(): void {
    if (!this.current) return;
    this.play(this.current);
  }

  durationMs(): number {
    if (!this.video) return 0;
    const d = this.video.duration;
    return Number.isFinite(d) && d > 0 ? Math.round(d * 1000) : 0;
  }

  audioTracks(): Array<{ index: number; label: string }> {
    return this.tracks().audio;
  }

  tracks(): { audio: TrackOption[]; text: TrackOption[] } {
    const audio = this.hls
      ? this.hls.audioTracks.map((t, i) => ({ index: i, label: labelForTrack(t.name, t.lang, `Audio ${i + 1}`) }))
      : this.nativeAudioTrackOptions();
    const text = this.hls
      ? this.hls.subtitleTracks.map((t, i) => ({ index: i, label: labelForTrack(t.name, t.lang, `Subtitle ${i + 1}`) }))
      : this.nativeTextTrackOptions();
    return { audio, text };
  }

  setAudioTrack(index: number): void {
    if (this.hls) {
      const list = this.hls.audioTracks;
      if (index >= 0 && index < list.length) this.hls.audioTrack = index;
      return;
    }
    const native = this.video ? nativeAudioTracksOf(this.video) : null;
    if (!native) return;
    for (let i = 0; i < native.length; i += 1) native[i].enabled = i === index;
  }

  setTextTrack(index: number): void {
    if (this.hls) {
      if (index >= 0 && index < this.hls.subtitleTracks.length) {
        this.hls.subtitleDisplay = true;
        this.hls.subtitleTrack = index;
      }
      return;
    }
    if (!this.video) return;
    for (let i = 0; i < this.video.textTracks.length; i += 1) {
      this.video.textTracks[i].mode = i === index ? 'showing' : 'disabled';
    }
  }

  disableSubtitles(): void {
    if (this.hls) {
      this.hls.subtitleDisplay = false;
      this.hls.subtitleTrack = -1;
      return;
    }
    if (!this.video) return;
    for (let i = 0; i < this.video.textTracks.length; i += 1) this.video.textTracks[i].mode = 'disabled';
  }

  setAspect(mode: AspectMode): void {
    this.aspect = mode;
    this.applyRect();
  }

  destroy(): void {
    this.destroyed = true;
    this.stopTimers();
    window.removeEventListener('resize', this.resizeBound);
    this.teardownPlayback();
    if (this.video) {
      this.video.removeEventListener('loadedmetadata', this.onLoadedMetadata);
      this.video.removeEventListener('loadeddata', this.onLoadedData);
      this.video.removeEventListener('timeupdate', this.onTimeUpdate);
      this.video.removeEventListener('playing', this.onPlaying);
      this.video.removeEventListener('waiting', this.onWaiting);
      this.video.removeEventListener('stalled', this.onStalled);
      this.video.removeEventListener('ended', this.onEnded);
      this.video.removeEventListener('error', this.onVideoError);
      this.video.remove();
      this.video = null;
    }
    this.current = null;
  }

  private ensureVideo(): void {
    if (this.video) return;
    const video = document.createElement('video');
    video.playsInline = true;
    video.preload = 'auto';
    video.autoplay = false;
    video.controls = false;
    video.disablePictureInPicture = true;
    video.crossOrigin = 'anonymous';
    video.setAttribute('webkit-playsinline', 'true');
    video.style.position = 'fixed';
    video.style.zIndex = '0';
    video.style.pointerEvents = 'none';
    video.style.background = '#000';
    video.style.display = 'block';
    video.style.visibility = 'visible';
    video.style.objectFit = OBJECT_FIT[this.aspect];
    video.addEventListener('loadedmetadata', this.onLoadedMetadata);
    video.addEventListener('loadeddata', this.onLoadedData);
    video.addEventListener('timeupdate', this.onTimeUpdate);
    video.addEventListener('playing', this.onPlaying);
    video.addEventListener('waiting', this.onWaiting);
    video.addEventListener('stalled', this.onStalled);
    video.addEventListener('ended', this.onEnded);
    video.addEventListener('error', this.onVideoError);
    const root = document.getElementById('root');
    if (root?.parentNode) root.parentNode.insertBefore(video, root);
    else document.body.appendChild(video);
    this.video = video;
  }

  private applyRect(): void {
    if (!this.video) return;
    const vw = Math.max(1, window.innerWidth || document.documentElement.clientWidth || this.logicalSize[0]);
    const vh = Math.max(1, window.innerHeight || document.documentElement.clientHeight || this.logicalSize[1]);
    const sx = vw / this.logicalSize[0];
    const sy = vh / this.logicalSize[1];
    this.video.style.left = `${Math.round(this.rect[0] * sx)}px`;
    this.video.style.top = `${Math.round(this.rect[1] * sy)}px`;
    this.video.style.width = `${Math.round(this.rect[2] * sx)}px`;
    this.video.style.height = `${Math.round(this.rect[3] * sy)}px`;
    this.video.style.objectFit = OBJECT_FIT[this.aspect];
  }

  private openCurrent(): void {
    if (this.destroyed || !this.current || !this.video) return;
    const url = this.sources[this.sourceIdx];
    const fmt = formatFor(url, this.current.streamFormat);
    this.usedProxyThisPlay = !!this.current.proxiedUrl && url === this.current.proxiedUrl;
    this.resetAttemptState();
    this.teardownPlayback();
    this.applyRect();
    this.perf({ event: 'open_start', tMs: 0 });
    this.openStartAt = Date.now();
    this.firstFrameSeen = false;
    this.preparedSeen = false;
    this.audioOnlyEmitted = false;
    this.clearAudioOnlyWatchdog();
    const started = Date.now();
    if (fmt === 'dash') {
      const dash = dashjs.MediaPlayer().create();
      // Bound the backward-kept buffer: dash.js's own default GC already trims stable
      // buffer, but pin it explicitly so a many-hours live channel can never accumulate
      // unbounded evicted-but-retained media in this tab (a slow OOM growth on lower-RAM
      // Android/Smart-TV browsers running the PWA would eventually crash the tab — no OS
      // freeze, but the app dies unexpectedly mid-watch). Forward buffer is untouched, so
      // real playback/adaptive-quality behavior is unaffected.
      dash.updateSettings({ streaming: { buffer: { bufferToKeep: 30, bufferTimeAtTopQuality: 30 } } });
      this.bindDash(dash);
      dash.extend('RequestModifier', () => ({
        modifyRequestHeader: (xhr: XMLHttpRequest) => {
          for (const [k, v] of Object.entries(this.current?.headers ?? {})) xhr.setRequestHeader(k, v);
          return xhr;
        },
      }), false);
      // dash.js's fetch-based loader (default when supported) goes through the request
      // interceptor instead of the XHR path above — cover both so headers land either way.
      dash.addRequestInterceptor(async (request: CommonMediaRequest) => {
        request.headers ??= {};
        Object.assign(request.headers, this.current?.headers ?? {});
        return request;
      });
      dash.initialize(this.video, url, true);
      this.perf({ event: 'open_end', syncOpenMs: Date.now() - started });
      this.armPrepareWatchdog();
      return;
    }
    if (fmt === 'hls') {
      if (Hls.isSupported()) {
        const hls = new Hls({
          capLevelToPlayerSize: true,
          // hls.js defaults `backBufferLength` to Infinity — it NEVER evicts segments
          // already played, so a live channel left running for hours (this app's core
          // use case) accumulates unbounded buffered media in this tab. Bounding it to
          // 30s behind the playhead fixes that growth with zero effect on forward
          // playback/seeking-ahead — it only discards data BEHIND currentTime that
          // normal viewing never revisits (the scrubber's rewind range is covered by
          // re-fetching from the live edge's DVR window server-side, not this buffer).
          backBufferLength: 30,
          xhrSetup: (xhr) => {
            for (const [k, v] of Object.entries(this.current?.headers ?? {})) xhr.setRequestHeader(k, v);
          },
          fetchSetup: (context, init) => {
            const headers = new Headers(init?.headers ?? {});
            for (const [k, v] of Object.entries(this.current?.headers ?? {})) headers.set(k, v);
            return new Request(context.url, { ...init, headers });
          },
        });
        this.bindHls(hls);
        hls.attachMedia(this.video);
        hls.loadSource(url);
        this.perf({ event: 'open_end', syncOpenMs: Date.now() - started });
        this.armPrepareWatchdog();
        return;
      }
      if (!isNativeHlsSupported(this.video)) {
        this.onEngineError('codec: HLS unsupported in this browser', 'codec');
        return;
      }
    }
    // Raw MPEG-TS is inconsistent in plain <video>; we still try the browser path so
    // compatible engines can play it, and classify a fast failure as codec/unsupported.
    this.video.src = url;
    this.video.load();
    this.perf({ event: 'open_end', syncOpenMs: Date.now() - started });
    this.armPrepareWatchdog();
  }

  private bindHls(hls: Hls): void {
    this.hls = hls;
    hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
      this.manifestHasAudio = data.audio;
      this.manifestHasVideo = data.video;
      const current = this.levelFor(hls.currentLevel >= 0 ? hls.currentLevel : data.firstLevel);
      this.updateCodecsFromLevel(current);
      if (this.audioPref != null && this.audioPref >= 0 && this.audioPref < hls.audioTracks.length) hls.audioTrack = this.audioPref;
      if (data.audio && !data.video) {
        if (this.current?.isLive && this.sourceIdx < this.sources.length - 1) this.onEngineError('codec: manifest has no video track', 'codec');
        else this.emit({ phase: 'audio_only' });
      }
    });
    hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
      this.updateCodecsFromLevel(this.levelFor(data.level));
    });
    hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_event, data) => {
      this.currentAudioCodec = data.audioCodec;
    });
    hls.on(Hls.Events.ERROR, (_event, data) => {
      // Any NON-fatal hls.js error (buffer stalls/nudges, seek-over-hole, etc.) is part of
      // its own recoverable gap-jump mechanism — it auto-heals these internally (nudging
      // the play position past small gaps) without needing a full player teardown+reload.
      // The previous guard here only skipped non-fatal errors that were NOT of type
      // MEDIA_ERROR — but BUFFER_STALLED_ERROR/BUFFER_NUDGE_ON_STALL are themselves typed
      // as MEDIA_ERROR even when non-fatal, so they slipped through unconditionally and
      // forced a full player reload on every single stall notification — a visible full
      // re-buffer/reseek cycle every ~2s on sources with thin live buffer margins (far more
      // disruptive than the brief stall itself). Our own stall watchdog (see
      // startWatchdog) already escalates to onEngineError if playback truly makes no
      // progress for stallTimeoutMs, so the ONLY correct signal here is data.fatal — let
      // hls.js self-heal every non-fatal error and only step in for genuinely fatal ones.
      if (!data.fatal) return;
      this.onEngineError(this.describeHlsError(data), this.classifyHlsError(data));
    });
  }

  private bindDash(dash: dashjs.MediaPlayerClass): void {
    this.dash = dash;
    // dash.js has no MANIFEST_PARSED analog with track presence, so we lean on the
    // same audio-only DOM watchdog (AUDIO_ONLY_CHECK_MS) used for HLS/raw-TS instead
    // of a manifest-level check — it already covers "audio ticking, no decoded frame".
    dash.on('error', (e: { error?: { code?: number; message?: string } }) => {
      const code = e.error?.code;
      // Manifest/segment/network-loading failures are fatal (dash.js has no automatic
      // internal recovery for these, unlike hls.js) — everything else (DRM/caption/etc)
      // we still surface so the heal ladder gets a chance rather than silently hanging.
      this.onEngineError(`dash: ${e.error?.message || 'error'}`, this.classifyDashError(code));
    });
    dash.on('playbackError', (e: { error?: unknown }) => {
      this.onEngineError(`dash: playback error ${JSON.stringify(e.error ?? '')}`, 'generic');
    });
  }

  private classifyDashError(code?: number): ErrKind {
    // dash.js Errors: 10-19 manifest/segment loading, 20s append/buffer, MEDIA_ERROR
    // codes map to browser MediaError.code (1-4) surfaced via 'playbackError' instead.
    if (code != null && code >= 10 && code < 20) return 'unreachable';
    return 'codec';
  }

  private teardownPlayback(): void {
    if (this.hls) {
      try { this.hls.destroy(); } catch { /* noop */ }
      this.hls = null;
    }
    if (this.dash) {
      try { this.dash.destroy(); } catch { /* noop */ }
      this.dash = null;
    }
    if (!this.video) return;
    try { this.video.pause(); } catch { /* noop */ }
    try { this.video.removeAttribute('src'); } catch { /* noop */ }
    try { this.video.load(); } catch { /* noop */ }
  }

  private resetAttemptState(): void {
    this.manifestHasVideo = null;
    this.manifestHasAudio = null;
    this.sawVideo = false;
    this.lastTime = 0;
    this.lastProgressAt = Date.now();
    this.resumeSeekDone = false;
    this.resumeAbandoned = false;
  }

  private armPrepareWatchdog(): void {
    this.clearPrepareWatchdog();
    this.prepareWatchdog = setTimeout(() => {
      if (this.destroyed) return;
      this.prepareWatchdog = null;
      this.perf({ event: 'watchdog_fired', reason: 'prepare timeout' });
      this.onEngineError('prepare timeout: no prepared/progress/error', 'connection');
    }, this.policy.prepareTimeoutMs);
  }

  private clearPrepareWatchdog(): void {
    if (this.prepareWatchdog) {
      clearTimeout(this.prepareWatchdog);
      this.prepareWatchdog = null;
    }
  }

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
    if (this.previewBudgetWatchdog) {
      clearTimeout(this.previewBudgetWatchdog);
      this.previewBudgetWatchdog = null;
    }
  }

  /** Arm once real playback progress is confirmed (see markFirstFrame): after
   *  AUDIO_ONLY_CHECK_MS, if no frame has ever actually decoded (sawVideo still false)
   *  despite currentTime advancing, this is audio playing over a black/absent video.
   *  This is a genuinely NON-fatal condition from hls.js's own point of view (video
   *  fragment load failures are silently swallowed as non-fatal — see the ERROR
   *  handler above), so nothing else in the engine ever retries it: LIVE/VOD reach a
   *  working A/V negotiation eventually only because their heal ladder keeps cycling
   *  the connection for OTHER (fatal/stall) reasons, giving repeated free chances at a
   *  fresh connection; PREVIEW's intentionally single-shot policy (runsHealLadder:
   *  false — see playbackPolicy.ts) never gets that free retry, so a source that
   *  happens to negotiate audio-only on its FIRST connection attempt is stuck that
   *  way forever with no visible explanation. Give every mode exactly ONE bounded
   *  fresh reconnect of the SAME source (a new HLS session to the same URL often
   *  succeeds where the first one didn't — CDN/edge variance) before settling into
   *  the honest audio_only phase. */
  private armAudioOnlyWatchdog(): void {
    this.clearAudioOnlyWatchdog();
    if (this.audioOnlyEmitted) return;
    this.audioOnlyWatchdog = setTimeout(() => {
      this.audioOnlyWatchdog = null;
      if (this.destroyed || this.audioOnlyEmitted || this.sawVideo) return;
      if (!this.audioOnlyRetried) {
        this.audioOnlyRetried = true;
        this.perf({ event: 'watchdog_fired', reason: 'audio-only: retrying connection once' });
        this.emit({ phase: 'reconnecting', attempt: this.attempt + 1, healStage: 'mirror' });
        this.stepOpen();
        return;
      }
      this.audioOnlyEmitted = true;
      this.perf({ event: 'watchdog_fired', reason: 'audio-only: no decoded video frame' });
      this.emit({ phase: 'audio_only' });
    }, AUDIO_ONLY_CHECK_MS);
  }

  private clearAudioOnlyWatchdog(): void {
    if (this.audioOnlyWatchdog) {
      clearTimeout(this.audioOnlyWatchdog);
      this.audioOnlyWatchdog = null;
    }
  }

  private clearResumeFallbackWatchdog(): void {
    if (this.resumeFallbackWatchdog) {
      clearTimeout(this.resumeFallbackWatchdog);
      this.resumeFallbackWatchdog = null;
    }
  }

  private armResumeFallbackWatchdog(): void {
    this.clearResumeFallbackWatchdog();
    this.resumeFallbackWatchdog = setTimeout(() => {
      this.resumeFallbackWatchdog = null;
      if (this.destroyed || this.resumeAt === 0 || this.resumeAbandoned) return;
      const landed = this.resumeSeekDone && this.lastTime >= this.resumeAt - 5000;
      if (landed) return; // seek landed fine; normal path already emits 'playing'
      const progressing = Date.now() - this.lastProgressAt <= 4000;
      if (progressing) {
        // Video is genuinely decoding/advancing but never reached the resume target
        // (the seek was silently ignored/clamped by the browser) — stop blocking the
        // UI on a condition that will never become true.
        this.perf({ event: 'watchdog_fired', reason: 'resume seek did not land; playback progressing from elsewhere' });
        this.resumeAbandoned = true;
        this.emitPlaying();
      } else {
        // Not progressing yet either — give it a little more time before giving up.
        this.armResumeFallbackWatchdog();
      }
    }, RESUME_SEEK_FALLBACK_MS);
  }

  private onPrepared(): void {
    if (this.destroyed || !this.video || !this.current) return;
    this.clearPrepareWatchdog();
    this.clearPreviewBudgetWatchdog();
    if (!this.preparedSeen) {
      this.preparedSeen = true;
      this.perf({ event: 'prepared' });
    }
    if (this.manifestHasVideo === false && this.manifestHasAudio) return;
    if (this.resumeAt > 0 && !this.current?.isLive) {
      this.emit({ phase: 'buffering' });
      try {
        this.video.currentTime = this.resumeAt / 1000;
        this.resumeSeekDone = true;
      } catch { /* noop */ }
      this.armResumeFallbackWatchdog();
    } else {
      this.emit({ phase: 'playing' });
    }
    if (this.policy.monitorsStallAfterPrepared) this.startWatchdog();
    void this.safePlay();
  }

  private startWatchdog(): void {
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = setInterval(() => {
      if (this.destroyed || this.userPaused || !this.video) return;
      if (this.resumeAt > 0 && !this.resumeAbandoned && !this.resumeSeekDone) return;
      if (Date.now() - this.lastProgressAt <= this.policy.stallTimeoutMs) return;
      this.stallSeen = true;
      if (this.watchdog) {
        clearInterval(this.watchdog);
        this.watchdog = null;
      }
      this.perf({ event: 'watchdog_fired', reason: 'stall watchdog' });
      this.onEngineError('stall: no playtime progress', 'generic');
    }, WATCHDOG_TICK_MS);
  }

  private async safePlay(): Promise<void> {
    if (!this.video) return;
    try {
      await this.video.play();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.onEngineError(`play: ${msg}`);
    }
  }

  private onEngineError(raw: string, forcedKind?: ErrKind): void {
    if (this.destroyed || !this.current) return;
    this.clearPrepareWatchdog();
    const kind = forcedKind ?? this.classifyGenericError(raw);

    // GIVE-UP CEILING — checked FIRST, before any recovery branch below (mirror/
    // cross-source/codec-failover/chain-retry/healSource-refresh). This must not live
    // only inside fail()'s neverDeadEndsOnFailure branch (where it used to be the ONLY
    // place it was checked): the healSource() branch further down calls play(fresh) on
    // success, which resets `healed`/`attempt`/`sourceIdx` and restarts a WHOLE fresh
    // heal sub-cycle (mirror → cross_source → codec → chain-retry) without ever
    // reaching fail() again — so as long as the provider's refresh endpoint keeps
    // handing back a "new" (but equally dead) URL, the old check never fired and this
    // could spin past neverPlayedGiveUpMs indefinitely (confirmed live on a 24h-loop
    // channel whose upstream was down: cycled through 2+ healSource refreshes over
    // 70+s with no give-up). tuneStartAt is NOT reset by any of these sub-cycles (see
    // play()'s `!healContinuation` guard), so it remains the correct anchor no matter
    // which recovery path is taken.
    if (this.policy.neverPlayedGiveUpMs != null && !this.everPlayedThisTune
      && Date.now() - this.tuneStartAt > this.policy.neverPlayedGiveUpMs) {
      this.stopTimers();
      this.teardownPlayback();
      this.reportQuality(false, 'timeout');
      this.emit({ phase: 'error', errorCode: 'timeout', detail: raw });
      return;
    }

    // Latch: a non-proxied hop just failed with a network/reachability class of error
    // (e.g. invalid upstream cert on the raw IPTV origin) — that's not transient, it will
    // fail identically on every future attempt this session. Remember it so any later
    // play() (including the fresh envelope handed back by healSource()) starts straight at
    // the proxied source instead of re-walking doomed hops.
    if ((kind === 'connection' || kind === 'unreachable') && this.current
      && this.sources[this.sourceIdx] !== this.current.proxiedUrl) {
      this.directKnownBad = true;
    }

    if (!this.policy.runsHealLadder) {
      const proxyUrl = this.current?.proxiedUrl;
      if (proxyUrl && !this.previewProxyTried && this.sources[this.sourceIdx] !== proxyUrl) {
        const pi = this.sources.indexOf(proxyUrl);
        if (pi >= 0) {
          this.previewProxyTried = true;
          this.sourceIdx = pi;
          this.emit({ phase: 'connecting' });
          this.stepOpen();
          return;
        }
      }
      this.fail(kind, raw);
      return;
    }

    if (Date.now() - this.healStartAt > HEAL_BUDGET_MS) {
      this.fail(kind, raw);
      return;
    }

    if (kind === 'codec' && this.sourceIdx !== this.codecRetriedIdx) {
      this.codecRetriedIdx = this.sourceIdx;
      this.emit({ phase: 'reconnecting', attempt: this.attempt + 1, healStage: 'codec' });
      this.stepOpen();
      return;
    }

    if (this.sourceIdx < this.sources.length - 1) {
      const stage: HealStage = kind === 'codec'
        ? 'codec'
        : this.sourceIdx === 0 ? 'mirror' : 'cross_source';
      this.sourceIdx += 1;
      this.emit({ phase: 'reconnecting', attempt: this.attempt + 1, healStage: stage });
      this.stepOpen();
      return;
    }

    if (kind === 'codec' && this.tryAudioFailover()) return;

    if (this.attempt < CHAIN_RETRIES && kind !== 'codec' && kind !== 'forbidden') {
      const rawDelay = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)];
      const delay = this.policy.backoffCapMs != null ? Math.min(rawDelay, this.policy.backoffCapMs) : rawDelay;
      this.attempt += 1;
      // Resume from the proxied URL (if this envelope has one), NOT sourceIdx 0. We only
      // land in this "whole chain retry" branch after every source index — including the
      // direct one — has already failed once this heal cycle. For a mixed-content/CORS
      // source, the direct hop's failure (invalid upstream cert, blocked origin, etc.) is
      // NOT transient — it will fail identically every time. Blindly resetting to 0 means
      // EVERY reconnect cycle re-wastes 1-2 guaranteed-fail hops (each a real network round
      // trip) before limping back to the one source (the proxy) that actually works —
      // which is exactly what made live playback look like it "stops constantly": each
      // brief stall/backoff cycle paid that tax again. Same recovery pattern `fail()`'s
      // neverDeadEndsOnFailure branch already uses (see below) — keep them consistent.
      const pidx = this.current?.proxiedUrl ? this.sources.indexOf(this.current.proxiedUrl) : -1;
      this.sourceIdx = pidx >= 0 ? pidx : 0;
      this.codecRetriedIdx = -1;
      this.emit({ phase: 'reconnecting', attempt: this.attempt, healStage: 'retry' });
      this.stopTimers();
      this.retryTimer = setTimeout(() => this.openCurrent(), delay);
      return;
    }

    if ((kind === 'unreachable' || kind === 'connection') && this.cb.healSource && this.current && !this.healed) {
      const gen = this.playGen;
      const env = this.current;
      this.healed = true;
      this.emit({ phase: 'reconnecting', healStage: 'refreshing' });
      this.stopTimers();
      void this.cb.healSource(env).then((fresh) => {
        if (this.destroyed || gen !== this.playGen) return;
        if (fresh) {
          this.healStartAt = Date.now();
          this.healContinuation = true;
          this.play(fresh);
        } else {
          this.fail(kind, raw);
        }
      }).catch(() => {
        if (!this.destroyed && gen === this.playGen) this.fail(kind, raw);
      });
      return;
    }

    this.fail(kind, raw);
  }

  private tryAudioFailover(): boolean {
    if (!this.policy.triesAudioFailover || !this.sawVideo) return false;
    const tracks = this.tracks().audio.map((t) => t.index);
    const current = this.currentAudioTrackIndex();
    const next = tracks.find((i) => i !== current && !this.audioTried.has(i));
    if (next == null) return false;
    this.audioTried.add(next);
    this.audioPref = next;
    // Reopen the SAME source (not sourceIdx 0): sawVideo is only true once a source has
    // already decoded frames, so this.sourceIdx is already a proven-working hop — jumping
    // back to 0 would re-point at the (possibly cert-broken/CORS-blocked) direct source for
    // no reason, same class of bug as the chain-retry reset above.
    this.codecRetriedIdx = -1;
    this.emit({ phase: 'reconnecting', healStage: 'codec' });
    this.stepOpen(120);
    return true;
  }

  private currentAudioTrackIndex(): number {
    if (this.hls) return this.hls.audioTrack;
    const native = this.video ? nativeAudioTracksOf(this.video) : null;
    if (!native) return -1;
    for (let i = 0; i < native.length; i += 1) {
      if (native[i].enabled) return i;
    }
    return -1;
  }

  private fail(kind: ErrKind, detail: string): void {
    this.stopTimers();
    this.teardownPlayback();
    let code: PlayerErrorCode = kind;
    if ((kind === 'unreachable' || kind === 'connection') && this.current?.isLive) code = 'offline';
    this.reportQuality(false, code);
    // A LIVE channel this browser genuinely can't DECODE (e.g. an HEVC-only feed with no
    // browser-playable rendition) isn't a dead channel — a phone almost always decodes more
    // formats. avplay.ts already turns this into a one-gesture phone handoff instead of a
    // dead-end error; BrowserVideoPlayer was missing the same branch entirely, so a codec
    // failure here fell through to neverDeadEndsOnFailure and just spun on "Reconnecting…"
    // forever, pointlessly re-trying a stream this engine can never play. Gated to a real
    // big-screen device: on a phone/tablet itself, "scan this with your phone" makes no
    // sense — those keep the normal reconnect/error path.
    if (code === 'codec' && this.policy.offersPhoneHandoffOnCodecFail && canHandOffToPhone()) {
      this.emit({ phase: 'phone_only', detail });
      return;
    }
    if (this.policy.neverDeadEndsOnFailure && code !== 'forbidden') {
      // NOTE: the "never played a frame past neverPlayedGiveUpMs" ceiling used to be
      // checked ONLY here — moved to the TOP of onEngineError (see the comment there)
      // because this fail()-internal check was unreachable whenever the healSource()
      // refresh branch kept succeeding (it calls play(fresh) directly, never fail()).
      this.attempt = 0;
      this.healed = false;
      this.healStartAt = Date.now();
      const pidx = this.current?.proxiedUrl ? this.sources.indexOf(this.current.proxiedUrl) : -1;
      this.sourceIdx = pidx >= 0 ? pidx : 0;
      this.emit({ phase: 'reconnecting', healStage: 'retry', detail });
      this.retryTimer = setTimeout(() => {
        if (!this.destroyed) this.openCurrent();
      }, this.policy.liveRecoverBackoffMs);
      return;
    }
    this.emit({ phase: 'error', errorCode: code, detail });
  }

  private stepOpen(delay = 220): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      if (!this.destroyed) this.openCurrent();
    }, delay);
  }

  private stopTimers(): void {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.watchdog) {
      clearInterval(this.watchdog);
      this.watchdog = null;
    }
    this.clearPrepareWatchdog();
    this.clearPreviewBudgetWatchdog();
    this.clearAudioOnlyWatchdog();
    this.clearResumeFallbackWatchdog();
  }

  private levelFor(index: number): Level | null {
    if (!this.hls || index < 0 || index >= this.hls.levels.length) return null;
    return this.hls.levels[index] ?? null;
  }

  private updateCodecsFromLevel(level: Level | null): void {
    if (!level) return;
    this.currentVideoCodec = level.videoCodec;
    this.currentAudioCodec = level.audioCodec;
    if (level.height > 0) this.sawVideo = true;
  }

  private describeHlsError(data: ErrorData): string {
    const status = data.response?.code;
    const base = `${data.type}:${data.details}`;
    if (status) return `${base}:${status}`;
    if (data.reason) return `${base}:${data.reason}`;
    return base;
  }

  private classifyHlsError(data: ErrorData): ErrKind {
    const fromStatus = codeFromResponse(data.response?.code);
    if (fromStatus) return fromStatus;
    if (data.details === ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR
      || data.details === ErrorDetails.BUFFER_ADD_CODEC_ERROR
      || data.details === ErrorDetails.BUFFER_INCOMPATIBLE_CODECS_ERROR
      || data.details === ErrorDetails.FRAG_PARSING_ERROR
      || data.details === ErrorDetails.MANIFEST_PARSING_ERROR
      || data.type === ErrorTypes.MUX_ERROR
      || data.type === ErrorTypes.KEY_SYSTEM_ERROR
      || data.type === ErrorTypes.MEDIA_ERROR) {
      return 'codec';
    }
    if (data.details === ErrorDetails.MANIFEST_LOAD_TIMEOUT
      || data.details === ErrorDetails.LEVEL_LOAD_TIMEOUT
      || data.details === ErrorDetails.FRAG_LOAD_TIMEOUT
      || data.details === ErrorDetails.KEY_LOAD_TIMEOUT
      || data.details === ErrorDetails.AUDIO_TRACK_LOAD_TIMEOUT
      || data.details === ErrorDetails.SUBTITLE_TRACK_LOAD_TIMEOUT) {
      return 'connection';
    }
    if (data.type === ErrorTypes.NETWORK_ERROR) return 'connection';
    return 'generic';
  }

  private classifyGenericError(raw: string): ErrKind {
    const m = raw.toUpperCase();
    if (m.includes('403') || m.includes('401') || m.includes('FORBIDDEN') || m.includes('UNAUTHOR')) return 'forbidden';
    if (m.includes('404') || m.includes('410') || m.includes('NOT_FOUND') || m.includes('UNREACHABLE')) return 'unreachable';
    if (m.includes('CODEC') || m.includes('DECODE') || m.includes('SRC_NOT_SUPPORTED') || m.includes('NOTSUPPORTED')) return 'codec';
    if (m.includes('NETWORK') || m.includes('TIMEOUT') || m.includes('STALL') || m.includes('CONNECT')) return 'connection';
    return 'generic';
  }

  private reportQuality(played: boolean, errorClass?: string): void {
    if (this.qualityReported || !this.policy.reportsQuality || !this.current) return;
    // Mesma assimetria do avplay: o preview reporta sucesso, nunca falha — seu
    // orçamento apertado condenaria canais lentos-mas-bons, e o veredito é
    // cross-user. Ver playbackPolicy.ts `reportsFailureQuality`.
    if (!played && !this.policy.reportsFailureQuality) return;
    this.qualityReported = true;
    const q: PlayQuality = {
      played,
      usedProxy: this.usedProxyThisPlay,
      usedHevcFailover: codecLooksHevc(this.currentVideoCodec),
      stalled: this.stallSeen || undefined,
      errorClass: played ? undefined : errorClass,
    };
    if (played && this.video) {
      if (this.video.videoHeight > 0) q.resolutionH = this.video.videoHeight;
      if (this.currentVideoCodec) q.videoCodec = this.currentVideoCodec;
      if (this.currentAudioCodec) q.audioCodec = this.currentAudioCodec;
    }
    try { this.cb.onQuality?.(this.current, q); } catch { /* noop */ }
  }

  private nativeAudioTrackOptions(): TrackOption[] {
    const native = this.video ? nativeAudioTracksOf(this.video) : null;
    if (!native) return [];
    const out: TrackOption[] = [];
    for (let i = 0; i < native.length; i += 1) {
      out.push({ index: i, label: labelForTrack(native[i].label, native[i].language, `Audio ${i + 1}`) });
    }
    return out;
  }

  private nativeTextTrackOptions(): TrackOption[] {
    if (!this.video) return [];
    const out: TrackOption[] = [];
    for (let i = 0; i < this.video.textTracks.length; i += 1) {
      const track = this.video.textTracks[i];
      out.push({ index: i, label: labelForTrack(track.label, track.language, `Subtitle ${i + 1}`) });
    }
    return out;
  }

  private markFirstFrame(): void {
    if (this.firstFrameSeen) return;
    this.firstFrameSeen = true;
    this.everPlayedThisTune = true;
    this.perf({ event: 'first_frame' });
    this.reportQuality(true);
    this.armAudioOnlyWatchdog();
  }

  private perf(p: { event: PlayerPerf['event']; tMs?: number; syncOpenMs?: number; reason?: string }): void {
    try {
      this.cb.onPerf?.({
        event: p.event,
        channelId: this.current?.id,
        tMs: p.tMs ?? (this.openStartAt ? Date.now() - this.openStartAt : 0),
        syncOpenMs: p.syncOpenMs,
        preview: this.preview,
        reason: p.reason,
      });
    } catch { /* noop */ }
  }

  private emit(s: PlayerStatus): void {
    try { this.cb.onStatus?.(s); } catch { /* noop */ }
  }

  private onLoadedMetadata = (): void => {
    if (!this.video) return;
    if (this.video.videoHeight > 0) this.sawVideo = true;
    this.onPrepared();
  };

  private onLoadedData = (): void => {
    if (this.video?.videoHeight && this.video.videoHeight > 0) this.sawVideo = true;
    this.markFirstFrame();
  };

  private emitPlaying(): void {
    // Once the audio-only watchdog has fired, every subsequent tick (timeupdate fires
    // several times/sec) must NOT clobber it back to 'playing' — the phase needs to stay
    // sticky at 'audio_only' for the UI to reflect reality instead of flapping back to
    // a normal "playing" state a few ms after the one-shot audio_only emit.
    this.emit({ phase: this.audioOnlyEmitted ? 'audio_only' : 'playing' });
  }

  private onTimeUpdate = (): void => {
    if (!this.video) return;
    const ms = Math.round(this.video.currentTime * 1000);
    if (ms !== this.lastTime) {
      this.lastTime = ms;
      this.lastProgressAt = Date.now();
      this.clearPrepareWatchdog();
      this.clearPreviewBudgetWatchdog();
      if (this.video.videoHeight > 0) this.sawVideo = true;
      if (this.resumeAt === 0 || this.resumeAbandoned || (this.resumeSeekDone && ms >= this.resumeAt - 5000)) this.emitPlaying();
      this.markFirstFrame();
      if (this.attempt > 0 || this.codecRetriedIdx >= 0) {
        // Reset the backoff/attempt counters on real progress (so a later hiccup gets a
        // fresh, short backoff instead of an ever-growing one) — but deliberately do NOT
        // reset sourceIdx to 0 here. This index is whatever source is CURRENTLY playing
        // successfully (often the proxied one, after the direct/alt hops were proven
        // unreachable). Resetting it to 0 on every successful tick silently re-armed the
        // "try the doomed direct source again" bomb for the very next stall — since a
        // live single-segment HLS manifest hiccups often, this alone reproduced the
        // "playback stops constantly" symptom regardless of the ladder/chain-retry fixes
        // above, because it undid their effect a few seconds after each recovery.
        this.attempt = 0;
        this.codecRetriedIdx = -1;
      }
      this.healStartAt = Date.now();
    }
    try { this.cb.onTimeUpdate?.(ms); } catch { /* noop */ }
  };

  private onPlaying = (): void => {
    if (!this.current) return;
    this.lastProgressAt = Date.now();
    if (this.resumeAt > 0 && !this.resumeAbandoned && this.lastTime < this.resumeAt - 5000) this.emit({ phase: 'buffering' });
    else this.emitPlaying();
    this.markFirstFrame();
  };

  private onWaiting = (): void => {
    if (!this.userPaused) this.emit({ phase: 'buffering' });
  };

  private onStalled = (): void => {
    this.stallSeen = true;
  };

  private onEnded = (): void => {
    if (!this.current) return;
    if (this.current?.isLive) this.onEngineError('live stream ended (connection dropped)', 'connection');
    else this.cb.onEnded?.();
  };

  private onVideoError = (): void => {
    if (!this.video) return;
    const err = this.video.error;
    if (!err) {
      this.onEngineError('video error');
      return;
    }
    if (err.code === MediaError.MEDIA_ERR_NETWORK) {
      const kind: ErrKind = navigator.onLine === false ? 'connection' : 'connection';
      this.onEngineError(`network:${err.message || 'media error'}`, kind);
      return;
    }
    if (err.code === MediaError.MEDIA_ERR_DECODE) {
      this.onEngineError(`decode:${err.message || 'media decode error'}`, 'codec');
      return;
    }
    if (err.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
      this.onEngineError(`src_not_supported:${err.message || 'source not supported'}`, 'codec');
      return;
    }
    this.onEngineError(err.message || 'video error');
  };
}
