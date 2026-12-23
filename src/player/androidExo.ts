/**
 * AndroidExoPlayer — bridges the platform-neutral `TvPlayer` contract to the
 * native `ExoPlayerNative` Capacitor plugin (Kotlin, `android/.../ExoPlayerPlugin.kt`).
 *
 * Picked by `createPlayer.ts` whenever the app runs inside the Capacitor
 * Android shell (Android TV / Google TV / phones). ExoPlayer runs OUTSIDE the
 * WebView's Chromium network sandbox, so it fetches streams directly from
 * their origin — no CORS/mixed-content block, no bunny.net relay cost — the
 * same reason `AvplayPlayer` is free on Tizen. This class is intentionally
 * thin: all real media logic lives in the native plugin; this just adapts
 * shapes (envelope → plugin args, plugin events → PlayerStatus).
 */

import { registerPlugin } from '@capacitor/core';
import type { MediaEnvelope } from '../lib/types';
import type {
  TrackOption, PlayerCallbacks, TvPlayer, AspectMode, PlayerStatus,
} from './TvPlayer';
import { getLocale } from '../lib/i18n';
import { canHandOffToPhone } from '../webShell/deviceClass';
import { pickPolicy, type PlaybackPolicy } from './playbackPolicy';
import { qualityFromAndroidPlay } from './androidQuality';
import { tentarOutroEndereco } from './outroEndereco';

const LOGICAL_W = 1920;
const LOGICAL_H = 1080;

interface ExoPlayerNativePlugin {
  mount(): Promise<void>;
  setDisplayRect(opts: { x: number; y: number; w: number; h: number }): Promise<void>;
  play(opts: { src: string; startAtMs: number; live: boolean; headers?: Record<string, string> }): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  isPaused(): Promise<{ paused: boolean }>;
  stop(): Promise<void>;
  restart(): Promise<void>;
  retry(): Promise<void>;
  seek(opts: { ms: number }): Promise<void>;
  durationMs(): Promise<{ durationMs: number }>;
  destroy(): Promise<void>;
  tracks(): Promise<{ audio: TrackOption[]; text: TrackOption[] }>;
  setAudioTrack(opts: { index: number }): Promise<void>;
  setTextTrack(opts: { index: number }): Promise<void>;
  disableSubtitles(): Promise<void>;
  setAspect(opts: { mode: AspectMode }): Promise<void>;
  addListener(
    eventName: 'status' | 'timeUpdate' | 'ended' | 'tracksChanged',
    cb: (data: Record<string, unknown>) => void,
  ): Promise<{ remove: () => void }>;
}

const ExoPlayerNative = registerPlugin<ExoPlayerNativePlugin>('ExoPlayerNative');

/** True only inside the Capacitor Android shell — absent on plain web/PWA
 *  and on Tizen, so `createPlayer.ts`'s factory order stays unambiguous. */
export function hasAndroidNativePlayer(): boolean {
  try {
    const cap = (window as unknown as { Capacitor?: { getPlatform?: () => string; isNativePlatform?: () => boolean } }).Capacitor;
    return !!cap?.isNativePlatform?.() && cap.getPlatform?.() === 'android';
  } catch {
    return false;
  }
}

/** O arquivo traz só a sigla do idioma ("por"); a pessoa lê "português". */
function comNome(t: TrackOption & { lang?: string }, i: number): TrackOption {
  let nome = t.label;
  if (!nome && t.lang && t.lang !== 'und') {
    try { nome = new Intl.DisplayNames([getLocale()], { type: 'language' }).of(t.lang) ?? t.lang; } catch { nome = t.lang; }
  }
  return { index: t.index, label: nome ? nome[0].toUpperCase() + nome.slice(1) : `${i + 1}`, selected: t.selected };
}

export class AndroidExoPlayer implements TvPlayer {
  private cb: PlayerCallbacks;
  private mounted = false;
  private paused = false;
  private removers: Array<() => void> = [];
  private lastAudioTracks: TrackOption[] = [];
  private lastTextTracks: TrackOption[] = [];
  // Fallback chain (src → altUrls → proxiedUrl). Unlike AvplayPlayer/BrowserVideoPlayer,
  // ExoPlayer has no built-in retry-to-a-different-URL — a genuinely broken direct feed
  // (transient DNS/timeout, or a source ExoPlayer can't handle despite the platform=android
  // hint telling the server not to force the relay) would otherwise just keep failing on
  // manual retry. This gives Android the same one-shot safety net Tizen/web already have,
  // WITHOUT making the proxy the default first try — it's only ever reached on a real error.
  private sources: string[] = [];
  private sourceIdx = 0;
  private lastHeaders?: Record<string, string>;
  private lastStartAt = 0;
  private escalating = false;
  // ⚠️ O MODO PREVIEW CHEGAVA E ERA DESCARTADO. `App.tsx` passa um 4º argumento
  // `preview` para `play()`, e esta assinatura tinha só 3 — o JS ignora extras
  // em silêncio, então nada errava e a diferença passou meses despercebida.
  // Consequência medida: um glance num canal morto percorria a cadeia inteira
  // (3 candidatos × 15 s de connectTimeout, ou 20 s de buffering watchdog cada)
  // — até 45-60 s, contra os 4.200 ms de orçamento total do Tizen. E o usuário
  // nem pediu para assistir: o preview dispara por PARAR 2 s num canal.
  private policy: PlaybackPolicy = pickPolicy(false, false);
  private budgetWatchdog: ReturnType<typeof setTimeout> | null = null;
  // Telemetria por sintonia. Sem isto o Android tocava e o servidor não sabia:
  // nem o tempo, nem que o feed funcionou (e é `usedProxy` que promove o feed
  // provado para todos os aparelhos). Uma vez por sintonia, como Tizen/web.
  private openStartAt = 0;
  private firstFrameAt?: number;
  private qualityReported = false;
  private lastEnv?: MediaEnvelope;

  constructor(callbacks: PlayerCallbacks = {}) {
    this.cb = callbacks;
    void this.wireEvents();
  }

  private async wireEvents() {
    const statusSub = await ExoPlayerNative.addListener('status', (data) => {
      const phase = data.phase as PlayerStatus['phase'] | undefined;
      if (!phase) return;
      this.paused = (data.paused as boolean | undefined) ?? phase === 'paused';
      if (phase === 'error' && tentarOutroEndereco({
        aoVivo: !!this.lastEnv?.isLive,
        jaTocou: this.firstFrameAt !== undefined,
        indice: this.sourceIdx,
        total: this.sources.length,
        trocando: this.escalating,
      })) {
        // A candidate failed and there's an untried fallback left in the chain
        // (an altUrl or, last resort, the bunny.net proxy) — step to it instead
        // of surfacing the error, mirroring Tizen/web's heal ladder (simplified:
        // one linear pass, no reconnect/quality-stepping sophistication).
        this.sourceIdx += 1;
        this.escalating = true;
        this.cb.onStatus?.({ phase: 'connecting' });
        void ExoPlayerNative.play({
          src: this.sources[this.sourceIdx],
          startAtMs: Math.max(0, this.lastStartAt),
          live: !!this.lastEnv?.isLive,
          headers: this.lastHeaders,
        }).finally(() => { this.escalating = false; });
        return;
      }
      if (phase === 'playing' && this.firstFrameAt === undefined) {
        this.firstFrameAt = Date.now();
        this.clearBudget();
        this.reportQuality(true);
      }
      const errorCode = data.errorCode as PlayerStatus['errorCode'] | undefined;
      // The fallback chain (direct → altUrls → proxy, above) is exhausted AND
      // this is a genuine DECODE failure (`ERROR_CODE_DECODER_INIT_FAILED`/
      // `_DECODING_FORMAT_UNSUPPORTED` in the native plugin) — the same
      // "this device's hardware decoder can't play this channel" case
      // Tizen (`avplay.ts`) and the web player (`browserVideo.ts`'s `fail()`)
      // already turn into a one-gesture "watch it on your phone" handoff
      // instead of a dead-end error. `canHandOffToPhone()` (not
      // `isBigScreenViewport()`, see its own doc) correctly resolves to
      // false on an Android PHONE running this same native player — a
      // phone can't hand off to itself — and true on a real Android TV,
      // where the same `web` bundle's `isRealTv()` is what tells them apart.
      if (phase === 'error' && errorCode === 'codec' && canHandOffToPhone()) {
        this.cb.onStatus?.({ phase: 'phone_only', detail: data.detail as string | undefined });
        return;
      }
      if (phase === 'error') this.reportQuality(false, errorCode);
      this.cb.onStatus?.({
        phase,
        paused: this.paused,
        errorCode,
        detail: data.detail as string | undefined,
      });
    });
    this.removers.push(statusSub.remove);

    const timeSub = await ExoPlayerNative.addListener('timeUpdate', (data) => {
      const ms = data.currentMs as number | undefined;
      if (typeof ms === 'number') this.cb.onTimeUpdate?.(ms);
    });
    this.removers.push(timeSub.remove);

    const endedSub = await ExoPlayerNative.addListener('ended', () => {
      this.cb.onEnded?.();
    });
    this.removers.push(endedSub.remove);

    const tracksSub = await ExoPlayerNative.addListener('tracksChanged', () => {
      void this.refreshTracks();
    });
    this.removers.push(tracksSub.remove);
  }

  private async refreshTracks() {
    try {
      const t = await ExoPlayerNative.tracks();
      this.lastAudioTracks = (t.audio ?? []).map(comNome);
      this.lastTextTracks = (t.text ?? []).map(comNome);
    } catch {
      // Non-fatal — track UI just won't update this cycle.
    }
  }

  mount(_width = LOGICAL_W, _height = LOGICAL_H): void {
    this.mounted = true;
    void ExoPlayerNative.mount();
  }

  setDisplayRect(x: number, y: number, w: number, h: number): void {
    void ExoPlayerNative.setDisplayRect({ x, y, w, h });
  }

  play(envelope: MediaEnvelope, startAt = 0, rect?: [number, number, number, number], preview = false): void {
    this.policy = pickPolicy(preview, !!envelope.isLive);
    if (!this.mounted) this.mount();
    if (rect) this.setDisplayRect(rect[0], rect[1], rect[2], rect[3]);
    else this.setDisplayRect(0, 0, LOGICAL_W, LOGICAL_H);
    // ExoPlayer fetches the ORIGIN url directly (no CORS) — prefer envelope.src
    // over any pre-proxied URL, since the whole point is skipping the relay.
    // Build the fallback chain (direct → altUrls → proxied), but only ESCALATE to
    // it on a real playback error (see wireEvents) — the proxy is never the first try.
    const primary = envelope.src || envelope.proxiedUrl || '';
    this.sources = [primary];
    for (const alt of envelope.altUrls ?? []) {
      if (alt && !this.sources.includes(alt)) this.sources.push(alt);
    }
    if (envelope.proxiedUrl && !this.sources.includes(envelope.proxiedUrl)) {
      this.sources.push(envelope.proxiedUrl);
    }
    // ⚠️ NO PREVIEW, A CADEIA É CURTA: o feed direto + no máximo UM hop de
    // proxy — o mesmo cap que o Tizen aplica (`previewProxyTried`). Um glance
    // não pode percorrer todos os alternativos, e sobretudo não pode terminar no
    // relay bunny.net POR PADRÃO: aquilo se paga por banda, para um vídeo que o
    // usuário só passou por cima. OK abre o player cheio, com a cadeia inteira.
    if (preview && this.sources.length > 2) {
      const proxy = envelope.proxiedUrl;
      this.sources = proxy ? [this.sources[0], proxy] : [this.sources[0]];
    }
    this.sourceIdx = 0;
    this.lastHeaders = envelope.headers;
    this.lastStartAt = startAt;
    // Telemetria: zera POR SINTONIA — herdar o tempo da anterior reportaria um
    // TTFF que nunca aconteceu.
    this.openStartAt = Date.now();
    this.firstFrameAt = undefined;
    this.qualityReported = false;
    this.lastEnv = envelope;
    this.paused = false;
    this.lastDurationMs = 0; // senão o episódio seguinte herda a duração deste
    this.cb.onStatus?.({ phase: 'connecting' });
    // ORÇAMENTO TOTAL — o backstop que faltava. Sem ele, um glance ruim ficava
    // 45-60 s tentando; o Tizen desiste em 4.200 ms e mostra "aperte OK".
    this.armBudget();
    void ExoPlayerNative.play({ src: this.sources[0], startAtMs: Math.max(0, startAt), live: !!envelope.isLive, headers: envelope.headers });
  }

  /** Uma vez por sintonia (como Tizen/web). `usedProxy` é derivado de QUAL
   *  candidato da cadeia tocou: o proxy é sempre o último, e só é alcançado
   *  quando o direto falhou — que é exatamente o que o servidor precisa saber
   *  para promover o feed certo para todos os aparelhos. */
  /** Backstop de tempo TOTAL da tentativa — só existe no preview
   *  (`policy.totalBudgetMs` é null nos modos committed, onde a escada de heal e
   *  o never-dead-end é que governam). Ao estourar, encerra o glance como erro
   *  para a UI oferecer "aperte OK", em vez de deixar o usuário olhando um
   *  spinner por até um minuto. */
  private armBudget(): void {
    this.clearBudget();
    const ms = this.policy.totalBudgetMs;
    if (ms == null) return;
    this.budgetWatchdog = setTimeout(() => {
      this.budgetWatchdog = null;
      // ⚠️ Não reporta veredito: `reportsFailureQuality` é false no preview, e a
      // guarda em `reportQuality` já cuida disso — mas o orçamento estourado é
      // justamente o caso ambíguo que não se deve gravar.
      this.reportQuality(false, 'timeout');
      this.cb.onStatus?.({ phase: 'error', errorCode: 'timeout' });
    }, ms);
  }

  private clearBudget(): void {
    if (this.budgetWatchdog != null) { clearTimeout(this.budgetWatchdog); this.budgetWatchdog = null; }
  }

  private reportQuality(played: boolean, errorClass?: string): void {
    if (this.qualityReported || !this.lastEnv) return;
    // Mesma assimetria do Tizen: o preview reporta SUCESSO, nunca FALHA. Seu
    // orçamento apertado condenaria canais lentos-mas-bons, e o veredito é
    // cross-user. Ver playbackPolicy.ts `reportsFailureQuality`.
    if (!played && !this.policy.reportsFailureQuality) return;
    this.qualityReported = true;
    const url = this.sources[this.sourceIdx] || '';
    const q = qualityFromAndroidPlay({
      played,
      openStartAt: this.openStartAt,
      firstFrameAt: this.firstFrameAt,
      usedProxy: !!this.lastEnv.proxiedUrl && url === this.lastEnv.proxiedUrl,
      errorClass,
      feedIdx: this.sourceIdx,
    });
    try { this.cb.onQuality?.(this.lastEnv, q); } catch { /* telemetria nunca derruba a reprodução */ }
  }

  pause(): void {
    this.paused = true;
    void ExoPlayerNative.pause();
  }

  resume(): void {
    this.paused = false;
    void ExoPlayerNative.resume();
  }

  isPaused(): boolean {
    return this.paused;
  }

  stop(): void {
    void ExoPlayerNative.stop();
  }

  seek(ms: number): void {
    void ExoPlayerNative.seek({ ms });
  }

  restart(): void {
    void ExoPlayerNative.restart();
  }

  retry(): void {
    void ExoPlayerNative.retry();
  }

  durationMs(): number {
    // Native call is async; TvPlayer's contract is sync here (mirrors avplay.ts's
    // getDuration()), so we return the last-known value — App polls this
    // alongside onTimeUpdate, so it self-corrects within one tick.
    const env = this.lastEnv;
    void ExoPlayerNative.durationMs().then((r) => { if (env === this.lastEnv) this.lastDurationMs = r.durationMs; });
    return this.lastDurationMs;
  }
  private lastDurationMs = 0;

  audioTracks(): Array<{ index: number; label: string }> {
    return this.lastAudioTracks;
  }

  tracks(): { audio: TrackOption[]; text: TrackOption[] } {
    return { audio: this.lastAudioTracks, text: this.lastTextTracks };
  }

  setAudioTrack(index: number): void {
    void ExoPlayerNative.setAudioTrack({ index });
  }

  setTextTrack(index: number): void {
    void ExoPlayerNative.setTextTrack({ index });
  }

  disableSubtitles(): void {
    void ExoPlayerNative.disableSubtitles();
  }

  setAspect(mode: AspectMode): void {
    void ExoPlayerNative.setAspect({ mode });
  }

  destroy(): void {
    this.removers.forEach((r) => r());
    this.removers = [];
    void ExoPlayerNative.destroy();
  }
}
