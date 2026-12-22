/**
 * PlayerScreen — the watch experience (live TV + movies/series), on the modern
 * streaming playbook (Netflix / Apple TV / Disney+ / Prime):
 *
 *  - CINEMATIC loading: the title's artwork fills the screen (dimmed) with the
 *    title + a calm spinner — never a bare spinner on black.
 *  - A single bottom SCRIM holds the controls "card": title + rich metadata, a big
 *    progress bar, a prominent CENTERED transport group (skip · play/pause · skip),
 *    and a row of secondary actions below. The card auto-hides ~4.5s after the last
 *    key while playing — and BACK hides it on demand (to a clean frame), so the
 *    picture is never blocked.
 *  - LIVE vs VOD are different products: LIVE shows ● LIVE + now/next with the
 *    programme's elapsed, Up/Down to zap, and Start-over on catch-up channels; VOD
 *    shows a real transport with a glowing scrubber, elapsed / remaining, skip ±10.
 *
 * Input model: the player owns its keys (App skips Norigin in player mode) and
 * every key is decided by `lib/teclasDoPlayer.ts`, which is pure and tested.
 * BACK hides whatever is on screen in one press, and leaves when it is clean.
 *
 * The scrub trick (instant feel): Left/Right (and skip ±10) move a preview head +
 * time in local state (no decode); we commit ONE seek ~450ms after the last press.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Channel, Programme } from '../lib/types';
import { type Cursor, type CtrlKey, enterBar, moveFocus, reconcileFocus } from '../lib/playerControls';
import type { TvPlayer, PlayerStatus, TrackOption, AspectMode } from '../player/TvPlayer';
import { KEY, segurando, useRemoteKey } from '../lib/remote';
import { acaoDaTecla, passoDoSalto } from '../lib/teclasDoPlayer';
import { color, font, fontFluid, gap, lh, radius, space } from '../ui/tokens';
import { Spinner } from '../ui/Spinner';
import { labelFor } from '../lib/waitStage';
import { Badge } from '../ui/Badge';
import { Icon } from '../ui/Icon';
import { FatosDoTitulo } from '../ui/FatosDoTitulo';
import { descritoresLegiveis } from '../lib/classificacao';
import { regionForLocale } from '../lib/i18n';
import { Mark } from '../ui/Mark';
import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { FocusButton } from '../ui/FocusButton';
import { pause as pauseSpatial, resume as resumeSpatial } from '@noriginmedia/norigin-spatial-navigation';
import { ChannelLogo } from '../ui/ChannelLogo';
import { isRealTv, isTouchMobile } from '../webShell/deviceClass';

const FLUID = isTouchMobile();

const OSD_HIDE_MS = 4500;
/** Com um botão focado a pessoa está escolhendo: mais tempo, mas não para sempre. */
const OSD_HIDE_NA_BARRA_MS = 8000;
const SCRUB_COMMIT_MS = 450;
const SKIP_MS = 10_000;

/** Full-screen fill — explicit offsets, NOT the `inset` shorthand (absent on the
 *  TV's Chromium ~69, where it silently collapses the layer). */
const FILL: React.CSSProperties = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };

function fmt(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = String(m).padStart(h > 0 ? 2 : 1, '0');
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

// Filled "live" glyph (a solid dot) — the one transport icon the shared set lacks.
const LiveIco = ({ size = 26 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="12" cy="12" r="6" /></svg>;

/** Extra metadata the launcher can hand the player (all optional, all graceful). */
export interface PlayerMeta {
  rating?: number | null;
  year?: string | null;
  genres?: string[];
  ageRating?: string | null;
  /** O país do rótulo acima e os descritores do TMDB (ver `TitleEnrichment`). */
  ageRatingCountry?: string | null;
  ageRatingDescriptors?: string[];
  synopsis?: string | null;
  backdrop?: string | null;
}

interface Ctrl { key: CtrlKey; label: string; icon: React.ReactNode; transport?: boolean }

export function PlayerScreen({
  player, title, logo, poster, isLive, nowNext, status, position, duration,
  onExit, onRetry, onChannelStep, t, isFavorite, onToggleFavorite,
  onPrevChannel, channels, onTuneChannel, connectionCap, conta, liveChannel, onStartOver, meta,
  upNext, onUpNextPlay, onUpNextCancel, onNext, onBefore,
}: {
  player: TvPlayer;
  title: string;
  logo?: string | null;
  liveChannel?: Channel | null;
  poster?: string | null;
  isLive: boolean;
  nowNext: { now?: Programme; next?: Programme };
  status: PlayerStatus;
  position: number;
  duration: number;
  onExit: () => void;
  onRetry: () => void;
  onChannelStep: (dir: 1 | -1) => void;
  t: (k: string, v?: Record<string, string>) => string;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onPrevChannel?: () => void;
  channels?: Channel[];
  onTuneChannel?: (c: Channel) => void;
  connectionCap?: number | null;
  /** A assinatura venceu ou foi recusada: é isso que explica nada tocar. */
  conta?: string | null;
  /** LIVE catch-up channels only: restart the current programme from its start. */
  onStartOver?: () => void;
  /** Optional rich metadata for the card (★ · year · genres · synopsis · art). */
  meta?: PlayerMeta | null;
  /** "Up Next" countdown card (series binge). OK plays it now, Back dismisses. */
  upNext?: { title: string; sub: string; secs: number; poster?: string | null } | null;
  onUpNextPlay?: () => void;
  onUpNextCancel?: () => void;
  /** Series: jump to the next episode; absent on the last one. */
  onNext?: () => void;
  /** Series: go back one episode; absent on the first one. Films have neither. */
  onBefore?: () => void;
}) {
  const { phase } = status;
  const paused = status.paused ?? phase === 'paused';
  const naTv = isRealTv();
  const [hasPlayed, setHasPlayed] = useState(false);
  const [waitMs, setWaitMs] = useState(0);
  const waitFrom = useRef(0);
  useEffect(() => {
    if (phase === 'playing') setHasPlayed(true);
    else if (phase === 'connecting') {
      setHasPlayed(false);
      // ⚠️ ZERA O CRONÔMETRO DA ESPERA AQUI, não no efeito abaixo. `connecting`
      // é o único marco confiável de "nova sintonia": trocar de um canal lento
      // direto para outro nunca faz `loading` virar false, então sem isto o
      // segundo canal herdaria o tempo acumulado do primeiro e já abriria com
      // o rótulo alarmante.
      waitFrom.current = 0;
      setWaitMs(0);
    }
  }, [phase]);
  const buffering = phase === 'buffering' || phase === 'reconnecting';
  const loading = phase === 'connecting' || (buffering && !hasPlayed);

  // CRONÔMETRO DA ESPERA. A tela era estática de 1 a 11 s — pôster, spinner e
  // "Sintonizando…" idênticos no segundo 1 e no segundo 11 (medido: 3,3 s ·
  // 4,4 s · 5,5 s · 11,0 s, todos com o candidato CERTO). Um spinner que não
  // muda vira ruído: o usuário não distingue "está quase" de "travou", sai, e
  // sair REINICIA a conexão — desperdiçando o tempo já pago.
  //
  // ⚠️ Só conta enquanto `loading`; zera a cada nova sintonia (o `title` muda), ou o
  // canal seguinte herdaria o rótulo alarmante do anterior.
  //
  // ⚠️ A ÂNCORA É `hasPlayed`, NÃO `title` NEM `phase`. Uma versão anterior
  // dependia de `title`, e o cronômetro reiniciava no meio da espera quando o
  // EPG chegava e mudava o subtítulo — o contador nunca alcançava 4 s e o
  // rótulo nunca escalava (visto no aparelho: "Quase lá…" aos 5 s).
  // `phase` seria pior ainda: alterna connecting↔buffering durante a espera.
  // `hasPlayed` vira false exatamente uma vez por sintonia nova.
  useEffect(() => {
    if (!loading) { waitFrom.current = 0; setWaitMs(0); return; }
    if (!waitFrom.current) waitFrom.current = Date.now();
    const id = setInterval(() => setWaitMs(Date.now() - waitFrom.current), 500);
    return () => clearInterval(id);
  }, [loading]);
  const midBuffer = buffering && hasPlayed;

  const [osd, setOsd] = useState(true);
  // ⚠️ DOIS SISTEMAS DE FOCO NÃO PODEM CORRER JUNTOS. Esta tela tem cursor
  // próprio (`focusIdx`) porque intercepta teclas que a navegação espacial não
  // conhece (PLAY/PAUSE/CH±/BACK). Mas a Norigin continuava ativa por baixo,
  // movendo foco em paralelo — parte da causa de "o OK às vezes não funciona".
  //
  // ⚠️ AS TELAS TERMINAIS SÃO A EXCEÇÃO, e por isso o gate é por FASE, não por
  // montagem: `error` e `phone_only` USAM `FocusButton` + `setFocus` (ver os
  // `setFocus('player-retry')` abaixo). Pausar nelas deixaria seus botões
  // inalcançáveis.
  const spatialNeeded = phase === 'error' || phase === 'phone_only';
  useEffect(() => {
    if (spatialNeeded) resumeSpatial(); else pauseSpatial();
    return () => resumeSpatial();
  }, [spatialNeeded]);
  const [scrub, setScrub] = useState<number | null>(null);
  // O cursor é a CHAVE do botão focado, não a posição — `null` = estado
  // primário (scrubber do VOD / só assistindo no ao vivo). Ver `playerControls.ts`:
  // 6 dos 8 botões são condicionais, e por índice a chegada do EPG fazia o
  // cursor em `play` apontar `startover`, que REINICIA o programa.
  const [cursor, setCursor] = useState<Cursor>(null);
  const [menu, setMenu] = useState<null | { audio: TrackOption[]; text: TrackOption[] }>(null);
  const [menuIdx, setMenuIdx] = useState(0);
  const [miniGuide, setMiniGuide] = useState(false);
  const [mgIdx, setMgIdx] = useState(0);
  const [hasTracks, setHasTracks] = useState(false);
  const [aspect, setAspectMode] = useState<AspectMode>('fit');

  // Sobe a cada tecla: reinicia a contagem para esconder a barra.
  const [toque, setToque] = useState(0);
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrubRef = useRef<number | null>(null);
  // When a real seek() was just issued, this holds the moment it was issued —
  // used only to bound how long we keep the optimistic preview pinned (see the
  // effect below) if the player's own `position` never quite converges on it.
  const scrubPinnedAt = useRef(0);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const canStartOver = isLive && !!onStartOver && !!liveChannel?.tv_archive && !!nowNext.now;
  const aspectLabel = aspect === 'fit' ? t('player.aspectFit') : aspect === 'fill' ? t('player.aspectFill') : t('player.aspectZoom');

  const temProximo = !!onNext, temAnterior = !!onBefore;

  // The control cluster, content-aware. Transport group first (rendered as the
  // centered row), secondary actions after (the row below).
  const controls = useMemo<Ctrl[]>(() => {
    const tracks: Ctrl[] = hasTracks ? [{ key: 'tracks', label: t('player.audioSubs'), icon: <Icon name="subtitle" size={26} /> }] : [];
    const aspectCtrl: Ctrl = { key: 'aspect', label: aspectLabel, icon: <Icon name="aspect" size={26} /> };
    const playCtrl: Ctrl = { key: 'play', transport: true, label: paused ? t('player.play') : t('player.pause'), icon: <Icon name={paused ? 'play' : 'pause'} size={34} /> };
    if (isLive) {
      return [
        ...(canStartOver ? [{ key: 'startover' as const, transport: true, label: t('player.startOver'), icon: <Icon name="retry" size={30} /> }] : []),
        playCtrl,
        ...(paused ? [{ key: 'live' as const, transport: true, label: t('player.jumpToLive'), icon: <LiveIco size={30} /> }] : []),
        ...(channels && channels.length ? [{ key: 'channels' as const, label: t('live.channels'), icon: <Icon name="guide" size={26} /> }] : []),
        ...(onPrevChannel ? [{ key: 'prev' as const, label: t('live.prevChannel'), icon: <Icon name="chevronLeft" size={26} /> }] : []),
        ...(onToggleFavorite ? [{ key: 'favorite' as const, label: isFavorite ? t('live.favorited') : t('live.favorite'), icon: <Icon name={isFavorite ? 'starFilled' : 'star'} size={26} /> }] : []),
        ...tracks,
        aspectCtrl,
      ];
    }
    return [
      ...(temAnterior ? [{ key: 'before' as const, transport: true, label: t('player.prevEpisode'), icon: <Icon name="before" size={30} /> }] : []),
      { key: 'rewind', transport: true, label: t('player.skipBack'), icon: <Icon name="rewind" size={30} /> },
      playCtrl,
      { key: 'forward', transport: true, label: t('player.skipFwd'), icon: <Icon name="forward" size={30} /> },
      ...(temProximo ? [{ key: 'next' as const, transport: true, label: t('player.nextEpisode'), icon: <Icon name="next" size={30} /> }] : []),
      ...tracks,
      aspectCtrl,
      { key: 'restart', label: t('player.restart'), icon: <Icon name="retry" size={26} /> },
    ];
  }, [isLive, paused, hasTracks, isFavorite, onToggleFavorite, channels, onPrevChannel, canStartOver, aspectLabel, temProximo, temAnterior, t]);

  const ctrlKeys = useMemo(() => controls.map((c) => c.key), [controls]);

  // ⚠️ A RECONCILIAÇÃO. A barra muda de conteúdo sozinha (o EPG chega, as faixas
  // do stream aparecem) — aqui o cursor é revalidado contra a lista nova. Um
  // botão que sobreviveu NÃO se move; um que sumiu leva o foco para `play`,
  // nunca para o vizinho posicional e nunca para uma ação destrutiva.
  useEffect(() => {
    setCursor((c) => reconcileFocus(c, ctrlKeys));
  }, [ctrlKeys]);

  const showOsd = useCallback(() => { setOsd(true); setToque((n) => n + 1); }, []);
  const esconder = useCallback(() => { setCursor(null); setOsd(false); }, []);

  useEffect(() => {
    if (!osd) return;
    try { const tr = player.tracks(); setHasTracks(tr.audio.length > 1 || tr.text.length > 0); } catch { /* noop */ }
  }, [player, osd, toque, phase]);

  // A barra se esconde sozinha enquanto o vídeo anda. Pausado, com um menu aberto
  // ou no meio de um salto, ela fica.
  const parada = paused || !!menu || miniGuide || scrub !== null || (phase !== 'playing' && phase !== 'audio_only');
  useEffect(() => {
    if (!osd || parada) return;
    const id = setTimeout(esconder, cursor === null ? OSD_HIDE_MS : OSD_HIDE_NA_BARRA_MS);
    return () => clearTimeout(id);
  }, [osd, parada, cursor, toque, esconder]);
  // Vídeo novo, ou pausa vinda de fora (voltar da tela inicial da TV): mostra onde está.
  const abrindo = phase === 'connecting';
  useEffect(() => { if (paused || abrindo) showOsd(); }, [paused, abrindo, showOsd]);
  // O foco não passa de um vídeo para o outro: um OK para pausar pularia mais um episódio.
  useEffect(() => { if (abrindo) { setCursor(null); setMenu(null); } }, [abrindo]);

  // Terminal screens (error / phone-handoff) — focus their primary action so OK activates it.
  useEffect(() => {
    if (phase === 'error') void setFocus('player-retry');
    else if (phase === 'phone_only') void setFocus(status.retryOnTv ? 'player-tv-retry' : 'player-back');
  }, [phase, status.retryOnTv]);

  useEffect(() => () => {
    if (commitTimer.current) clearTimeout(commitTimer.current);
  }, []);

  const togglePlay = useCallback(() => {
    if (player.isPaused()) player.resume(); else player.pause();
  }, [player]);

  // One seek committed ~450ms after the last press (shared by scrub + skip) —
  // OR right away when `immediate` is true (used on pointer-up/release: "hold,
  // drag, let go where you want" must land the instant you let go, never with
  // a lingering ~450ms lag). The debounce itself exists because a real seek on
  // an HLS/IPTV stream is NOT a free/instant operation like it is on a local
  // file — each one tears down the current segment fetch and re-resolves the
  // manifest at a new byte offset/segment boundary, which takes real network
  // round-trips. Firing that per PIXEL of drag movement (dozens/sec) would
  // flood the player with cancelled-and-restarted fetches and the video would
  // stutter/rebuffer constantly instead of scrubbing smoothly — which is
  // exactly why YouTube/Netflix/Prime never re-seek the actual decoder while
  // you're still dragging either: they only move a PREVIEW (the time label
  // here, or a thumbnail strip on desktop) live, and commit ONE real seek once
  // you pause or let go. The debounce IS that "once you stop" detector.
  const commitSeek = useCallback((next: number, immediate = false) => {
    if (commitTimer.current) clearTimeout(commitTimer.current);
    if (immediate) {
      // Keep the preview PINNED at `next` (do NOT clear it here) — a real seek
      // on an HLS/IPTV stream needs a network round-trip (new segment fetch)
      // before the player's own `position` catches up to it. Clearing the
      // preview right away made the bar visibly SNAP BACK to the pre-seek
      // position for that gap, then jump forward again once the seek landed —
      // a jarring flicker exactly at the moment the user lets go. The effect
      // below releases the pin once real playback position converges on it
      // (or after a bounded timeout, in case the exact ms is never reported).
      scrubRef.current = next; setScrub(next);
      scrubPinnedAt.current = Date.now();
      player.seek(next);
      return;
    }
    scrubRef.current = next; setScrub(next);
    // O prazo conta desde AGORA: com o do salto anterior, a próxima atualização de
    // posição soltava o alvo antes de o salto acontecer (no Android, sempre).
    scrubPinnedAt.current = Date.now();
    commitTimer.current = setTimeout(() => {
      const target = scrubRef.current;
      if (target != null) { scrubPinnedAt.current = Date.now(); player.seek(target); }
    }, SCRUB_COMMIT_MS);
  }, [player]);

  // Release the pinned preview once real playback position has caught up to
  // (within 1.5s of) the seek target, so the displayed head naturally hands
  // off to the player's own progress instead of staying frozen forever.
  // Bounded by a 6s timeout from when the seek was issued, in case the exact
  // ms never matches (segment-boundary rounding, etc.) — this runs on every
  // `position` tick (many/sec while playing) so the elapsed-time check alone
  // is enough; it never needs its own timer that could be re-armed forever.
  useEffect(() => {
    if (scrub == null) return;
    if (Math.abs(position - scrub) < 1500 || Date.now() - scrubPinnedAt.current > 6000) {
      scrubRef.current = null;
      setScrub(null);
    }
  }, [position, scrub]);

  const skip = useCallback((ms: number) => {
    if (isLive || !duration) return;
    const base = scrubRef.current ?? position;
    // Um segundo antes do fim: passar dali encerraria o título sem querer.
    commitSeek(Math.max(0, Math.min(Math.max(0, duration - 1000), base + ms)));
  }, [isLive, duration, position, commitSeek]);

  // Mouse/touch scrubbing on the VOD bar: click-to-seek + press-hold-drag-
  // release, the universal (YouTube/Netflix/Apple TV) convention. `immediate`
  // is passed straight through from the Bar's pointer handlers: false while
  // still dragging (preview-only, debounced — see commitSeek above), true on
  // release (land the real seek the instant the user lets go). It also parks
  // focus on the scrubber (effIdx < 0) so the keyboard/remote model stays
  // consistent with whatever the mouse/touch just did.
  const seekToRatio = useCallback((ratio: number, immediate = false) => {
    if (isLive || !duration) return;
    setCursor(null);
    showOsd();
    commitSeek(Math.max(0, Math.min(duration, ratio * duration)), immediate);
  }, [isLive, duration, commitSeek, showOsd]);

  const cycleAspect = useCallback(() => {
    const next: AspectMode = aspect === 'fit' ? 'fill' : aspect === 'fill' ? 'zoom' : 'fit';
    setAspectMode(next);
    try { player.setAspect(next); } catch { /* noop */ }
  }, [aspect, player]);

  // ---- Audio & Subtitles menu ------------------------------------------------
  const openTracks = useCallback(() => {
    const tr = player.tracks();
    setMenu(tr); setMenuIdx(Math.max(0, tr.audio.findIndex((a) => a.selected)));
  }, [player]);

  const menuRows = useMemo<TrackRow[]>(() => {
    if (!menu) return [];
    return [
      ...menu.audio.map((a) => ({ kind: 'audio' as const, index: a.index, label: a.label, selected: !!a.selected })),
      ...(menu.text.length ? [{ kind: 'sub' as const, index: null, label: t('player.off'), selected: !menu.text.some((x) => x.selected) }] : []),
      ...menu.text.map((x) => ({ kind: 'sub' as const, index: x.index, label: x.label, selected: !!x.selected })),
    ];
  }, [menu, t]);

  const selectRow = useCallback((i: number) => {
    const row = menuRows[i];
    if (!row) return;
    if (row.kind === 'audio') { if (row.index != null) player.setAudioTrack(row.index); }
    else if (row.index == null) player.disableSubtitles();
    else player.setTextTrack(row.index);
    const lista = row.kind === 'audio' ? 'audio' : 'text';
    setMenu((m) => m && { ...m, [lista]: m[lista].map((x) => ({ ...x, selected: x.index === row.index })) });
  }, [menuRows, player]);

  const activate = useCallback((c: Ctrl | undefined) => {
    if (!c) return;
    switch (c.key) {
      case 'play': togglePlay(); break;
      case 'rewind': skip(-SKIP_MS); break;
      case 'forward': skip(SKIP_MS); break;
      case 'restart': player.restart(); scrubRef.current = null; setScrub(null); break;
      case 'tracks': openTracks(); break;
      case 'aspect': cycleAspect(); break;
      case 'startover': onStartOver?.(); break;
      case 'live': player.resume(); break;
      case 'favorite': onToggleFavorite?.(); break;
      case 'prev': onPrevChannel?.(); break;
      case 'next': onNext?.(); break;
      case 'before': onBefore?.(); break;
      case 'channels': setMgIdx(Math.max(0, (channels ?? []).findIndex((c2) => c2.name === title))); setMiniGuide(true); break;
    }
  }, [togglePlay, skip, player, openTracks, cycleAspect, onStartOver, onToggleFavorite, onPrevChannel, onNext, onBefore, channels, title]);

  useRemoteKey((code, e) => {
    // A mouse/touch control (CtrlButton, MiniGuide/TracksMenu row, back chip, Up
    // Next pseudo-buttons) that has real DOM/tab focus already handles its own
    // Enter/Space via onKeyDown — don't ALSO run the global remote action here,
    // or a native-focused button would double-fire (e.g. Space both toggling
    // play AND activating whatever button happens to hold focus).
    const t = e.target as HTMLElement | null;
    if (t?.getAttribute?.('role') === 'button' && (code === KEY.ENTER || code === KEY.SPACE)) return;
    if (code === KEY.SPACE) e.preventDefault(); // stop the page from scrolling

    // ⚠️ `loading` PRECISA VIR AQUI, junto das outras telas que renderizam algo
    // diferente do player. Sem isto o BACK caía no degrau que "esconde o OSD" —
    // mas nessa fase o OSD nem está na tela (o componente retorna cedo), então o
    // primeiro BACK era engolido invisivelmente e era preciso apertar DUAS
    // vezes. E a tela mostra "‹ Voltar", prometendo o contrário.
    if (loading) { if (code === KEY.BACK) onExit(); return; }
    if (phase === 'error') { if (code === KEY.BACK) onExit(); return; }
    if (phase === 'phone_only') { if (code === KEY.BACK) onExit(); return; } // OK → focused button (Try on TV / Back)

    // Up Next card is showing: OK plays the next episode now, Back dismisses it. Other
    // keys pass through so the user can still pause/scrub the last few seconds.
    if (upNext && !segurando.ms) {
      if (code === KEY.ENTER && cursor === null) { onUpNextPlay?.(); return; }
      if (code === KEY.BACK) { onUpNextCancel?.(); return; }
      // other keys (scrub/pause) pass through so the last seconds stay controllable
    }

    // ⏯ vale também com um menu aberto, e não o fecha.
    if ((miniGuide || menu) && !segurando.ms && (code === KEY.PLAYPAUSE || code === KEY.PLAY || code === KEY.PAUSE)) {
      if (code === KEY.PLAYPAUSE || (code === KEY.PLAY) === pausedRef.current) togglePlay();
      return;
    }
    // Segurar OK ou Voltar num menu não escolhe nem fecha várias vezes.
    if ((miniGuide || menu) && segurando.ms && code !== KEY.UP && code !== KEY.DOWN) return;

    // Modal: mini-guide channel list (the stream keeps playing underneath).
    if (miniGuide) {
      const list = channels ?? [];
      // ⚠️ FECHAR UM MODAL REEXIBE O OSD. Estes ramos retornavam ANTES do
      // `showOsd()` lá embaixo, então sair do mini-guia deixava a tela nua — o
      // usuário perdia a referência de onde estava.
      if (code === KEY.BACK || code === KEY.LEFT) { setMiniGuide(false); showOsd(); return; }
      if (code === KEY.UP) { setMgIdx((i) => Math.max(0, i - 1)); return; }
      if (code === KEY.DOWN) { setMgIdx((i) => Math.min(list.length - 1, i + 1)); return; }
      // ⚠️ `▶` NÃO SINTONIZA. Numa lista vertical, `◀▶` são o eixo de
      // EXPLORAÇÃO — `◀` volta, e por simetria o usuário espera que `▶` avance
      // para dentro, não que TROQUE O CANAL que ele está assistindo. Trocar é
      // destrutivo e irreversível pelo BACK. Só `OK` sintoniza.
      if (code === KEY.ENTER) { const c = list[mgIdx]; if (c) onTuneChannel?.(c); setMiniGuide(false); return; }
      return;
    }
    // Modal: Audio & Subtitles.
    if (menu) {
      if (code === KEY.BACK || code === KEY.LEFT) { setMenu(null); showOsd(); return; }
      if (code === KEY.UP) { setMenuIdx((i) => Math.max(0, i - 1)); return; }
      if (code === KEY.DOWN) { setMenuIdx((i) => Math.min(menuRows.length - 1, i + 1)); return; }
      // Mesma regra do mini-guia: `▶` não comete a ação. Trocar de faixa de
      // áudio no meio de uma fala é a mesma classe de surpresa.
      if (code === KEY.ENTER) { selectRow(menuIdx); return; }
      return;
    }

    const acao = acaoDaTecla(code, { barra: osd, cursor, aoVivo: isLive, segurada: segurando.ms > 0 });
    if (acao === 'nada') return;
    if (acao === 'sair') { onExit(); return; }
    if (acao === 'esconder') { esconder(); return; }
    showOsd();
    switch (acao) {
      case 'alternar': togglePlay(); break;
      case 'tocar': if (pausedRef.current) togglePlay(); break;
      case 'pausar': if (!pausedRef.current) togglePlay(); break;
      case 'avancar': skip(passoDoSalto(segurando.ms, segurando.desdeAnterior, duration)); break;
      case 'recuar': skip(-passoDoSalto(segurando.ms, segurando.desdeAnterior, duration)); break;
      case 'proximo': onNext?.(); break;
      case 'anterior': onBefore?.(); break;
      case 'canal+': onChannelStep(1); break;
      case 'canal-': onChannelStep(-1); break;
      case 'entrarNaBarra': setCursor(enterBar(ctrlKeys)); break;
      case 'sairDaBarra': setCursor(null); break;
      case 'botaoAnterior': setCursor((c) => moveFocus(c, ctrlKeys, -1)); break;
      case 'botaoSeguinte': setCursor((c) => moveFocus(c, ctrlKeys, 1)); break;
      case 'ativar': activate(controls.find((c) => c.key === cursor)); break;
    }
  });

  const artPoster = meta?.backdrop || poster;

  // ---- Cinematic loading / error (over the artwork) --------------------------
  if (loading) {
    // A decisão de QUAL rótulo mostrar vive em `labelFor` (testada): a ordem
    // das prioridades é a regra, e ela já esteve errada — o buffering vinha
    // antes do tempo, e como o ExoPlayer entra em STATE_BUFFERING no instante
    // em que abre, o usuário lia "Quase lá…" do segundo 1 ao segundo 11.
    const statusText = t(labelFor({ phase, elapsedMs: waitMs, healStage: status.healStage }));
    return (
      <Backdrop poster={artPoster} isLive={isLive} logo={logo}>
        <h2 style={{ fontSize: FLUID ? fontFluid.h1 : font.h1, fontWeight: font.wBold, margin: 0, textAlign: 'center', maxWidth: FLUID ? '90vw' : 1100 }}>{title}</h2>
        {isLive && nowNext.now && (
          <p style={{ fontSize: FLUID ? fontFluid.h3 : font.h3, color: color.textSec, margin: `${space.sm}px 0 0` }}>{nowNext.now.title}</p>
        )}
        <div className="hq-gx" style={{ ...gap(space.lg), display: 'flex', alignItems: 'center', marginTop: space.x4 }}>
          <Spinner size={40} />
          <span key={statusText} className="hq-fade-in" style={{ fontSize: FLUID ? fontFluid.h3 : font.h3, color: color.textSec }}>{statusText}</span>
        </div>
        <p style={{ fontSize: font.label, color: color.textFaint, marginTop: space.x3 }}>‹ {t('set.back')}</p>
      </Backdrop>
    );
  }
  if (phase === 'phone_only') {
    return (
      <Backdrop poster={artPoster} isLive={isLive} logo={logo}>
        <div className="hq-fade-in" style={{ maxWidth: 980, background: color.surface, border: `1px solid ${color.border}`, borderRadius: radius.xl, padding: `${space.x4}px ${space.x5}px`, textAlign: 'center' }}>
          <div className="hq-gx" style={{ ...gap(space.md), display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: space.lg }}>
            {liveChannel && <ChannelLogo name={liveChannel.name} logo={liveChannel.logo} size={44} radiusPx={8} />}
            <span style={{ fontSize: font.h3, color: color.textSec }}>{title}</span>
          </div>
          <p style={{ fontSize: font.h2, fontWeight: font.wBold, margin: 0 }}>{t('player.err.codec')}</p>
          <div className="hq-gx" style={{ ...gap(space.lg), display: 'flex', justifyContent: 'center', marginTop: space.x4 }}>
            {status.retryOnTv && (
              <FocusButton focusKey="player-tv-retry" variant="chip" radiusPx={radius.pill} onEnter={onRetry}>
                <span className="hq-gx" style={pill(true)}><Icon name="retry" size={22} strokeWidth={2.2} />{t('player.phoneOnly.tryTv')}</span>
              </FocusButton>
            )}
            <FocusButton focusKey="player-back" variant="chip" radiusPx={radius.pill} onEnter={onExit}>
              <span className="hq-gx" style={pill(!status.retryOnTv)}>{t('set.back')}</span>
            </FocusButton>
          </div>
        </div>
      </Backdrop>
    );
  }
  if (phase === 'error') {
    const code = status.errorCode ?? 'generic';
    const connLimitLikely = isLive && (connectionCap ?? 0) > 0 && (connectionCap as number) <= 2
      && (code === 'offline' || code === 'connection' || code === 'forbidden' || code === 'unreachable');
    const sub = conta ? conta : !isLive ? t('player.err.vodSub') : connLimitLikely
      ? t('player.err.connLimit', { n: String(connectionCap) })
      : code === 'offline' ? t('player.err.offlineSub')
      : code === 'timeout' ? t('player.err.timeoutSub') : '';
    return (
      <Backdrop poster={artPoster} isLive={isLive} logo={logo}>
        <div className="hq-fade-in" style={{ maxWidth: FLUID ? 'calc(100vw - 48px)' : 820, background: color.surface, border: `1px solid ${color.border}`, borderRadius: radius.xl, padding: FLUID ? `${space.lg}px ${space.xl}px` : `${space.x4}px ${space.x5}px`, textAlign: 'center' }}>
          <div style={{ color: code === 'offline' || code === 'timeout' ? color.warn : color.error, marginBottom: space.lg }}>
            <Icon name={code === 'codec' ? 'tv' : 'offline'} size={48} />
          </div>
          <p style={{ fontSize: FLUID ? fontFluid.h2 : font.h2, fontWeight: font.wBold, margin: 0 }}>{t(isLive || code === 'codec' ? `player.err.${code}` : 'player.err.vod')}</p>
          {sub && <p style={{ fontSize: FLUID ? fontFluid.h3 : font.h3, color: color.textSec, margin: `${space.md}px auto 0`, maxWidth: FLUID ? '100%' : 640, lineHeight: lh.normal }}>{sub}</p>}
          <div className="hq-gx" style={{ ...gap(space.lg), display: 'flex', justifyContent: 'center', marginTop: space.x4 }}>
            <FocusButton focusKey="player-retry" variant="chip" radiusPx={radius.pill} onEnter={onRetry}>
              <span className="hq-gx" style={pill(true)}><Icon name="retry" size={22} strokeWidth={2.2} />{t('home.retry')}</span>
            </FocusButton>
            <FocusButton variant="chip" radiusPx={radius.pill} onEnter={onExit}>
              <span className="hq-gx" style={pill(false)}>{t('set.back')}</span>
            </FocusButton>
          </div>
        </div>
      </Backdrop>
    );
  }

  // ---- Playing / paused → the controls card ----------------------------------
  const cur = nowNext.now;
  const liveProg = cur && cur.stop_epoch > cur.start_epoch
    ? Math.max(0, Math.min(1, (Math.floor(Date.now() / 1000) - cur.start_epoch) / (cur.stop_epoch - cur.start_epoch)))
    : 0;
  const headMs = scrub ?? position;
  const remainingMs = duration > 0 ? Math.max(0, duration - headMs) : 0;
  const vodProg = duration > 0 ? Math.max(0, Math.min(1, headMs / duration)) : 0;
  const focusedLabel = controls.find((c) => c.key === cursor)?.label ?? '';
  const hasMeta = !!(meta && (meta.rating || meta.year || (meta.genres && meta.genres.length) || meta.ageRating));

  return (
    <div
      style={{ ...FILL, position: 'fixed' }}
      // ⚠️ A TELA INTEIRA É UM BOTÃO — E ELE ALTERNA. Antes só REVELAVA, então
      // no celular (que não tem tecla BACK) não existia caminho nenhum para
      // assistir sem controles: tocar para esconder na verdade garantia mais
      // 4,5 s de OSD, porque `showOsd` re-arma o timer.
      //
      // ⚠️ `e.target === e.currentTarget` É O QUE TORNA ISTO SEGURO: só o toque
      // no VÍDEO alterna. Um toque num botão borbulha até aqui, e sem essa
      // guarda cada ação da barra fecharia o OSD que a mostrou.
      //
      // ⚠️ COM UM MODAL ABERTO, O TOQUE FORA FECHA O MODAL. Descoberto ao
      // ligar o toggle: o mini-guia é um painel de 480px à DIREITA, então a
      // área do vídeo à esquerda continua clicável — e sem este ramo o toque
      // ali alternava o OSD com o modal ainda aberto por cima. Pior que não
      // fazer nada. É o "tap no backdrop" que todo modal tem, e no celular é a
      // ÚNICA saída: sem tecla BACK, a única forma de sair era escolher algo.
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        if (miniGuide) { setMiniGuide(false); showOsd(); return; }
        if (menu) { setMenu(null); showOsd(); return; }
        if (osd) esconder(); else showOsd();
      }}
    >
      {midBuffer && (
        <div style={{ ...FILL, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
          <div style={{ background: 'rgba(8,8,11,0.55)', borderRadius: radius.pill, padding: space.lg, display: 'grid', placeItems: 'center' }}>
            <Spinner size={44} />
          </div>
        </div>
      )}
      {osd && <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 200, background: 'linear-gradient(to bottom, rgba(0,0,0,0.55), transparent)', pointerEvents: 'none' }} />}

      {/* Mouse/touch users have no Back key — a visible, always-reachable close
          affordance is standard practice in every web/app video player (YouTube,
          Netflix, etc.). On a real TV the remote cannot reach it and already has
          its own Back, so Google asks apps not to draw one. */}
      {osd && !naTv && (
        <span
          role="button" tabIndex={0}           aria-label={t('set.back')}
          onClick={(e) => { e.stopPropagation(); onExit(); }}
          onKeyDown={(e) => { if (e.key === 'Enter') onExit(); }}
          style={{
            position: 'absolute', top: space.lg, zIndex: 70,
            // Landscape phones/tablets punch-hole/notch a camera cutout into a SIDE
            // edge (it's top-center in portrait, but rotates to left/right in
            // landscape) — without reserving `env(safe-area-inset-left)` here this
            // close button can render partly under/behind the cutout.
            left: `calc(${space.lg}px + env(safe-area-inset-left, 0px))`,
            width: 48, height: 48, borderRadius: radius.pill, display: 'grid', placeItems: 'center',
            background: 'rgba(0,0,0,0.4)', color: '#fff', cursor: 'pointer', outline: 'none',
          }}
        ><Icon name="chevronLeft" size={22} /></span>
      )}

      {osd && (
        <div className="hq-scrim hq-fade-in" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: FLUID ? 90 : 240 }}>
          {/* Horizontal safe-area insets (FLUID/phone only — TVs have no notch):
              same camera-cutout concern as the close button above, but here it
              matters even more since the VOD scrubber spans this row edge-to-edge —
              without it, the scrubber's track/head can render under the cutout in
              landscape, making it look like it "runs off screen" and swallowing
              taps near that edge (the seek math is still correct for the DOM rect,
              but the rect itself now overlaps unusable/occluded screen space). */}
          <div style={{
            padding: FLUID
              ? `0 calc(${space.lg}px + env(safe-area-inset-right, 0px)) ${space.xl}px calc(${space.lg}px + env(safe-area-inset-left, 0px))`
              : `0 ${space.x7}px ${space.x6}px`,
          }}>
            {/* badges */}
            <div className="hq-gx" style={{ ...gap(space.md), display: 'flex', marginBottom: space.md, alignItems: 'center' }}>
              {isLive && <Badge tone="live" dot>{t('player.live')}</Badge>}
              {paused && <Badge tone="neutral">{t('player.paused')}</Badge>}
              {phase === 'audio_only' && <Badge tone="warn" dot>♪ {t('player.audioOnly')}</Badge>}
            </div>
            {status.advisory === 'hevc' && (
              <p style={{ fontSize: FLUID ? fontFluid.label : font.label, color: color.warn, margin: `0 0 ${space.sm}px` }}>{t('player.hevcAdvisory')}</p>
            )}

            {/* title + metadata */}
            <div className="hq-gx" style={{ ...gap(space.lg), display: 'flex', alignItems: 'center', marginBottom: hasMeta ? space.sm : space.lg }}>
              {logo && <img src={logo} alt="" style={{ height: FLUID ? 36 : 56, maxWidth: FLUID ? 90 : 130, objectFit: 'contain' }} />}
              <h2 style={{ fontSize: FLUID ? fontFluid.h2 : font.h1, fontWeight: font.wBold, margin: 0 }}>{title}</h2>
            </div>
            {hasMeta && (
              <FatosDoTitulo
                classificacao={meta!.ageRating} paisDaClassificacao={meta!.ageRatingCountry}
                descritores={descritoresLegiveis(meta!.ageRatingDescriptors, meta!.ageRatingCountry, regionForLocale())}
                ano={meta!.year} nota={meta!.rating} generos={meta!.genres}
                fonte={FLUID ? fontFluid.label : font.label} sobreVideo style={{ marginBottom: space.lg }}
              />
            )}
            {/* Synopsis — only when PAUSED (there's room + the user is reading). */}
            {paused && meta?.synopsis && (
              <p style={{ fontSize: FLUID ? fontFluid.body : font.body, fontWeight: font.wMed, lineHeight: lh.normal, color: '#fff', margin: `0 0 ${space.lg}px`, maxWidth: 1000, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as const, overflow: 'hidden' }}>{meta.synopsis}</p>
            )}

            {/* progress */}
            {isLive ? (
              cur && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: FLUID ? fontFluid.label : font.label, marginBottom: space.sm }}>
                    <span style={{ color: color.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{cur.title}</span>
                    {nowNext.next && <span style={{ color: color.textMuted }}>{t('player.next')}: {nowNext.next.title}</span>}
                  </div>
                  <Bar value={liveProg} />
                </>
              )
            ) : (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: FLUID ? fontFluid.label : font.label, marginBottom: space.sm, color: color.textSec }}>
                  <span style={{ color: color.text }}>{fmt(headMs)}</span>
                  <span>{duration > 0 ? `−${fmt(remainingMs)}` : ''}</span>
                </div>
                <div style={{ position: 'relative' }}>
                  {scrub != null && <div style={{ ...balao, left: `${Math.min(96, Math.max(4, vodProg * 100))}%` }}>{fmt(headMs)}</div>}
                  <Bar value={vodProg} head focused={cursor === null} onSeek={seekToRatio} />
                </div>
              </>
            )}

            {/* focused-control label (updates in place; no per-button layout shift) */}
            <div style={{ height: 26, textAlign: 'center', marginTop: space.lg, fontSize: FLUID ? fontFluid.label : font.label, fontWeight: font.wSemi, color: color.text }}>{focusedLabel}</div>

            {/* SINGLE control row — one clean left→right sequence you walk with ◀ ▶
                (the two-row split made ▶ jump DOWN to a second row, and ▼ zapped the
                channel instead of reaching it). Transport (skip/play/skip or
                startover/play/live) is enlarged; secondary actions follow. */}
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', marginTop: space.xs, flexWrap: 'wrap' }}>
              {controls.map((c) => (
                <CtrlButton
                  key={c.key}
                  big={c.transport}
                  primary={c.key === 'play'}
                  focused={c.key === cursor}
                  label={c.label}
                  small={FLUID}
                  onHoverFocus={() => setCursor(c.key)}
                  onActivate={() => { setCursor(c.key); activate(c); showOsd(); }}
                >{c.icon}</CtrlButton>
              ))}
            </div>

            {/* Contextual hint: how to WALK the bar once you're in it, else how to
                REACH it (▼) + seek/channel — so the intuitive gesture is always shown.
                Remote-button glyphs (▼ reveal, CH ± channel) only mean anything on a
                real TV remote — mouse/touch/keyboard users already reveal controls
                by moving the mouse/tapping (root tap-to-reveal) and every action here
                has its own labelled, clickable CtrlButton, so no caption is needed. */}
            {naTv && (
              <div style={{ textAlign: 'center', marginTop: space.lg, fontSize: font.caption, color: color.textSec, whiteSpace: 'pre' }}>
                {cursor !== null ? t('player.hintControls') : isLive ? t('player.hintLive') : t('player.hintVod')}
              </div>
            )}
          </div>
        </div>
      )}

      {menu && <TracksMenu menu={menu} rows={menuRows} idx={menuIdx} t={t} onSelectRow={selectRow} onHoverRow={setMenuIdx} onClose={() => { setMenu(null); showOsd(); }} />}
      {miniGuide && channels && channels.length > 0 && (
        <MiniGuide
          channels={channels} idx={mgIdx} currentName={title} title={t('live.channels')}
          onSelect={(c) => { onTuneChannel?.(c); setMiniGuide(false); }}
          onClose={() => { setMiniGuide(false); showOsd(); }}
          closeLabel={t('set.back')}
          onHover={setMgIdx}
        />
      )}

      {/* Up Next — series binge countdown. OK plays it now, Back dismisses. Non-focus
          (the player owns keys), so it's a passive card with OK/Back affordances. */}
      {upNext && (
        // Com a barra na tela o cartão sobe, para não cobrir os botões.
        <div style={osd && !FLUID ? { ...upNextCard, bottom: 380 } : upNextCard} className="hq-fade-in">
          {upNext.poster && (
            <div style={upNextPoster}><img src={upNext.poster} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /></div>
          )}
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={upNextKicker}>{t('player.upNextIn', { n: String(upNext.secs) })}</div>
            <div style={upNextTitleStyle}>{upNext.title}</div>
            <div style={upNextSubStyle}>{upNext.sub}</div>
            <div style={upNextHints}>
              <span
                role="button" tabIndex={0} style={upNextPrimary}
                onClick={() => onUpNextPlay?.()}
                onKeyDown={(e) => { if (e.key === 'Enter') onUpNextPlay?.(); }}
              ><Icon name="play" size={18} />&nbsp;{t('player.upNextPlay')}</span>
              <span
                role="button" tabIndex={0} style={upNextGhost}
                onClick={() => onUpNextCancel?.()}
                onKeyDown={(e) => { if (e.key === 'Enter') onUpNextCancel?.(); }}
              >{t('player.upNextDismiss')}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Para onde o salto vai cair, em cima da cabeça da linha do tempo. */
const balao: React.CSSProperties = {
  position: 'absolute', bottom: 20, transform: 'translateX(-50%)', padding: '4px 14px', borderRadius: radius.md,
  background: '#fff', color: '#0b0b0f', fontSize: FLUID ? 16 : 26, fontWeight: font.wBold, pointerEvents: 'none', whiteSpace: 'nowrap',
};
const upNextCard: React.CSSProperties = {
  position: 'absolute', right: 24, bottom: 24, zIndex: 60, width: 640,
  // Numa tela estreita (celular), quase a largura toda.
  maxWidth: 'calc(100% - 48px)',
  display: 'flex', gap: space.lg, alignItems: 'center', padding: space.lg,
  background: 'rgba(12,13,18,0.96)', border: `1px solid ${color.border}`, borderRadius: radius.lg,
  boxShadow: '0 24px 70px rgba(0,0,0,0.6)',
};
const upNextPoster: React.CSSProperties = { width: 132, height: 76, flex: '0 0 auto', borderRadius: radius.sm, overflow: 'hidden', background: color.surfaceHi };
const upNextKicker: React.CSSProperties = { fontSize: 16, color: color.accent, fontWeight: font.wSemi, letterSpacing: 0.3 };
const upNextTitleStyle: React.CSSProperties = { fontSize: 24, fontWeight: font.wBold, color: color.text, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const upNextSubStyle: React.CSSProperties = { fontSize: 18, color: color.textMuted, marginTop: 2 };
const upNextHints: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: space.md, marginTop: space.md };
const upNextPrimary: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', padding: `${space.sm}px ${space.lg}px`, background: color.accent, color: '#08080b', borderRadius: radius.pill, fontSize: 18, fontWeight: font.wBold, whiteSpace: 'nowrap', cursor: 'pointer', outline: 'none' };
const upNextGhost: React.CSSProperties = { fontSize: 16, whiteSpace: FLUID ? undefined : 'nowrap', color: color.textMuted, cursor: 'pointer', outline: 'none' };

/** A round control button — the app-standard focus signature (white fill + scale +
 *  ring) since the player owns its keys and can't use Norigin FocusButton.
 *  Mouse/touch is a first-class input here too: onClick activates immediately
 *  (no "hover to focus, click to activate" two-step — that's a desktop-only
 *  convention and this app runs on phones/tablets with no hover at all),
 *  onMouseEnter mirrors the remote's Left/Right so a mouse user sees the same
 *  focus ring a D-pad user would land on, and it's tab/keyboard reachable too. */
function CtrlButton({
  focused, primary, big, small, label, onActivate, onHoverFocus, children,
}: {
  focused: boolean; primary?: boolean; big?: boolean; small?: boolean; label: string;
  onActivate: () => void; onHoverFocus: () => void; children: React.ReactNode;
}) {
  // Small = FLUID/phone: the 74/56 TV sizing (tuned for remote-distance reach)
  // eats too much of a ~390px-wide control row — shrink proportionally.
  const size = small ? (big ? 54 : 42) : (big ? 74 : 56);
  return (
    <span
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={focused}
      // ⚠️ `blur()` É O CONSERTO DO "O OK ÀS VEZES NÃO FUNCIONA". Sem ele, um
      // clique deixa `document.activeElement` neste botão PARA SEMPRE (nada no
      // app chamava blur). Daí em diante o handler global desiste de todo ENTER
      // (o alvo tem role="button") e o `onKeyDown` DESTE botão ativa a si
      // mesmo — enquanto o anel de foco visual segue o `focusIdx`, que pode
      // estar em outro lugar. Aperta-se OK e acontece outra coisa.
      onClick={(e) => { (e.currentTarget as HTMLElement).blur(); onActivate(); }}
      onMouseEnter={onHoverFocus}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onActivate(); } }}
      style={{
        margin: `0 ${space.sm}px`, display: 'inline-grid', placeItems: 'center', flexShrink: 0,
        cursor: 'pointer', outline: 'none',
        // ⚠️ O ALVO É O ELEMENTO EXTERNO, NÃO O CÍRCULO. No celular o círculo
        // secundário mede 42px — abaixo dos 44 do HIG da Apple e dos 48dp do
        // Material. O padding aqui leva o ALVO a 44+ sem tocar no desenho: o
        // círculo continua com o mesmo tamanho visual.
        minWidth: 44, minHeight: 44, padding: small ? 1 : 0,
        // Padrão do MobileTabBar:66 — sem isto o Android pinta um retângulo
        // cinza sobre o círculo a cada toque.
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <span style={{
        width: size, height: size, borderRadius: radius.pill, display: 'grid', placeItems: 'center',
        background: focused ? '#fff' : primary ? color.accent : 'rgba(255,255,255,0.14)',
        color: focused ? '#0b0b0f' : '#fff',
        transform: focused ? 'scale(1.08)' : 'none',
        boxShadow: focused ? '0 0 0 4px rgba(255,255,255,0.28)' : 'none',
        transition: 'transform 120ms ease, background 120ms ease',
        willChange: focused ? 'transform' : undefined,
      }}>{children}</span>
    </span>
  );
}

/** A right-edge channel list, windowed around the focused row, that overlays the
 *  playing video so you can switch channels without leaving the stream. */
function MiniGuide({ channels, idx, currentName, title, onSelect, onHover, onClose, closeLabel }: {
  channels: Channel[]; idx: number; currentName: string; title: string;
  onSelect: (c: Channel) => void; onHover: (i: number) => void; onClose: () => void;
  closeLabel: string;
}) {
  const WIN = 9;
  const start = Math.max(0, Math.min(idx - 4, channels.length - WIN));
  const slice = channels.slice(start, start + WIN);
  return (
    <div style={{
      position: 'fixed', top: 0, right: 0, bottom: 0, width: 480, maxWidth: 'calc(100vw - 24px)', zIndex: 50,
      background: 'linear-gradient(to right, rgba(9,10,15,0) 0%, rgba(9,10,15,0.92) 16%, rgba(9,10,15,0.97) 100%)',
      padding: FLUID ? `${space.lg}px ${space.md}px` : `${space.x5}px ${space.x4}px`, display: 'flex', flexDirection: 'column',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.xl }}>
        <div style={{ fontSize: font.caption, fontWeight: font.wBold, letterSpacing: 1.5, textTransform: 'uppercase', color: color.textMuted }}>{title}</div>
        <CloseX onClose={onClose} label={closeLabel} />
      </div>
      {slice.map((c, i) => {
        const real = start + i;
        const focused = real === idx;
        const current = c.name === currentName;
        return (
          <div
            key={`${c.tvg_id || c.name}-${real}`}
            role="button"
            tabIndex={0}
            onClick={() => onSelect(c)}
            onMouseEnter={() => onHover(real)}
            onKeyDown={(e) => { if (e.key === 'Enter') onSelect(c); }}
            style={{
              display: 'flex', alignItems: 'center', height: 64, padding: `0 ${space.md}px`, marginBottom: space.xs, borderRadius: radius.md,
              background: focused ? color.surfaceActive : 'transparent',
              boxShadow: focused ? `0 0 0 2px ${color.accent}` : undefined,
              cursor: 'pointer', outline: 'none',
            }}
          >
            <ChannelLogo name={c.name} logo={c.logo} size={44} radiusPx={8} />
            <span style={{ fontSize: FLUID ? fontFluid.body : 23, color: focused ? '#fff' : color.textSec, marginLeft: space.lg, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{c.name}</span>
            {current && <span style={{ width: 9, height: 9, borderRadius: radius.pill, background: color.live, flexShrink: 0 }} />}
          </div>
        );
      })}
    </div>
  );
}

// ---- pieces -----------------------------------------------------------------

/** Full-screen designed backdrop for loading/error — cinematic gradient + focal
 *  artwork, so the wait feels like part of the title. */
function Backdrop({ poster, isLive, logo, children }: {
  poster?: string | null; isLive: boolean; logo?: string | null; children: React.ReactNode;
}) {
  return (
    <div style={{
      ...FILL, position: 'fixed', display: 'grid', placeItems: 'center', padding: FLUID ? space.lg : 48, textAlign: 'center',
      background: 'radial-gradient(1400px 820px at 50% 12%, rgba(139,92,246,0.16), #08080b 62%)',
    }}>
      {poster && !isLive && (
        <div aria-hidden style={{
          ...FILL,
          backgroundImage: `url(${poster})`, backgroundSize: 'cover', backgroundPosition: 'center',
          filter: 'blur(40px) brightness(0.32)', transform: 'scale(1.15)',
        }} />
      )}
      <div style={{ ...FILL, background: 'linear-gradient(to top, rgba(8,8,11,0.92), rgba(8,8,11,0.45))' }} />
      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        {isLive ? (
          <div style={{
            width: 240, height: 144, borderRadius: radius.lg, marginBottom: space.x4,
            background: color.surface, border: `1px solid ${color.borderHi}`,
            display: 'grid', placeItems: 'center', boxShadow: '0 0 64px rgba(139,92,246,0.28)',
          }}>
            {logo ? <img src={logo} alt="" style={{ maxWidth: '74%', maxHeight: '70%', objectFit: 'contain' }} /> : <Mark size={68} />}
          </div>
        ) : poster ? (
          <img src={poster} alt="" style={{
            maxHeight: 360, maxWidth: 280, objectFit: 'contain', borderRadius: radius.lg,
            marginBottom: space.x4, boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
          }} />
        ) : null}
        {children}
      </div>
    </div>
  );
}

interface TrackRow { kind: 'audio' | 'sub'; index: number | null; label: string; selected: boolean }

function TracksMenu({ menu, rows, idx, t, onSelectRow, onHoverRow, onClose }: {
  menu: { audio: TrackOption[]; text: TrackOption[] };
  rows: TrackRow[]; idx: number;
  t: (k: string, v?: Record<string, string>) => string;
  onSelectRow: (i: number) => void; onHoverRow: (i: number) => void; onClose: () => void;
}) {
  const empty = menu.audio.length <= 1 && menu.text.length === 0;
  // Um filme pode ter vinte legendas: a linha focada tem de ficar à vista.
  const focada = useRef<HTMLDivElement>(null);
  useEffect(() => { focada.current?.scrollIntoView({ block: 'nearest' }); }, [idx]);
  const Row = (row: TrackRow) => {
    const ri = rows.indexOf(row), me = ri === idx;
    return (
      <div
        key={`${row.kind}-${row.index ?? 'off'}`}
        ref={me ? focada : undefined}
        role="button"
        tabIndex={0}
        onClick={() => onSelectRow(ri)}
        onMouseEnter={() => onHoverRow(ri)}
        onKeyDown={(e) => { if (e.key === 'Enter') onSelectRow(ri); }}
        className="hq-gx"
        style={{
          ...gap(space.lg), display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: `${space.md}px ${space.lg}px`, margin: 2, borderRadius: radius.md,
          background: me ? color.surfaceActive : 'transparent',
          boxShadow: me ? `0 0 0 2px ${color.accent}` : undefined,
          cursor: 'pointer', outline: 'none',
        }}
      >
        <span style={{ fontSize: FLUID ? fontFluid.body : 22, color: me ? '#fff' : color.text }}>{row.label}</span>
        {row.selected && <Icon name="check" size={20} strokeWidth={2.4} />}
      </div>
    );
  };
  return (
    // ⚠️ O BACKDROP TEM DE VIVER AQUI, não na raiz da tela. Este `FILL` cobre a
    // janela inteira, então um toque "fora do menu" nunca borbulha até o
    // `onClick` do player — ele para neste elemento. Verifiquei antes de
    // escrever: sem este handler, no celular a ÚNICA saída era escolher uma
    // faixa, porque não há tecla BACK.
    <div style={{ ...FILL, display: 'flex', justifyContent: 'flex-end' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        style={{ ...FILL, background: 'linear-gradient(to right, transparent, rgba(6,7,10,0.86) 45%)' }}
        onClick={onClose}
      />
      <div className="hq-fade-in" style={{
        position: 'relative', width: 540, maxWidth: 'calc(100vw - 32px)', maxHeight: '100%', overflowY: 'auto',
        padding: FLUID ? `${space.lg}px ${space.lg}px` : `${space.x6}px ${space.x6}px`, alignSelf: 'stretch',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: `0 0 ${space.x3}px` }}>
          <h2 style={{ fontSize: FLUID ? fontFluid.h2 : font.h2, fontWeight: font.wBold, margin: 0 }}>{t('player.audioSubs')}</h2>
          <CloseX onClose={onClose} label={t('set.back')} />
        </div>
        {empty && <p style={{ fontSize: FLUID ? fontFluid.body : 22, color: color.textMuted }}>{t('player.noTracks')}</p>}
        {menu.audio.length > 0 && <SectionLabel>{t('player.audio')}</SectionLabel>}
        {rows.filter((x) => x.kind === 'audio').map(Row)}
        {menu.text.length > 0 && <div style={{ marginTop: space.lg }}><SectionLabel>{t('player.subtitles')}</SectionLabel></div>}
        {rows.filter((x) => x.kind === 'sub').map(Row)}
      </div>
    </div>
  );
}

/** O × dos modais — a única saída no toque, onde não existe tecla BACK.
 *
 * ⚠️ EXTRAÍDO DO PADRÃO QUE JÁ EXISTIA (`GuideGrid:259`), não inventado: lá o
 * comentário diz que é *"the ONLY way out on touch"*. O player era a tela que
 * tinha ficado de fora. O círculo mantém os 40px do original; o alvo cresce
 * para 44 pelo padding, que é o mínimo do HIG.
 */
function CloseX({ onClose, label }: { onClose: () => void; label: string }) {
  if (isRealTv()) return null; // o controle não chega aqui, e já tem o Voltar
  return (
    <span
      role="button" tabIndex={0} aria-label={label}
      onClick={(e) => { e.stopPropagation(); (e.currentTarget as HTMLElement).blur(); onClose(); }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClose(); } }}
      style={{
        minWidth: 44, minHeight: 44, display: 'grid', placeItems: 'center', flexShrink: 0,
        cursor: 'pointer', outline: 'none', WebkitTapHighlightColor: 'transparent',
      }}
    >
      <span style={{
        width: 40, height: 40, borderRadius: radius.pill, display: 'grid', placeItems: 'center',
        background: color.surfaceHi, color: color.text,
      }}><Icon name="close" size={20} /></span>
    </span>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: color.textMuted, margin: `${space.md}px 0 ${space.sm}px ${space.lg}px` }}>{children}</div>;
}

function Bar({ value, head, focused, onSeek }: { value: number; head?: boolean; focused?: boolean; onSeek?: (ratio: number, immediate?: boolean) => void }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const ratioFromEvent = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    return r.width > 0 ? Math.max(0, Math.min(1, (clientX - r.left) / r.width)) : 0;
  };
  const dragging = useRef(false);
  const lastRatio = useRef(0);
  // Mouse-hover growth is the other half of the YouTube/Netflix/Apple TV
  // affordance: the thin hairline swells (and the thumb appears/enlarges) the
  // moment the pointer is NEAR it, not only once it's been clicked/focused —
  // that's the cue that tells a mouse user "this is draggable" before they've
  // committed to a click. Touch/remote have no hover, so this is additive,
  // never required (focus/drag already covers those inputs via `focused`).
  const [hover, setHover] = useState(false);
  const active = focused || hover;
  // Press-and-hold → drag → release-to-land, exactly like YouTube/Netflix/
  // Apple TV: DOWN jumps there right away (a quick tap should feel instant),
  // MOVE only updates the live preview (non-immediate — see commitSeek's
  // comment for why continuously re-seeking an HLS stream per pixel would
  // stutter/rebuffer), and UP always lands a real seek immediately at
  // whatever point the finger/mouse was released on, however briefly it
  // paused there.
  const onPointerDown = onSeek ? (e: React.PointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const r = ratioFromEvent(e.clientX);
    lastRatio.current = r;
    onSeek(r, true);
  } : undefined;
  const onPointerMove = onSeek ? (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const r = ratioFromEvent(e.clientX);
    lastRatio.current = r;
    onSeek(r);
  } : undefined;
  const endDrag = onSeek ? () => {
    if (!dragging.current) return;
    dragging.current = false;
    onSeek(lastRatio.current, true);
  } : undefined;
  const onPointerUp = endDrag;
  const onPointerCancel = endDrag;
  return (
    <div
      ref={trackRef}
      role={onSeek ? 'slider' : undefined}
      aria-valuemin={onSeek ? 0 : undefined}
      aria-valuemax={onSeek ? 100 : undefined}
      aria-valuenow={onSeek ? Math.round(value * 100) : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onMouseEnter={onSeek ? () => setHover(true) : undefined}
      onMouseLeave={onSeek ? () => setHover(false) : undefined}
      style={{
        position: 'relative', height: head ? (active ? 8 : 6) : 6,
        // `backgroundColor`, nunca `background`: o atalho, ao mudar com o foco, apaga o
        // `backgroundClip` abaixo e a linha vira uma caixa cinza de 36px.
        backgroundColor: active ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.28)', borderRadius: 3,
        cursor: onSeek ? 'pointer' : undefined,
        // ⚠️ SEM ISTO O ARRASTO É CANCELADO PELO NAVEGADOR. Um gesto horizontal
        // num elemento sem `touchAction` é interpretado como pan/scroll da
        // página, e o browser dispara `pointercancel` no meio — o usuário
        // arrasta e o cursor "escapa" da mão. `GuideGrid:grid` já fazia isto
        // pelo mesmo motivo. Só quando é arrastável: numa barra decorativa
        // (o ao vivo, sem `onSeek`) bloquear o gesto não teria propósito.
        touchAction: onSeek ? 'none' : undefined,
        transition: 'height 120ms ease, background 120ms ease',
        // A generous invisible hit area (the visual bar is thin; a mouse/touch
        // target that thin fails the ~40px minimum tap-target guidance) — padding
        // via a taller transparent box instead of touch-action tricks, so it works
        // the same for mouse drag and touch drag. `content-box` clip is the key:
        // it keeps the visible track background confined to the thin bar itself
        // (the `height` above), NOT the padded hit area — `padding-box` (the bug
        // this replaced) painted the translucent fill across the full ~34px
        // padded box too, which read as a big rounded rectangle/pill sitting
        // behind the real bar instead of one clean thin line (YouTube/Netflix/
        // Apple TV all show a single hairline track, never a boxed one).
        ...(onSeek ? { padding: '14px 0', margin: '-14px 0', backgroundClip: 'content-box' } : null),
      }}
    >
      <div style={{ height: '100%', background: color.accent, borderRadius: 3, transformOrigin: 'left', transform: `scaleX(${value})`, transition: 'transform 80ms linear' }} />
      {head && (
        <div style={{
          position: 'absolute', top: '50%', left: `${value * 100}%`, width: active ? 22 : 14, height: active ? 22 : 14,
          borderRadius: radius.pill, background: '#fff', transform: 'translate(-50%, -50%)',
          boxShadow: focused ? `0 0 0 5px ${color.accent}55, 0 0 16px ${color.accent}` : hover ? `0 0 0 4px rgba(0,0,0,0.45)` : '0 0 0 4px rgba(0,0,0,0.35)',
          transition: 'width 120ms ease, height 120ms ease',
          pointerEvents: 'none',
        }} />
      )}
    </div>
  );
}

function pill(primary: boolean): React.CSSProperties {
  return {
    ...gap(8), display: 'inline-flex', alignItems: 'center', padding: '14px 30px', borderRadius: radius.pill,
    fontSize: 24, fontWeight: 600,
    background: primary ? color.surfaceActive : color.surface,
    border: `1px solid ${primary ? color.accent : color.border}`,
    color: primary ? color.accentBright : color.text,
  };
}
