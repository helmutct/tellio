/**
 * TvPlayer — the platform-NEUTRAL player contract.
 *
 * The UI (App / PlayerScreen) talks only to this interface, never to a concrete engine.
 * `AvplayPlayer` (Samsung Tizen `webapis.avplay`) is the implementation today; a
 * `BrowserVideoPlayer` (HTML5 `<video>` + hls.js — for LG webOS, Fire TV web, and the
 * PWA) or an Android/ExoPlayer bridge implement the SAME contract and drop in via the
 * `createPlayer()` factory. Keeping these types here (not in avplay.ts) is what makes the
 * codebase multi-platform: a webOS adapter must not import the Tizen engine to get them.
 */

import type { MediaEnvelope } from '../lib/types';

export interface TrackOption { index: number; label: string; selected?: boolean }

/** Terminal, user-facing failure class (what the error card explains). */
export type PlayerErrorCode = 'codec' | 'offline' | 'forbidden' | 'unreachable' | 'connection' | 'timeout' | 'generic';

export type PlayerPhase =
  | 'connecting' | 'buffering' | 'playing' | 'paused' | 'reconnecting' | 'error' | 'audio_only'
  // This device's decoder fundamentally can't play this channel (a vertical/phone stream) →
  // the UI shows a one-gesture "watch it on your phone" handoff instead of a doomed tune.
  | 'phone_only';

/** What the player is doing WHILE reconnecting — lets the UI explain the heal honestly. */
export type HealStage = 'retry' | 'mirror' | 'codec' | 'cross_source' | 'refreshing';

export interface PlayerStatus {
  phase: PlayerPhase;
  paused?: boolean;            // o usuário pausou, mesmo durante 'buffering'; ausente = deduzir da fase
  attempt?: number;            // 1-based, for 'reconnecting'
  healStage?: HealStage;       // for 'reconnecting' — what's being tried now
  errorCode?: PlayerErrorCode; // for 'error'
  advisory?: 'hevc';           // non-fatal: video may not render on this TV
  detail?: string;             // raw text, for logs only — never shown to users
  retryOnTv?: boolean;         // 'phone_only' from a crasher mark — offer "Try on TV anyway"
}

/** A real-playback quality verdict — the player MEASURED these while decoding (free
 *  byproduct, no probing). Reported once per play; App syncs it to the quality store. */
export interface PlayQuality {
  played: boolean;
  resolutionH?: number;
  videoCodec?: string;
  audioCodec?: string;
  usedProxy?: boolean;
  usedHevcFailover?: boolean;
  stalled?: boolean;
  errorClass?: string;
  /** Índice (base 0) do candidato da cadeia que efetivamente tocou — 0 = acertou
   *  de primeira, 1+ = pagou um timeout por candidato errado antes (até 15 s cada
   *  no Tizen, até 20 s no Android). É a métrica de "quantos palpites até
   *  acertar", que `usedProxy` sozinho não distingue. Ausente quando o motor não
   *  informa; NUNCA 0 por default (0 significa a melhor notícia possível). */
  feedIdx?: number;
  /** Tempo até o primeiro quadro, em ms desde o `open()` desta sintonia.
   *  Presente só quando houve primeiro quadro E o motor mede (o Tizen mede; o
   *  `androidExo` ainda não emite perf). Puramente observacional. */
  ttffMs?: number;
}

/** Performance/timing event — emitted by the engine (real AND mock) so the dev
 *  harness, the on-device perf HUD, and the learned-preview store all read ONE
 *  source of truth. Purely observational; never affects playback. */
export interface PlayerPerf {
  event: 'open_start' | 'open_end' | 'prepared' | 'first_frame' | 'watchdog_fired' | 'preview_skipped';
  channelId?: string;
  /** ms since open() was issued for this play (time-to-first-frame at 'first_frame'). */
  tMs: number;
  /** How long the synchronous native open() blocked the JS thread (at 'open_end'). */
  syncOpenMs?: number;
  preview?: boolean;
  reason?: string;
}

export interface PlayerCallbacks {
  onStatus?: (s: PlayerStatus) => void;
  onTimeUpdate?: (currentMs: number) => void;
  onEnded?: () => void;
  /** Rung 5 of the heal ladder: when a feed looks rotted (URLs rotate on IPTV),
   *  ask App to refresh JUST this source and hand back a fresh envelope for the
   *  SAME media. Return null if it can't be healed → the player terminates. */
  healSource?: (env: MediaEnvelope) => Promise<MediaEnvelope | null>;
  /** Real-playback quality verdict (once per play) — App forwards it to the quality
   *  store. Never affects playback; purely observational telemetry. */
  onQuality?: (env: MediaEnvelope, q: PlayQuality) => void;
  /** Timing events (open latency, time-to-first-frame, watchdog fires). Off the
   *  UI-status channel — read by the dev harness + on-device perf HUD. */
  onPerf?: (p: PlayerPerf) => void;
}

/** The contract every per-platform player engine implements. */
export interface TvPlayer {
  /** Provision the video surface (full-screen by default). */
  mount(width?: number, height?: number): void;
  /** Reposition/resize the video plane live (windowed preview ↔ full-screen). */
  setDisplayRect(x: number, y: number, w: number, h: number): void;
  /** Play a media envelope; optional resume position, display rect, and preview flag. */
  play(envelope: MediaEnvelope, startAt?: number, rect?: [number, number, number, number], preview?: boolean): void;
  pause(): void;
  resume(): void;
  isPaused(): boolean;
  /** Leave playback but keep the instance REUSABLE (unlike destroy). Cancels any
   *  in-flight reconnect/heal ladder so it can't keep firing blocking native opens
   *  against a screen the user already left. Called on exit-from-player. */
  stop(): void;
  seek(ms: number): void;
  restart(): void;
  retry(): void;
  durationMs(): number;
  audioTracks(): Array<{ index: number; label: string }>;
  tracks(): { audio: TrackOption[]; text: TrackOption[] };
  setAudioTrack(index: number): void;
  setTextTrack(index: number): void;
  disableSubtitles(): void;
  /** Picture aspect inside the display rect: fit (letterbox — the default, never
   *  stretches), fill (stretch to the rect), zoom (crop to fill). User-toggled. */
  setAspect(mode: AspectMode): void;
  destroy(): void;
}

export type AspectMode = 'fit' | 'fill' | 'zoom';
