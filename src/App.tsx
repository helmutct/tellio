/**
 * App shell — a complete IPTV client, fully D-pad operable.
 *
 *   sem lista  → SuaLista (o celular lê um QR, ou digita-se aqui)
 *   browse     → an adaptive Home + Live TV + (capability-gated) Movies / Series
 *                + Guide + Settings, in a left nav rail. Title/Actor detail pages
 *                stack ON TOP of a section; Back pops them, then returns to the rail.
 *   player     → AVPlay + now/next (live) or resume/scrub (VOD), honest states.
 *
 * Navigation is data-driven from one `navRoutes` list (computed from the active
 * source's capabilities), so the rail order + D-pad wiring + Back ladder all
 * follow it — adding a section is one entry. The live-TV + player engine is the
 * proven one from the reliability work, unchanged.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { setFocus, getCurrentFocusKey, doesFocusableExist, pause, resume } from '@noriginmedia/norigin-spatial-navigation';
import { envelopeForChannel, fetchEpgCached, listSources, playTimeshift, refreshAccount } from './lib/api';
import { clearAllCaches, sweepOrphans } from './lib/cacheRegistry';
import { reapCrashCookie } from './lib/avplayCrash';
import { recordPerf, initPerfHud } from './lib/perfHud';
import { decidePreview } from './lib/previewPref';
import { derivePreviewState } from './lib/previewState';
import { loadChannels, loadHead } from './lib/sources';
import { reconcileChannels } from './lib/reconcileChannels';
import { vodPlay, fetchVodInfo, fetchSeriesDetail } from './lib/vod';
import { esquecerTudo, trocarLista } from './lib/trocarLista';
import { useControle } from './lib/controle/useControle';
import type { Acao } from './lib/controle/protocolo';
import { getLocale, t as traduzir, useT } from './lib/i18n';
import type {
  Channel, MediaEnvelope, OwnedTitle, Programme, SeriesEpisode, UserSource, VodContent, VodItem, VodVersion,
} from './lib/types';
import { createPlayer, hasTizenAvplay } from './player/createPlayer';
import type { PlayerStatus, PlayerErrorCode } from './player/TvPlayer';
import { apertar, KEY, useRemoteKey } from './lib/remote';
import { consumeBack } from './lib/backGuard';
import { NavRail, type NavRoute } from './ui/NavRail';
import { MobileTabBar } from './ui/MobileTabBar';
import { Icon, type IconName } from './ui/Icon';
import { Spinner } from './ui/Spinner';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { TrailerOverlay } from './ui/TrailerOverlay';
import { getResume, saveProgress, markWatched, rememberMedia, removeResume, type ResumeListItem, type ResumeMeta } from './lib/resume';
import type { MyListItem } from './lib/mylist';
import { toggleFavorite, channelKeyOf, useIsFavorite } from './lib/favorites';
import { markFailure, clearFailure, reconcileSourceRefresh } from './lib/playFailures';
import { recordRecentChannel } from './lib/recentChannels';
import { listReminders, type Reminder } from './lib/reminders';
import { focusWhenReady } from './lib/focus';
import { useDetailStack } from './lib/useDetailStack';
import { useNavDrawer } from './lib/useNavDrawer';
import { DiscoverScreen } from './screens/DiscoverScreen';
import { Tv } from './screens/Tv';
import { VodScreen } from './screens/VodScreen';
import { You } from './screens/You';
import { TitleScreen } from './screens/TitleScreen';
import { ActorScreen } from './screens/ActorScreen';
import { SearchScreen } from './screens/SearchScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { PlayerScreen, type PlayerMeta } from './screens/PlayerScreen';
import { enrichTitle } from './lib/enrich';
import { PlayerErrorBoundary } from './ui/PlayerErrorBoundary';
import { SuaLista } from './screens/SuaLista';
import { AvisoDaLista, avisoDaLista, useLista } from './ui/AvisoDaLista';
import { nowNextLater } from './lib/guide';
import { atualizarCatalogo, atualizarCatalogoSeVelho } from './lib/provedor/catalogoCliente';
import { lerLista } from './lib/provedor/fonte';
import { oQueReler } from './lib/provedor/validade';
import { PedidoDoCelular } from './ui/PedidoDoCelular';
import { isTouchMobile } from './webShell/deviceClass';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { navHistory } from './lib/nav/history';
import { langTile, searchKey, tvGroup, vodItem } from './lib/focusKeys';
import { buildMobileNavItems } from './lib/mobileNav';
import { pathFor, parsePath, type Route } from './lib/nav/routes';

type Mode = 'loading' | 'lista' | 'browse' | 'player';
// ⚠️ `partial` = A HOME TEM CONTEÚDO, MAS A LISTA NÃO ESTÁ COMPLETA.
//
// Existe porque a Home passa a pintar com a vitrine do cache (≤48 canais, ~36 ms
// na TV) enquanto a lista inteira ainda está sendo desserializada (medido: 590 a
// 3386 ms para 2207 canais). Para a Home isso basta — ela mostra 24 por fileira.
//
// Mas Tv/Search/You/Player VARREM a lista inteira, e uma lista de 48 os engana em
// SILÊNCIO: a Tv mostraria ~4 gêneros em vez de ~12, e a Search diria "Nenhum
// resultado" e pararia lá. Pior que lento. Por isso eles tratam `partial` como
// `loading` — a alternativa seria dar vocabulário parcial a quatro telas.
type LoadStatus = 'loading' | 'partial' | 'ready' | 'empty' | 'error';

// Every use of this below gates BROWSER-HISTORY behaviour (routing Back
// through `popstate`, honouring an initial deep link, keeping ?q= in the URL).
// Named for that, not `HAS_HISTORY_API`: Android TV ships this same bundle and DOES
// have a working History API, so "is the web build" and "is a plain browser"
// are different questions. For the latter — hiding an affordance a TV cannot
// use, like Share — use `isBrowserWeb()`, which is runtime and excludes
// Android TV. See `webShell/deviceClass.ts` for the three bugs that came from
// asking one and meaning the other.
const HAS_HISTORY_API = __TELLIO_PLATFORM__ === 'web';
// Computed once (see `isTouchMobile`'s own doc — pointer/touch capability
// doesn't change at runtime): true on a real phone/tablet, native app or
// mobile browser, in EITHER orientation — swaps the left NavRail for a
// bottom MobileTabBar and lets every screen use its real (fluid) content
// inset instead of the fixed `RAIL_W` TV offset. Always false on Tizen/TV
// and on desktop, so nothing changes for those.
const FLUID = isTouchMobile();

const CHANNEL_LOAD_TIMEOUT_MS = 15000;
// How long a channel must stay focused before its live preview commits (see
// requestPreview) — fast fly-bys during surfing never pay the stream-open cost.
const PREVIEW_REST_MS = 2000;
const UPNEXT_LEAD_S = 15; // show the "Up Next" card in the last N seconds of an episode

declare global {
  interface Window {
    __tellioBootLog?: (m: string) => void;
    __tellioAppReady?: boolean;
  }
}

const NAV_ICON: Record<NavRoute, IconName> = {
  discover: 'home', tv: 'tv', movies: 'film', series: 'series', search: 'search', mylist: 'bookmark', settings: 'settings',
};

/** Splits a `pathname + search` string (as stored/read by `navHistory`) into
 *  the two parts `parsePath` expects — plain string ops, no URL base needed
 *  since these are always same-origin, root-relative paths. */
function splitPath(path: string): [string, string] {
  const i = path.indexOf('?');
  return i < 0 ? [path, ''] : [path.slice(0, i), path.slice(i)];
}

/** Classify a VOD resolve/play failure into the player's error class so the error
 *  screen shows honest, source-attributing copy (auth / unreachable / provider-down)
 *  instead of a flat "generic". Reuses the existing player.err.* messages. */
function vodErrCode(e: unknown): PlayerErrorCode {
  const m = String((e as Error)?.message || e || '').toLowerCase();
  if (m.includes('401') || m.includes('403')) return 'forbidden';
  if (m.includes('404') || m.includes('410')) return 'unreachable';
  if (m.includes('500') || m.includes('502') || m.includes('503') || m.includes('504') || m.includes('timeout')) return 'offline';
  return 'generic';
}

/** Todos os episódios em ordem, para "próximo" atravessar o fim da temporada. */
function nomeDoEpisodio(serie: string, t?: number | null, e?: number | null, titulo?: string): string {
  return [serie, t != null && e ? traduzir('title.sxe', { s: String(t), e: String(e) }) : '', titulo].filter(Boolean).join(' · ');
}
function filaDeEpisodios(t: Record<string, SeriesEpisode[]>): SeriesEpisode[] {
  return Object.keys(t).sort((a, b) => Number(a) - Number(b)).flatMap((k) => t[k]);
}

export function App() {
  const t = useT();
  useLista(); // a conta pode vencer ou ser renovada com o player aberto
  const [mode, setMode] = useState<Mode>('loading');
  const [section, setSection] = useState<NavRoute>('discover');
  const modoRef = useRef(mode); modoRef.current = mode;
  const secaoRef = useRef(section); secaoRef.current = section;
  const [exitPrompt, setExitPrompt] = useState(false);
  // Live-event reminder nudge: a banner shown while the app is open when a
  // reminded programme is about to air (the TV's in-app analog of the phone push).
  const [nudge, setNudge] = useState<Reminder | null>(null);
  const nudgeDismissed = useRef<Set<string>>(new Set());
  const [exitFocus, setExitFocus] = useState<'cancel' | 'confirm'>('cancel');
  const [trailerKey, setTrailerKey] = useState<string | null>(null);
  const {
    detail, top, topKey, topRestoreFocus, sectionRestoreFocus, clearSectionRestore,
    // Raw (URL-agnostic) stack mutators. Kept private under this name — normal
    // in-app navigation uses the URL-syncing wrappers (openTitle/openActor/
    // openOwned) defined below; these raw ones are used ONLY by the popstate
    // handler (applyRoute), which must never push ANOTHER history entry in
    // response to a URL the browser already navigated to.
    openTitle: pushTitleRaw, openActor: pushActorRaw, openOwned: pushOwnedRaw,
    popDetail, clearDetail, voltarPara,
  } = useDetailStack();
  // Web-only: the query the URL's `/search?q=` route was opened with — read
  // once by SearchScreen to seed its own state (see initialQuery prop below).
  const [searchQuery, setSearchQuery] = useState<string | undefined>(undefined);
  // Mirrors `mode` into a ref so callbacks that don't want `mode` as a dependency
  // (playChannel/playMovie/playEpisode — already large, dependency-sensitive
  // callbacks) can still read the CURRENT mode synchronously, to decide whether
  // a play action is a fresh "enter the player" (push a new URL entry) or a
  // "still in the player, switching to something else" step (replace it —
  // channel-surfing/binge auto-advance shouldn't spam Back history).
  const modeRef = useRef<Mode>('loading');
  useEffect(() => { modeRef.current = mode; }, [mode]);
  // Push a NEW history entry when entering the player from browse (so Back
  // returns to wherever you launched playback from); REPLACE the current one
  // when already playing (channel-surfing, binge auto-advance, catch-up
  // switching) — those are lateral steps, not "go deeper" ones, and pushing a
  // new entry per channel flip would make Back utterly useless (dozens of
  // dead entries to click through). Web-only in effect (no-op adapter off-web).
  const syncWatchUrl = useCallback((path: string) => {
    if (modeRef.current === 'player' || navHistory.current().startsWith('/watch/')) navHistory.replace(path); else navHistory.push(path);
  }, []);
  const [sources, setSources] = useState<UserSource[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [activeSource, setActiveSource] = useState<UserSource | null>(null);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [playing, setPlaying] = useState<Channel | null>(null);
  // Last-channel toggle: the channel watched BEFORE the current one (cable-box
  // "previous channel"). lastChannelRef holds the current channel; prevChannel is
  // the one before it (drives the player's "Canal anterior" action).
  const lastChannelRef = useRef<Channel | null>(null);
  const [prevChannel, setPrevChannel] = useState<Channel | null>(null);
  // Full-screen FOCUS PREVIEW: as you move across channels on Home, the focused
  // channel's live video plays FULL-SCREEN behind the UI (debounced). previewing
  // != null drives the page transparency over the video plane + the scrim. OK
  // promotes it to the full player (same engine, no replay hiccup).
  const [previewing, setPreviewing] = useState<Channel | null>(null);
  // The focused channel was deliberately NOT auto-previewed (Stalker / HLS / learned
  // slow) → drives the "press OK to watch" affordance instead of a blank info hero.
  const [previewSkipped, setPreviewSkipped] = useState(false);
  const previewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The envelope id (`sourceId:tvg_id|name`) of whichever channel is CURRENTLY
  // committed into `previewing` (native open already fired, playing or still
  // loading) — set the instant requestPreview's timer commits, cleared by
  // stopPreview. Lets requestPreview tell "same channel, redundant re-arm
  // (e.g. a resize re-preview call)" apart from "focus genuinely moved to a
  // different channel while the old one was still loading/playing" — only
  // the latter must tear the old preview down immediately (see requestPreview).
  const previewingKey = useRef<string | null>(null);
  // Favorite state for the channel currently on screen (reactive) + its toggle —
  // wired into the player OSD so you favorite the channel you're watching.
  const playingFav = useIsFavorite(activeSource?.source_id ?? '', playing ? channelKeyOf(playing) : '');
  const togglePlayingFav = useCallback(() => {
    if (activeSource && playing) void toggleFavorite(activeSource.source_id, playing);
  }, [activeSource, playing]);
  const [nowNext, setNowNext] = useState<{ now?: Programme; next?: Programme }>({});
  const [pstatus, setPstatus] = useState<PlayerStatus>({ phase: 'connecting' });
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playerIsLive, setPlayerIsLive] = useState(true);
  const loadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastContentFocus = useRef<string | null>(null);
  // True when we left the TV page to play a channel — so returning from the player
  // restores the channel/category you were on, instead of resetting to the first.
  const tvReturnRef = useRef(false);
  const mediaKeyRef = useRef<string | null>(null);
  const isLiveRef = useRef(true);
  const isChannelRef = useRef(false);
  const positionRef = useRef(0);
  const durationRef = useRef(0);
  const watchedRef = useRef(false);
  const lastSaveRef = useRef(0);
  const exitPlayerRef = useRef<() => void>(() => {});
  const requestExitRef = useRef<() => void>(() => {});
  // Series binge queue — the ordered episode list + current index for the CURRENT play,
  // so onEnded auto-advances to the next episode (Netflix/Prime "up next") instead of
  // dropping back to browse. Null for movies / live / a resumed single episode.
  // A ficha do que está tocando (filme/episódio), para o OSD do player mostrar a
  // classificação, o ano e os gêneros no começo — o "16 · violência" do Netflix — e a
  // sinopse na pausa. Vem do cache do TMDB que a página do título já encheu; a ficha
  // que chega depois de trocar de título é descartada pelo contador.
  const [vodMeta, setVodMeta] = useState<PlayerMeta | null>(null);
  const vodMetaVez = useRef(0);
  const buscarVodMeta = useCallback((nome: string, opts: Parameters<typeof enrichTitle>[1]) => {
    const vez = ++vodMetaVez.current;
    setVodMeta(null);
    void enrichTitle(nome, opts).then((e) => {
      if (!e || vez !== vodMetaVez.current) return;
      setVodMeta({
        rating: e.rating ?? null, year: e.year ?? null, genres: e.genres, synopsis: e.overview ?? null,
        ageRating: e.age_rating ?? null, ageRatingCountry: e.age_rating_country ?? null, ageRatingDescriptors: e.age_rating_descriptors ?? [],
      });
    });
  }, []);
  const episodeQueueRef = useRef<{ list: SeriesEpisode[]; index: number; name: string; cover: string | null; tmdbId: number | null; seriesId: string | null } | null>(null);
  const advanceEpisodeRef = useRef<(passo?: 1 | -1) => boolean>(() => false);
  // "Up Next" countdown card near the end of a queued episode (Netflix/Apple/Prime): OK
  // plays the next episode now, Back dismisses (then the episode just finishes → browse).
  const [upNext, setUpNext] = useState<{ title: string; sub: string; secs: number; poster: string | null } | null>(null);
  const upNextRef = useRef<typeof upNext>(null);
  const upNextCancelledRef = useRef(false);
  // The movie currently playing, by its POSTER identity (source + item id) — so a
  // terminal failure badges the right card. Null for live + series (no poster-play).
  const vodCardRef = useRef<{ sourceId: string; itemId: string } | null>(null);

  // Capability-gated nav routes — the single source of truth for the rail order,
  // D-pad wiring, and the Back ladder.
  // Lista M3U também tem filmes e séries quando os traz; `has_vod`/`has_series` dizem se trouxe.
  const vodCapable = activeSource?.kind === 'xtream' || activeSource?.kind === 'm3u';
  const hasVod = vodCapable && activeSource?.has_vod !== false;
  const hasSeries = vodCapable && activeSource?.has_series !== false;
  // Slim, Netflix-style destinations: Home · TV · Movies · Series · Search · You
  // (+ Settings pinned). The guide IS the TV destination (no separate grid/guide).
  const navRoutes = useMemo<NavRoute[]>(() => [
    'discover', 'tv',
    ...(hasVod ? ['movies' as const] : []),
    ...(hasSeries ? ['series' as const] : []),
    'search', 'mylist',
    'settings',
  ], [hasVod, hasSeries]);

  const firstFocusKey = useCallback((r: NavRoute): string => {
    // Home + You compose their first rail from whatever exists, so resolve to the
    // first card actually present right now.
    if (r === 'discover') {
      return ['discover-iptv-setup', 'live-0', 'cont-0', 'prox-0', 'mlh-0', 'ch-1-0', 'ch-2-0', 'ch-0-0', 'cr0-0'].find((k) => doesFocusableExist(k)) ?? 'discover-iptv-setup';
    }
    if (r === 'mylist') {
      return ['you-cont-0', 'you-ml-0', 'ch-0-0', 'you-rem-0', 'ch-1-0'].find((k) => doesFocusableExist(k)) ?? 'you-ml-0';
    }
    // Tv chips are keyed by GROUP KEY, not by index, and the first group is
    // whichever of fav/rec/all exists — `Tv.tsx` pushes favourites and recents
    // ahead of "all" when the user has any. So probe those three rather than
    // guessing a position: the old `tv-grp-0` matched a group literally named
    // "0" and therefore never resolved at all.
    if (r === 'tv') {
      return (
        ['tv-iptv-setup', tvGroup('fav'), tvGroup('rec'), tvGroup('all')].find((k) => doesFocusableExist(k))
        ?? tvGroup('all')
      );
    }
    return ({
      search: searchKey(0),
      // `gc-{row}-{col}` — the first poster in the grid. Was `vod0-0`, which
      // no screen has ever emitted.
      movies: vodItem(0, 0),
      series: vodItem(0, 0),
      settings: langTile(getLocale()),
    } as Record<'search' | 'movies' | 'series' | 'settings', string>)[r];
  }, []);

  // True only on a plain section (not a detail page / player / modal) — gates the
  // nav drawer + the Back ladder.
  // Só depois de um Voltar: o item que a pessoa tinha aberto nesta página.
  const restaurar = navHistory.foco() ?? (detail.length ? topRestoreFocus : sectionRestoreFocus);
  const inSection = mode === 'browse' && detail.length === 0 && !exitPrompt && !trailerKey;
  const { railOpen, setRailOpen, closeRail, openRail } = useNavDrawer({ section, navRoutes, firstFocusKey, inSection, lastContentFocus });

  const [player] = useState(() => createPlayer({
    onStatus: (s) => setPstatus(s),
    onTimeUpdate: (ms) => {
      setPosition(ms);
      positionRef.current = ms;
      if (isLiveRef.current || !mediaKeyRef.current) return;
      const dur = durationRef.current;
      const now = Date.now();
      if (now - lastSaveRef.current > 10_000) { lastSaveRef.current = now; saveProgress(mediaKeyRef.current, ms, dur); }
      if (dur > 0 && !watchedRef.current && ms / dur >= 0.9) { watchedRef.current = true; markWatched(mediaKeyRef.current); }
      // UP NEXT: in the last UPNEXT_LEAD_S of a queued episode, surface the next-episode
      // card with a live, position-driven countdown (buffering pauses it too).
      const q = episodeQueueRef.current;
      const nx = q ? q.list[q.index + 1] : null;
      if (nx && !upNextCancelledRef.current && dur > 0) {
        const remS = Math.ceil((dur - ms) / 1000);
        if (remS >= 1 && remS <= UPNEXT_LEAD_S) {
          if (!upNextRef.current || upNextRef.current.secs !== remS) {
            const v = { title: nx.title || q!.name, sub: t('title.sxe', { s: String(nx.season), e: String(nx.episode) }), secs: remS, poster: q!.cover };
            upNextRef.current = v; setUpNext(v);
          }
        } else if (upNextRef.current) { upNextRef.current = null; setUpNext(null); }
      } else if (upNextRef.current) { upNextRef.current = null; setUpNext(null); }
    },
    onEnded: () => {
      if (mediaKeyRef.current && !isLiveRef.current) markWatched(mediaKeyRef.current);
      upNextRef.current = null; setUpNext(null);
      // Binge: unless the user dismissed the Up Next card, roll straight into the next
      // queued episode. Otherwise leave the player.
      if (!upNextCancelledRef.current && advanceEpisodeRef.current()) return;
      // Pelo mesmo caminho do Voltar. Sair direto deixava `/watch` no histórico, e o
      // Voltar seguinte recomeçava o filme que tinha acabado.
      requestExitRef.current();
    },
    // Heal ladder rung 5 (live channels): a feed that looks rotted (IPTV URLs
    // rotate) gets ONE source refresh + a fresh envelope for the same channel.
    healSource: async (env) => {
      const sid = env.sourceId;
      if (!sid || !env.isLive) return null;
      try {
        const [fonte] = await listSources();
        if (!fonte) return null;
        const fresh = await loadChannels(fonte, true);
        const chId = env.id.startsWith(`${sid}:`) ? env.id.slice(sid.length + 1) : '';
        // O número do canal muda quando o provedor o recria; o nome fica.
        const c = fresh.find((x) => x.tvg_id === chId) || fresh.find((x) => x.name === env.title);
        return c ? envelopeForChannel(c, sid) : null;
      } catch { return null; }
    },
    // Timing events → the on-device perf HUD (inert until toggled). Same events the
    // dev mock-harness reads — one source of truth for open-block + first-frame.
    onPerf: (p) => recordPerf(p),
  }));

  // Failed-media marks: when a LIVE channel's playback terminally fails, note it
  // (its card shows a non-blocking "couldn't play" badge); a successful play of the
  // same channel clears it. Device-local, always re-triable, self-clearing.
  useEffect(() => {
    if (!playing) return;
    // A movie → badge its poster (source + item id), independent of the synthetic
    // `playing` channel VOD playback sets.
    const vk = vodCardRef.current;
    if (vk) {
      if (pstatus.phase === 'error') markFailure(vk.sourceId, vk.itemId, pstatus.errorCode ?? 'generic');
      else if (pstatus.phase === 'playing') clearFailure(vk.sourceId, vk.itemId);
      return;
    }
    // A series episode or a replay → nothing to badge.
    if (!isChannelRef.current) return;
    const sid = playing.source_id || activeSource?.source_id;
    if (!sid) return;
    const cid = channelKeyOf(playing);
    // Canal que não abre pode ser assinatura vencida: pergunta, para a mensagem dizer isso.
    if (pstatus.phase === 'error' && Date.now() / 1000 - (lerLista()?.contaEm ?? 0) > 300) void refreshAccount();
    if (pstatus.phase === 'error') markFailure(sid, cid, pstatus.errorCode ?? 'generic');
    else if (pstatus.phase === 'playing') clearFailure(sid, cid);
  }, [pstatus.phase, pstatus.errorCode, playing, activeSource]);

  useEffect(() => {
    try { window.__tellioBootLog?.('app mounted'); } catch { /* noop */ }
    window.__tellioAppReady = true;
    sweepOrphans(); // reclaim quota from dead cache keys (one-time, version-gated)
    reapCrashCookie(); // if the app was OS-killed mid-open, mark that channel an avplay-crasher
    initPerfHud();  // on-device perf overlay (inert until window.__togglePerfHud())
    // Dev escape hatch: clear regenerable caches (keeps pairing/lists) from the TV's
    // remote web-inspector — `window.__tellioClearCaches(); location.reload()`.
    try { (window as unknown as { __tellioClearCaches?: () => void }).__tellioClearCaches = clearAllCaches; } catch { /* noop */ }

    void listSources().then((l) => {
      if (l.length) { setMode('browse'); void loadSources(); } else setMode('lista');
    });

    return () => {
      player.destroy();
      if (loadTimer.current) clearTimeout(loadTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadSources() {
    const mark = (m: string) => { try { window.__tellioBootLog?.(m); } catch { /* noop */ } };
    // ⚠️ PINTAR ANTES DA REDE. Nesta TV um pedido custa 1,5-2,2 s e ler a lista
    // inteira do IndexedDB até 3,4 s; a vitrine em localStorage custa 7 ms.
    const [fonte] = await listSources();
    setSources(fonte ? [fonte] : []);
    setActiveSource(fonte ?? null);
    if (!fonte) { setMode('lista'); mark('pronto'); return; }
    lastContentFocus.current = null;
    setLoadStatus('loading');
    if (loadTimer.current) clearTimeout(loadTimer.current);
    loadTimer.current = setTimeout(() => setLoadStatus((st) => (st === 'loading' ? 'error' : st)), CHANNEL_LOAD_TIMEOUT_MS);
    // A lista pode ter sido trocada enquanto a leitura corria: o que chega
    // atrasado é de outra conta e não pode pintar.
    const vale = async () => (await listSources())[0]?.source_id === fonte.source_id;
    const mostrar = (cs: Channel[]) => {
      // ⚠️ RECONCILIAR, não substituir: a lista completa não pode reordenar o
      // que já está na tela sob o cursor.
      setChannels((shown) => reconcileChannels(shown, cs));
      setLoadStatus(cs.length > 0 ? 'ready' : 'empty');
    };
    try {
      const head = await loadHead(fonte);
      if (!await vale()) return;
      if (head.length) { setChannels(head); setLoadStatus('partial'); mark(`canais: head ${head.length}`); mark('pronto'); }
      const todos = await loadChannels(fonte);
      if (!await vale()) return;
      mostrar(todos);
      mark(`canais: full ${todos.length}`);
      reconcileSourceRefresh(fonte.source_id, fonte.last_refresh_at);
      void reler();
    } catch {
      setLoadStatus((st) => (st === 'partial' ? st : 'error'));
    } finally {
      abriu.current = true;
      if (loadTimer.current) clearTimeout(loadTimer.current);
      mark('pronto');
    }
  }

  const abriu = useRef(false); // antes disto a lista guardada ainda está entrando na tela
  const relendo = useRef<Promise<boolean> | null>(null);
  const tentouEm = useRef(0);
  /** Relê conta, canais e catálogo quando estão velhos, por trás do que está na tela.
   *  `agora`: o botão de Ajustes, que não olha a idade. Devolve se deu certo. */
  const reler = useCallback((agora = false): Promise<boolean> => {
    if (relendo.current) return relendo.current;
    const p = (async () => {
      const l = lerLista();
      if (!l) return false;
      const velho = oQueReler(l, Date.now() / 1000);
      const renovou = (agora || velho.conta) && await refreshAccount();
      let ok = true;
      // Sem rede, fica o que está guardado, e a próxima tentativa espera meia hora.
      if (agora || renovou || (velho.canais && Date.now() - tentouEm.current > 30 * 60_000)) {
        tentouEm.current = Date.now();
        const [fonte] = await listSources();
        const novos = fonte ? await loadChannels(fonte, true).catch(() => []) : [];
        ok = novos.length > 0;
        if (ok && lerLista()?.id === l.id) {
          // Com canais à vista nada muda de lugar; fora dali a lista nova entra inteira, sem os que saíram.
          const aVista = modoRef.current !== 'browse' || secaoRef.current === 'discover' || secaoRef.current === 'tv';
          setChannels((antes) => (aVista ? reconcileChannels(antes, novos) : novos));
          setLoadStatus('ready');
        }
      }
      await (agora ? atualizarCatalogo() : atualizarCatalogoSeVelho()).catch(() => { ok = false; });
      return ok;
    })().finally(() => { relendo.current = null; });
    relendo.current = p;
    return p;
  }, []);
  // A TV fica dias com o app aberto. Nada disso roda com vídeo em tela cheia: a TV tem pouca memória.
  useEffect(() => {
    if (mode !== 'browse') return;
    const ve = () => { if (!document.hidden && abriu.current) void reler(); };
    const id = setInterval(ve, 5 * 60_000);
    document.addEventListener('visibilitychange', ve);
    ve();
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', ve); };
  }, [mode, reler]);

  // Uma lista foi aceita (por aqui, pelo celular ou por arquivo): começa do zero com ela.
  const usarLista = useCallback((l: Parameters<typeof trocarLista>[0]) => {
    trocarLista(l);
    exitPlayerRef.current();
    setChannels([]); setPrevChannel(null); lastChannelRef.current = null;
    clearDetail(); setSection('discover');
    navHistory.replace(pathFor({ kind: 'section', section: 'discover' }));
    setMode('browse');
    void loadSources();
  }, [clearDetail]);

  // --- Playback ---------------------------------------------------------------

  const playChannel = useCallback((c: Channel) => {
    // Unified library: play with the CHANNEL's own source (its provider's creds),
    // falling back to the active source. Without ANY source we can't play.
    const sid = c.source_id || activeSource?.source_id;
    if (!sid) return;
    // Entering full screen: cancel any pending/active focus-preview (the same
    // engine takes over full-screen below).
    if (previewTimer.current) { clearTimeout(previewTimer.current); previewTimer.current = null; }
    setPreviewing(null); // the same AVPlay engine takes over full-screen below
    tvReturnRef.current = true; // returning from this play restores the TV page's place
    lastContentFocus.current = getCurrentFocusKey() || lastContentFocus.current;
    mediaKeyRef.current = null; isLiveRef.current = true; isChannelRef.current = true;
    watchedRef.current = false; positionRef.current = 0; durationRef.current = 0;
    vodCardRef.current = null; // live isn't VOD
    setPlayerIsLive(true); setPosition(0); setDuration(0);
    setPstatus({ phase: 'connecting' });
    player.mount();
    player.play(envelopeForChannel(c, sid));
    // Track previous channel for the last-channel toggle (don't record re-tuning
    // the same channel as its own "previous").
    if (lastChannelRef.current && (lastChannelRef.current.tvg_id || lastChannelRef.current.name) !== (c.tvg_id || c.name)) {
      setPrevChannel(lastChannelRef.current);
    }
    lastChannelRef.current = c;
    setPlaying(c);
    setMode('player');
    syncWatchUrl(pathFor({ kind: 'watch-live', tvgId: c.tvg_id || c.name }));
    recordRecentChannel(sid, c);
    if (c.tvg_id) {
      const start = Math.floor(Date.now() / 1000);
      fetchEpgCached(sid, c.tvg_id, start - 86400, start + 86400)
        .then((progs) => {
          const now = progs.find((p) => start >= p.start_epoch && start < p.stop_epoch);
          const next = progs.find((p) => p.start_epoch >= (now?.stop_epoch ?? start));
          setNowNext({ now, next });
        })
        .catch(() => setNowNext({}));
    } else { setNowNext({}); }
  }, [activeSource, player, syncWatchUrl]);

  // Quem deixa o canal ligado vê um programa acabar e outro começar.
  useEffect(() => {
    const c = playing as Channel | null;
    if (mode !== 'player' || !playerIsLive || !isChannelRef.current || !c?.tvg_id) return;
    const sid = c.source_id || activeSource?.source_id;
    const id = setInterval(() => {
      const s = Math.floor(Date.now() / 1000);
      if (!sid || (nowNext.now && nowNext.now.stop_epoch > s)) return;
      fetchEpgCached(sid, c.tvg_id, s - 86400, s + 86400).then((progs) => {
        const { now, next } = nowNextLater(progs, s);
        if (lastChannelRef.current === c && (now || nowNext.now)) setNowNext({ now, next });
      }).catch(() => undefined);
    }, 60_000);
    return () => clearInterval(id);
  }, [mode, playerIsLive, playing, activeSource, nowNext]);

  // Catch-up / replay: play a PAST programme from the provider's archive. It's a
  // finite, seekable stream (treated like VOD — scrubber, not the LIVE badge).
  const playCatchup = useCallback(async (ch: Channel, prog: Programme) => {
    if (!activeSource || !ch.stream_id) return;
    try {
      const env = await playTimeshift(activeSource.source_id, {
        stream_id: ch.stream_id, start_epoch: prog.start_epoch,
        duration_min: Math.max(1, Math.round((prog.stop_epoch - prog.start_epoch) / 60)),
        title: prog.title, icon: ch.logo,
      });
      // Stable resume key → catch-up now RESUMES + saves progress + shows in
      // "Continue watching", parity with movies/series (it used to drop all of that
      // because mediaKeyRef stayed null). Inlined (not via playEnvelope, which is
      // declared below — TDZ) but mirrors its bookkeeping exactly.
      const key = `catchup:${activeSource.source_id}:${ch.stream_id}:${prog.start_epoch}`;
      mediaKeyRef.current = key; isLiveRef.current = false; isChannelRef.current = false;
      episodeQueueRef.current = null; // catch-up is not a series → no binge queue
      watchedRef.current = false; positionRef.current = 0; durationRef.current = 0;
      rememberMedia(key, { title: prog.title, poster: ch.logo, sourceId: activeSource.source_id, playId: String(ch.stream_id), kind: 'movie' });
      setPlayerIsLive(false); setPosition(0); setDuration(0); setNowNext({});
      setPstatus({ phase: 'connecting' });
      player.mount();
      player.play(env, getResume(key) ?? 0);
      setPlaying({ name: prog.title, logo: ch.logo } as Channel);
      setMode('player');
    } catch { setPstatus({ phase: 'error', errorCode: 'generic' }); setMode('player'); }
  }, [activeSource, player]);

  // --- Windowed focus preview ------------------------------------------------
  // Tear down any running/pending preview + free the video plane — WITHOUT blocking
  // navigation. A native AVPlay pause/stop blocks the weak panel for ~100s of ms, so
  // running it inline on a D-pad move freezes the cursor; we clear the UI state now
  // and do the native pause on the NEXT TICK (off the critical path). pause() is
  // state-guarded (no-op unless PLAYING), so the unconditional defer is cheap.
  const stopPreview = useCallback(() => {
    if (previewTimer.current) { clearTimeout(previewTimer.current); previewTimer.current = null; }
    previewingKey.current = null;
    // Pause OFF the critical path (a native AVPlay call blocks the weak panel) — only
    // when something is actually playing, so a normal focus move costs nothing.
    setPreviewing((p) => { if (p) setTimeout(() => { try { player.pause(); } catch { /* noop */ } }, 0); return null; });
  }, [player]);
  // Request a WINDOWED preview of the focused channel (null = stop). THE PREVIEW MUST
  // NEVER BLOCK NAVIGATION. A focus MOVE only cancels the pending commit (a plain
  // clearTimeout — zero native calls) and re-arms the rest debounce; the heavy native
  // open + the (now ASYNC) fallback ladder run only after the user rests, off the
  // cursor path. A previously-committed preview keeps playing (hardware decode, no JS
  // cost) until the new one commits — so the cursor is always instant. AVPlay decodes
  // in hardware (no main-thread transmux) → never freezes the panel like an HTML5/hls
  // preview does on heavy 24h feeds; `rect` windows it via setDisplayRect (1920-logical,
  // universal across panels) + LETTER_BOX, set at prepare time (see avplay openCurrent).
  // REST_MS = 2000: fast channel-surfing (arrow-key holds, wheel bursts) blows through
  // several rows per second — none of those in-transit channels are worth opening a
  // stream for, and on the web/hls.js path a commit means real main-thread decode work
  // that can jank the very scroll the user is mid-gesture on. Only a channel the user
  // actually STOPS on for a full 2 seconds is worth the cost of loading its preview.
  const requestPreview = useCallback((c: Channel | null, rect?: [number, number, number, number]) => {
    if (previewTimer.current) { clearTimeout(previewTimer.current); previewTimer.current = null; }
    const sid = c?.source_id || activeSource?.source_id;
    if (!c || !sid) { setPreviewSkipped(false); stopPreview(); return; }
    const env = envelopeForChannel(c, sid);
    // ANY channel of any source can preview (TiviMate-style) — format does NOT gate.
    // decidePreview only refuses Stalker + a channel learned 'failed' (a worked-but-slow
    // preview keeps previewing on return). The commit is a SINGLE light open (4th arg),
    // no heal ladder; the W1 prepare watchdog (preview 2.5s) bounds the async prepare so
    // a no-callback channel can't hang forever. A channel learns 'failed' from a real
    // open failure → then it skips to "press OK" next time.
    if (decidePreview({ channelKey: env.id }) === 'skip') {
      setPreviewSkipped(true);
      stopPreview();
      return;
    }
    setPreviewSkipped(false);
    // If a DIFFERENT channel is already committed (rested its own 2s, native open/play
    // already fired and may still be loading or already playing), the user has now
    // deliberately moved on from it — tear it down immediately instead of leaving it
    // to load/show for up to another 2s. This is safe from a "travadinha" standpoint:
    // it can only fire for a channel that already survived the full REST_MS debounce
    // (i.e. the user stopped there), never during fast surfing (arrow-key holds/wheel
    // bursts never commit, so there's nothing to tear down and this branch is skipped
    // entirely — just the plain clearTimeout above, zero native calls, same as before).
    if (previewingKey.current && previewingKey.current !== env.id) {
      previewingKey.current = null;
      setPreviewing((p) => { if (p) setTimeout(() => { try { player.pause(); } catch { /* noop */ } }, 0); return null; });
    }
    previewTimer.current = setTimeout(() => {
      try {
        // On fluid/touch devices the caller (Discover/Tv) now expresses `rect` in REAL
        // pixels (its hero box's actual on-screen size), not 1920-logical units — so the
        // player's own logical→real scale factor must be 1:1 here. Re-mount at the
        // CURRENT real viewport right before opening so `applyRect`'s sx/sy come out to
        // exactly 1 regardless of orientation/size; a resize while previewing re-fires
        // this same path (see Discover/Tv's resize-driven re-preview) so it never drifts.
        if (FLUID && rect) player.mount(window.innerWidth, window.innerHeight);
        // `rect` windows the preview into the billboard (never full-screen). 4th arg =
        // PREVIEW mode: a single light open, no heal ladder.
        player.play(env, 0, rect, true);
        setPreviewing(c);
        previewingKey.current = env.id;
      } catch { /* preview is best-effort; the info hero stays as the base */ }
    }, PREVIEW_REST_MS);
  }, [activeSource, player, stopPreview]);

  // Play a resolved VOD/movie/episode envelope, with resume + watched tracking.
  const playEnvelope = useCallback((env: MediaEnvelope, meta: ResumeMeta, resumeOverride?: number) => {
    const key = env.id;
    lastContentFocus.current = getCurrentFocusKey() || lastContentFocus.current;
    mediaKeyRef.current = key; isLiveRef.current = false; isChannelRef.current = false;
    episodeQueueRef.current = null; // cleared by default; playEpisode re-sets it for series
    upNextCancelledRef.current = false; upNextRef.current = null; setUpNext(null); // fresh Up Next per play
    watchedRef.current = false; positionRef.current = 0; durationRef.current = 0;
    rememberMedia(key, meta);
    setPlayerIsLive(false); setPosition(0); setDuration(0);
    setPstatus({ phase: 'connecting' });
    player.mount();
    // Pass the resume position so the player seeks to it BEFORE revealing the
    // video (no start-at-0-then-jump) — see avplay startAt handling.
    player.play(env, resumeOverride ?? getResume(key) ?? 0);
    setPlaying({ name: env.title, logo: env.artwork ?? null } as Channel);
    setNowNext({});
    setMode('player');
  }, [player]);

  const playMovie = useCallback(async (it: VodItem, version?: VodVersion) => {
    // Owned-graph items (related/similar/catalog) carry their OWN source; only
    // fall back to the active source for plain VOD-browse items.
    const srcId = it.source_id ?? activeSource?.source_id;
    if (!srcId) return;
    // Play the chosen version (or the card's default); the OTHER versions ride
    // along as playback fallbacks (subtitled/dubbed/quality copies of the same
    // movie) — a dead stream silently rolls to the next.
    const playId = version?.play_id ?? it.id;
    const ext = version?.ext ?? it.ext;
    const alternativas = (it.versions ?? []).filter((v) => v.play_id && v.play_id !== playId).map((v) => ({ id: v.play_id, ext: v.ext }));
    // Reset failure-attribution refs at the START so a resolve THROW (handled in the
    // catch, keyed on the exact item) can't be mis-attributed by the player effect.
    vodCardRef.current = null;
    try {
      const env = await vodPlay({ sourceId: srcId, content: 'movie', streamId: playId, ext, alternativas, title: it.name, icon: it.icon });
      vodCardRef.current = { sourceId: srcId, itemId: it.id }; // poster identity for the fail badge
      playEnvelope(env, { title: it.name, poster: it.icon, sourceId: srcId, playId, kind: 'movie', ext });
      buscarVodMeta(it.name, { kind: 'movie', tmdbId: it.tmdb_id, year: it.year, capa: it.icon });
      syncWatchUrl(pathFor({ kind: 'watch-movie', sourceId: srcId, itemId: it.id }));
    } catch (e) { markFailure(srcId, it.id, vodErrCode(e)); setPstatus({ phase: 'error', errorCode: vodErrCode(e) }); setMode('player'); }
  }, [activeSource, playEnvelope, syncWatchUrl, buscarVodMeta]);

  const playEpisode = useCallback(async (ep: SeriesEpisode, seriesName: string, cover: string | null, seriesTmdbId?: number | null, queue?: SeriesEpisode[], daSerie?: string | null) => {
    if (!activeSource) return;
    const seriesId = daSerie ?? (top?.kind === 'title' && top.item.kind === 'series' ? top.item.id : null);
    vodCardRef.current = null;
    try {
      const env = await vodPlay({ sourceId: activeSource.source_id, content: 'series', episodeId: ep.episode_id, ext: ep.ext, title: nomeDoEpisodio(seriesName, ep.season, ep.episode, ep.title), icon: cover });
      playEnvelope(env, { title: seriesName, poster: cover, sourceId: activeSource.source_id, playId: ep.episode_id, kind: 'series', ext: ep.ext, season: ep.season, episode: ep.episode, seriesId });
      buscarVodMeta(seriesName, { kind: 'tv', tmdbId: seriesTmdbId, capa: cover });
      if (seriesId) syncWatchUrl(pathFor({ kind: 'watch-series', sourceId: activeSource.source_id, seriesId, season: ep.season, episode: ep.episode }));
      // Arm the binge queue AFTER playEnvelope (which clears it) so onEnded can roll into
      // the next episode. Passed from the series detail page (has the full ordered list).
      if (queue && queue.length) {
        const idx = queue.findIndex((e) => e.episode_id === ep.episode_id);
        episodeQueueRef.current = { list: queue, index: idx < 0 ? 0 : idx, name: seriesName, cover, tmdbId: seriesTmdbId ?? null, seriesId };
      }
    } catch (e) { setPstatus({ phase: 'error', errorCode: vodErrCode(e) }); setMode('player'); }
  }, [activeSource, playEnvelope, syncWatchUrl, top, buscarVodMeta]);

  // Auto-advance to the next queued episode (binge). Returns true if it started one.
  const advanceEpisode = useCallback((passo: 1 | -1 = 1): boolean => {
    const q = episodeQueueRef.current;
    if (!q) return false;
    const next = q.list[q.index + passo];
    if (!next) return false;
    void playEpisode(next, q.name, q.cover, q.tmdbId, q.list, q.seriesId);
    return true;
  }, [playEpisode]);
  advanceEpisodeRef.current = advanceEpisode;

  // Up Next card actions: OK plays the next episode now; Back dismisses it (the current
  // episode then simply finishes → browse, no auto-advance).
  const playUpNext = useCallback(() => { upNextRef.current = null; setUpNext(null); advanceEpisodeRef.current(); }, []);
  const playBefore = useCallback(() => { upNextRef.current = null; setUpNext(null); advanceEpisodeRef.current(-1); }, []);
  const cancelUpNext = useCallback(() => { upNextCancelledRef.current = true; upNextRef.current = null; setUpNext(null); }, []);

  // Resume a "Continue watching" item directly (seek to where you left off).
  const resumeMedia = useCallback(async (r: ResumeListItem) => {
    const m = r.meta;
    if (!m.sourceId) return; // resume plays against ITS OWN source, not the active one
    try {
      const env = await vodPlay({
        sourceId: m.sourceId, content: m.kind,
        streamId: m.kind === 'movie' ? m.playId : undefined,
        episodeId: m.kind === 'series' ? m.playId : undefined,
        ext: m.ext, title: m.kind === 'series' ? nomeDoEpisodio(m.title, m.season, m.episode) : m.title, icon: m.poster,
      });
      playEnvelope(env, m, r.pos);
      buscarVodMeta(m.title, { kind: m.kind === 'series' ? 'tv' : 'movie', capa: m.poster });
      if (m.kind === 'movie') syncWatchUrl(pathFor({ kind: 'watch-movie', sourceId: m.sourceId, itemId: m.playId }));
      else if (m.seriesId) {
        const seriesId = m.seriesId;
        syncWatchUrl(pathFor({ kind: 'watch-series', sourceId: m.sourceId, seriesId, season: m.season ?? 0, episode: m.episode ?? 0 }));
        // A fila chega depois do play: retomar não espera por ela.
        void fetchSeriesDetail(m.sourceId, seriesId).then((sd) => {
          if (mediaKeyRef.current !== env.id) return;
          const list = filaDeEpisodios(sd.seasons);
          const index = list.findIndex((e) => e.episode_id === m.playId);
          if (index >= 0) episodeQueueRef.current = { list, index, name: m.title, cover: m.poster ?? null, tmdbId: sd.tmdb_id ?? null, seriesId };
        }).catch(() => undefined);
      }
    } catch { setPstatus({ phase: 'error', errorCode: 'generic' }); setMode('player'); }
  }, [playEnvelope, syncWatchUrl, buscarVodMeta]);

  // --- URL-syncing wrappers around the detail stack ---------------------------
  // Every "drill into a title/actor" action in the app funnels through these
  // (openResume/openMyListItem below call them; every screen prop passes them
  // straight through) — one place pushes the matching path, so no individual
  // call site needs to know about routing. Web-only in effect (navHistory is a
  // no-op adapter off-web, so these are functionally identical to the raw
  // pushX calls on Tizen).
  const openTitle = useCallback((item: VodItem) => {
    pushTitleRaw(item);
    const sid = item.source_id ?? activeSource?.source_id;
    if (sid) navHistory.push(pathFor({ kind: 'title', mediaKind: item.kind === 'series' ? 'series' : 'movie', sourceId: sid, itemId: item.id, tmdbId: item.tmdb_id ?? null }));
  }, [pushTitleRaw, activeSource]);
  const openActor = useCallback((personId: number, name: string) => {
    pushActorRaw(personId, name);
    navHistory.push(pathFor({ kind: 'actor', personId, name }));
  }, [pushActorRaw]);
  const openOwned = useCallback((o: OwnedTitle) => {
    pushOwnedRaw(o);
    const sid = o.source_id ?? activeSource?.source_id;
    if (sid) navHistory.push(pathFor({ kind: 'title', mediaKind: o.kind === 'series' ? 'series' : 'movie', sourceId: sid, itemId: o.play_id, tmdbId: o.tmdb_id ?? null }));
  }, [pushOwnedRaw, activeSource]);

  // A "Continue watching" card opens the title's DETAIL page (where a clear,
  // on-screen "Continuar" + "Remover da lista" live — no hidden colour-button
  // gestures). Movies have a real detail page keyed by the same id; a series
  // entry points at an episode (no series-level page to open) so it resumes the
  // episode directly, which is the right behaviour for episodic content anyway.
  const openResume = useCallback((r: ResumeListItem) => {
    const m = r.meta;
    if (m.kind === 'series') { void resumeMedia(r); return; }
    openTitle({
      id: m.playId, name: m.title, icon: m.poster ?? null,
      category_id: null, ext: m.ext ?? null, kind: 'movie', source_id: m.sourceId,
    });
  }, [resumeMedia, openTitle]);

  // A "Minha lista" card opens the title's detail page (where Continuar/Assistir
  // + the My-List toggle live), same as opening it from any browse rail.
  const openMyListItem = useCallback((m: MyListItem) => {
    openTitle({
      id: m.play_id ?? '', name: m.title, icon: m.poster ?? null, category_id: null,
      ext: m.ext ?? null, kind: m.kind === 'series' ? 'series' : 'movie',
      source_id: m.source_id ?? null, tmdb_id: m.tmdb_id ?? null,
    });
  }, [openTitle]);

  const exitPlayer = useCallback(() => {
    episodeQueueRef.current = null; // leaving the player cancels any pending auto-advance
    if (mediaKeyRef.current && !isLiveRef.current && positionRef.current > 0) {
      saveProgress(mediaKeyRef.current, positionRef.current, durationRef.current);
    }
    // Leave INSTANTLY — switch the UI back to browse first, then fully STOP the player.
    // stop() cancels any in-flight heal/reconnect ladder SYNCHRONOUSLY (the cheap part)
    // so an orphaned ladder can't keep firing blocking native opens against the browse
    // screen we just returned to — that was the "Back hangs on the video player, won't
    // leave" bug. It must be stop() not pause(): pause() is state-guarded to PLAYING, so
    // pressing Back mid-connect/reconnect (NOT yet playing) no-op'd and left the ladder
    // running. The native stop/close is deferred inside stop(), off the keypress path.
    setMode('browse');
    player.stop();
  }, [player]);
  exitPlayerRef.current = exitPlayer;

  const channelStep = useCallback((dir: 1 | -1) => {
    if (!playing || channels.length === 0) return;
    const i = channels.findIndex((c) => (c.tvg_id && c.tvg_id === playing.tvg_id) || c.name === playing.name);
    if (i < 0) return;
    playChannel(channels[(i + dir + channels.length) % channels.length]);
  }, [playing, channels, playChannel]);

  // Web-only: the player's OWN Back handling (PlayerScreen's `onExit`) routes
  // through the browser's real Back instead of exiting directly, so it lands
  // on the exact same place a physical browser Back-button press would (the
  // page you launched playback FROM) — the resulting `popstate` (handled by
  // `resolveRoute` below) is what actually calls `exitPlayer()`. On Tizen
  // (no address bar, `navHistory.back()` a no-op) this exits directly, unchanged.
  const requestExitPlayer = useCallback(() => {
    // Só desfaz o endereço se ele for mesmo o do vídeo: um filme que nem abriu não
    // tem o seu, e voltar daí pularia uma tela.
    if (HAS_HISTORY_API && navHistory.current().startsWith('/watch/')) { navHistory.back(); return; }
    exitPlayer();
  }, [exitPlayer]);
  requestExitRef.current = requestExitPlayer;

  // --- Web routing: turn a URL into app state --------------------------------
  // The ONE place that resolves a Route into actual screen state — used both
  // for the initial deep-link parse (boot) and every real Back/Forward
  // navigation (via the `popstate` subscription below). Always computes the
  // FULL target state from the route rather than assuming a single-step pop,
  // so it's correct even after a multi-entry jump (history dropdown, several
  // rapid Back presses). Unrecognised/failed routes fall back to Home rather
  // than showing a broken/blank page.
  const resolveRoute = useCallback(async (route: Route) => {
    switch (route.kind) {
      case 'section': {
        if (modeRef.current === 'player') exitPlayer();
        clearDetail(); setSection(route.section); setRailOpen(false);
        if (route.section === 'search') setSearchQuery(route.q);
        break;
      }
      case 'title': {
        if (modeRef.current === 'player') exitPlayer();
        // A página ainda está na pilha: volta a ela sem pedir nada à rede.
        const n = detail.map((d) => d.kind === 'title' && d.item.kind === route.mediaKind && d.item.id === route.itemId).lastIndexOf(true);
        if (n >= 0) { voltarPara(n); break; }
        clearDetail();
        try {
          if (route.mediaKind === 'movie') {
            const info = await fetchVodInfo(route.sourceId, route.itemId);
            pushTitleRaw({
              id: route.itemId, name: info.name ?? '', icon: info.icon ?? info.backdrop ?? null,
              category_id: null, ext: info.ext ?? null, kind: 'movie',
              source_id: route.sourceId, tmdb_id: route.tmdbId ?? info.tmdb_id ?? null,
            });
          } else {
            const sd = await fetchSeriesDetail(route.sourceId, route.itemId);
            pushTitleRaw({
              id: route.itemId, name: sd.name, icon: sd.cover,
              category_id: null, ext: null, kind: 'series',
              source_id: route.sourceId, tmdb_id: route.tmdbId ?? sd.tmdb_id ?? null,
            });
          }
        } catch { setSection('discover'); } // couldn't resolve → Home, never a dead page
        break;
      }
      case 'actor': {
        if (modeRef.current === 'player') exitPlayer();
        const n = detail.map((d) => d.kind === 'actor' && d.personId === route.personId).lastIndexOf(true);
        if (n >= 0) { voltarPara(n); break; }
        clearDetail();
        pushActorRaw(route.personId, route.name ?? '');
        break;
      }
      case 'watch-live': {
        const c = channels.find((ch) => (ch.tvg_id || ch.name) === route.tvgId);
        if (c) playChannel(c); else setSection('discover');
        break;
      }
      case 'watch-movie': {
        try {
          const info = await fetchVodInfo(route.sourceId, route.itemId);
          const stub: VodItem = {
            id: route.itemId, name: info.name ?? '', icon: info.icon ?? info.backdrop ?? null,
            category_id: null, ext: info.ext ?? null, kind: 'movie',
            source_id: route.sourceId, tmdb_id: info.tmdb_id ?? null,
          };
          void playMovie(stub);
        } catch { setSection('discover'); }
        break;
      }
      case 'watch-series': {
        try {
          const sd = await fetchSeriesDetail(route.sourceId, route.seriesId);
          const list = sd.seasons[String(route.season)] ?? [];
          const ep = list.find((e) => e.episode === route.episode);
          if (ep) void playEpisode(ep, sd.name, sd.cover, sd.tmdb_id, filaDeEpisodios(sd.seasons), route.seriesId);
          else setSection('discover');
        } catch { setSection('discover'); }
        break;
      }
    }
  }, [channels, detail, voltarPara, clearDetail, pushActorRaw, pushTitleRaw, exitPlayer, playChannel, playMovie, playEpisode]);

  // Real Back/Forward (browser button, swipe, keyboard shortcut) — and the
  // remote-Back-via-`navHistory.back()` calls above — all funnel through this
  // ONE `popstate` handler. No-op subscription on Tizen (navHistory is inert).
  useEffect(() => {
    return navHistory.subscribe((path) => {
      const [pathname, search] = splitPath(path);
      const route = parsePath(pathname, search);
      void resolveRoute(route ?? { kind: 'section', section: 'discover' });
    });
  }, [resolveRoute]);

  // Initial deep link (web only): once we're actually in `browse` mode (auth
  // resolved, sources loading/loaded), resolve whatever path the tab was
  // opened with — exactly once (StrictMode/remount-safe via the ref guard).
  const didInitialRoute = useRef(false);
  useEffect(() => {
    if (!HAS_HISTORY_API || didInitialRoute.current || mode !== 'browse') return;
    didInitialRoute.current = true;
    const [pathname, search] = splitPath(navHistory.current());
    const route = parsePath(pathname, search);
    // Home ('/') needs no resolution work — it's already the default state.
    if (route && !(route.kind === 'section' && route.section === 'discover')) void resolveRoute(route);
  }, [mode, resolveRoute]);


  // --- Section navigation -----------------------------------------------------

  const goSection = useCallback((r: NavRoute) => {
    tvReturnRef.current = false; // a deliberate section switch = a fresh entry
    clearSectionRestore(); // fresh nav → don't resurrect a stale opened-card focus
    clearDetail(); setSection(r); setRailOpen(false);
    navHistory.push(pathFor({ kind: 'section', section: r }));
    // The rail item we selected is about to become non-focusable. If the target
    // screen won't pull focus itself (same section → no remount), nudge focus
    // back to content. Guarded + deferred so a remounting screen's own, more
    // specific focus (e.g. Home's restoreKey) wins when it fires.
    requestAnimationFrame(() => {
      const f = document.querySelector('[data-focused]') as HTMLElement | null;
      if (!f || f.hasAttribute('data-nav')) {
        const key = firstFocusKey(r);
        if (doesFocusableExist(key)) void setFocus(key);
      }
    });
  }, [firstFocusKey, clearDetail, clearSectionRestore, setRailOpen]);

  // VOD duration poll + resume seek (unchanged engine).
  useEffect(() => {
    if (mode !== 'player' || playerIsLive || duration > 0) return;
    const id = setInterval(() => {
      const d = player.durationMs();
      if (d > 0) { durationRef.current = d; setDuration(d); clearInterval(id); }
    }, 500);
    return () => clearInterval(id);
  }, [mode, playerIsLive, duration, player]);

  // NOTE: rotation resize for the Android/native full-screen player is now
  // handled entirely natively (ExoPlayerPlugin.kt re-applies the last
  // requested rect via an OnLayoutChangeListener on the activity's root view,
  // firing exactly when Android confirms the new physical dimensions — no JS
  // resize/orientationchange listener or guessed debounce needed here
  // anymore). That JS-side approach was tried first but produced a visible
  // gray-flash/flicker during rotation: it left the video plane at its OLD
  // size for a fixed ~300-700ms guess-window after the event fired, which
  // frequently didn't line up with when Android had actually finished the
  // transition. Reacting to Android's own layout-change signal, natively,
  // removes that guesswork and the mismatch window entirely.

  // The native AVPlay video is on a hardware plane BEHIND the page — punch the
  // page transparent while the player is mounted so the picture shows (otherwise
  // the opaque app background hides it: "audio plays, screen black").
  useEffect(() => {
    // Page goes transparent so the AVPlay plane shows through — for the full
    // player AND the full-screen focus preview (the channel plays behind the UI).
    document.documentElement.classList.toggle('hq-nativo', Capacitor.isNativePlatform());
    document.documentElement.classList.toggle('tv-playing', mode === 'player' || previewing != null);
    return () => document.documentElement.classList.remove('tv-playing');
  }, [mode, previewing]);

  // Tear the preview down whenever we leave a preview surface (Home or TV guide) —
  // a detail page, another section, the player, an open menu. The video plane must
  // never leak.
  useEffect(() => {
    if ((section !== 'discover' && section !== 'tv') || mode !== 'browse' || detail.length > 0) stopPreview();
  }, [section, mode, detail.length, stopPreview]);

  const sectionRef = useRef(section), detailRef = useRef(false);
  useEffect(() => { sectionRef.current = section; detailRef.current = detail.length > 0; });

  // O celular como controle: as teclas entram pela camada nativa, como as do
  // controle físico. Aqui só entra o que tecla não faz: lista nova e busca.
  const controle = useControle({
    aoReceberLista: usarLista,
    aoEscrever: useCallback((q: string) => {
      if (modeRef.current === 'player') exitPlayerRef.current();
      setSearchQuery(q);
      if (sectionRef.current !== 'search' || detailRef.current) goSection('search');
    }, [goSection]),
    aoAgir: useCallback((a: Acao) => {
      if (modeRef.current !== 'player') return;
      // Vira tecla, para passar pela mesma barra e pela mesma conta do controle físico.
      const tecla = ({ tocar: KEY.PLAYPAUSE, avancar: KEY.FF, recuar: KEY.RW, 'canal+': KEY.CH_UP, 'canal-': KEY.CH_DOWN } as Partial<Record<Acao, number>>)[a];
      if (tecla) apertar(tecla);
    }, []),
    estado: useCallback(() => ({
      tela: modeRef.current === 'player' ? 'player' : modeRef.current === 'lista' ? 'lista' : 'navegar',
      titulo: modeRef.current === 'player' ? playing?.name ?? '' : '',
      tocando: pstatus.paused === undefined ? pstatus.phase === 'playing' : !pstatus.paused, aoVivo: playerIsLive,
      pos: positionRef.current, dur: durationRef.current,
    }), [playing, pstatus.phase, pstatus.paused, playerIsLive]),
  });

  // --- Exit confirmation ------------------------------------------------------
  // The modal is fully controlled: pause spatial-nav while it's open so focus
  // can't slip behind it, drive its two buttons from the remote here, resume on
  // close. The safe choice (Stay) is focused first.
  // Trailer overlay (YouTube embed): pause spatial-nav while open and drive Back/
  // OK manually, so the iframe never swallows the remote.
  const openTrailer = useCallback((youtubeKey: string) => { setTrailerKey(youtubeKey); pause(); }, []);
  const closeTrailer = useCallback(() => {
    setTrailerKey(null); resume();
    requestAnimationFrame(() => { if (doesFocusableExist('title-trailer')) void setFocus('title-trailer'); });
  }, []);

  const openExit = useCallback(() => { setExitFocus('cancel'); setExitPrompt(true); pause(); }, []);
  const closeExit = useCallback(() => {
    setExitPrompt(false);
    resume();
    // Exit is only offered from Home → return to its first content.
    focusWhenReady(firstFocusKey('discover'));
  }, [firstFocusKey]);
  const doExit = useCallback(() => {
    resume();
    try {
      if (Capacitor.isNativePlatform()) void CapacitorApp.exitApp();
      else window.tizen?.application?.getCurrentApplication?.().exit();
    } catch { /* noop */ }
  }, []);

  // Reminder nudge: poll for a reminded programme about to air (while the app is
  // open + browsing). The phone gets the real push; this is the on-screen analog.
  const dismissNudge = useCallback(() => {
    setNudge((n) => { if (n) nudgeDismissed.current.add(`${n.channel_id}@${n.start_epoch}`); return null; });
  }, []);
  const watchNudge = useCallback(() => {
    setNudge((n) => {
      if (n) {
        nudgeDismissed.current.add(`${n.channel_id}@${n.start_epoch}`);
        const ch = channels.find((c) => (c.tvg_id || c.name) === n.channel_id);
        if (ch) void playChannel(ch);
      }
      return null;
    });
  }, [channels, playChannel]);
  useEffect(() => {
    const tick = () => {
      const now = Math.floor(Date.now() / 1000);
      const due = listReminders().find((r) =>
        r.start_epoch <= now + 60 && r.stop_epoch > now && !nudgeDismissed.current.has(`${r.channel_id}@${r.start_epoch}`));
      setNudge((cur) => (cur && cur.stop_epoch <= now ? null : (cur ?? due ?? null)));
    };
    tick();
    const id = setInterval(tick, 20000);
    return () => clearInterval(id);
  }, []);
  // Auto-dismiss the banner after a while so it never lingers.
  useEffect(() => {
    if (!nudge) return;
    const id = setTimeout(() => dismissNudge(), 18000);
    return () => clearTimeout(id);
  }, [nudge, dismissNudge]);

  // --- Remote: Back ladder ----------------------------------------------------
  // Back goes UP one level and NEVER exits the app from a sub-page:
  //   rail open → close it, return to content
  //   detail page → pop it
  //   in a section, NOT on the first content → jump to the first content (top of
  //     the page) — Back scrolls you up before it leaves the page
  //   on the first content → Guide→Live; sub-section→Home; Home→confirm exit
  useRemoteKey((code) => {
    if (mode === 'player') return; // PlayerScreen owns its keys
    if (mode !== 'browse') return;
    // A reminder banner is up: OK watches it now, Back dismisses it.
    if (nudge) {
      if (code === KEY.ENTER) { watchNudge(); return; }
      if (code === KEY.BACK) { dismissNudge(); return; }
    }
    if (trailerKey) {
      if (code === KEY.BACK) closeTrailer(); // OK e ⏯ são do TrailerOverlay: pausam
      return;
    }
    if (exitPrompt) {
      // No Android, Voltar de novo confirma: abrir e fechar a pergunta para sempre
      // prenderia a pessoa no app. A Samsung pede que o Voltar a feche.
      if (code === KEY.BACK) { if (Capacitor.isNativePlatform()) doExit(); else closeExit(); }
      else if (code === KEY.LEFT) setExitFocus('cancel');
      else if (code === KEY.RIGHT) setExitFocus('confirm');
      else if (code === KEY.ENTER) { if (exitFocus === 'confirm') doExit(); else closeExit(); }
      return;
    }
    if (detail.length > 0) {
      // Web: route Back through the browser's real history (`popstate`, caught
      // above by `resolveRoute`) so the physical remote Back and a real
      // browser Back button always land in the exact same place. Tizen (no
      // address bar, `navHistory.back()` a no-op) keeps popping directly.
      if (code === KEY.BACK) { if (HAS_HISTORY_API) navHistory.back(); else popDetail(); }
      return;
    }
    // A screen with internal drill state (e.g. Browse genre) gets first refusal on
    // Back — pop its sub-view instead of leaving the whole section to Home.
    if (code === KEY.BACK && consumeBack()) return;
    // Colour shortcuts. Each is a no-op on the section it targets, so a screen
    // that binds the same colour for its own purpose keeps it: these listeners
    // and the screens' both sit on `window` with no stopPropagation, so an
    // unguarded shortcut fires IN ADDITION to the screen's handler. BLUE was
    // missing its guard, and a screen that bound BLUE for itself therefore got
    // both actions on one press — worth keeping in mind before adding a fourth
    // colour shortcut here.
    if (code === KEY.GREEN && section !== 'tv') goSection('tv');
    else if (code === KEY.YELLOW && section !== 'search') goSection('search');
    else if (code === KEY.BLUE && section !== 'settings') goSection('settings');
    else if (code === KEY.BACK) {
      const first = firstFocusKey(section);
      if (railOpen) {
        // Rail is open → just close the drawer, return to content (NEVER exit).
        closeRail();
      } else if (getCurrentFocusKey() !== first && doesFocusableExist(first)) {
        // Not on the first content → return to the top of the page first.
        void setFocus(first);
      } else if (section !== 'discover') {
        // Netflix-style: a main page's Back goes to the NAV (rail), never jumps to
        // the Home/initial page. From Home, Back is the root → prompt exit.
        openRail();
      } else {
        openExit();
      }
    }
  });

  // O Voltar do Android não chega como tecla. Na TV ele vira a mesma tecla da
  // Samsung, e segue a mesma escada (fecha menu → volta → pergunta se sai).
  const voltarRef = useRef<() => void>(() => {});
  useEffect(() => {
    voltarRef.current = () => {
      if (controle.pedido) { controle.pedido.responder(false); return; }
      if (!FLUID) { if (mode === 'lista' && !consumeBack()) doExit(); else if (mode !== 'lista') apertar(KEY.BACK); return; }
      if (trailerKey) closeTrailer();
      else if (exitPrompt) closeExit();
      else if (mode !== 'lista' && navHistory.current() !== '/') navHistory.back();
      else if (!consumeBack()) void CapacitorApp.minimizeApp();
    };
  });
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const h = CapacitorApp.addListener('backButton', () => voltarRef.current());
    return () => { void h.then((x) => x.remove()); };
  }, []);

  function tirarLista() {
    esquecerTudo();
    setSources([]); setChannels([]); setActiveSource(null);
    clearDetail(); setSection('discover');
    navHistory.replace(pathFor({ kind: 'section', section: 'discover' }));
    setMode('lista');
  }

  // --- Render -----------------------------------------------------------------

  // Which of Movies/Series the merged mobile "Browse" tab reopens to — the
  // last one actually visited (defaults to whichever exists). Only read by
  // mobileNavItems below; the TV NavRail keeps 'movies'/'series' as its own
  // separate rail items regardless.
  //
  // IMPORTANT: these hooks — and every hook below in this function — MUST run
  // on every render regardless of `mode`, so they live BEFORE the early
  // `mode === 'loading'/'lista'/'player'` returns just below. Putting
  // them after those returns (as a prior version did) called a different
  // number of hooks depending on `mode`, tripping React's "Rendered more
  // hooks than during the previous render" invariant the moment mode moved
  // past 'loading' — i.e. on every real sign-in. Never move hooks below the
  // early returns again.
  const [lastVodRoute, setLastVodRoute] = useState<'movies' | 'series'>(hasVod ? 'movies' : 'series');
  useEffect(() => {
    if (section === 'movies' || section === 'series') setLastVodRoute(section);
  }, [section]);

  // Mobile bottom tab bar: capped at 5 destinations (Apple HIG / Material's
  // comfortable max) by mirroring how real streaming apps do it — Movies +
  // Series collapse into one tab (nobody splits catalog-browse into sibling
  // tabs; VodScreen already renders a Filmes/Séries toggle when FLUID so
  // switching content type stays one tap away) and Settings moves into the
  // "You" screen as a row instead of its own tab (same place Netflix/
  // Disney+/Max put Account). Início · TV · Filmes&Séries · Buscar · Você.
  const mobileNavItems = useMemo(
    () => buildMobileNavItems({
      hasVod,
      hasSeries,
      lastVodRoute,
      label: (r) => navLabel(r, t),
      browseLabel: t('nav.browse'),
      icon: (r) => NAV_ICON[r],
    }),
    [hasVod, hasSeries, lastVodRoute, t],
  );

  if (mode === 'loading') return <Center><Spinner /></Center>;
  const pedido = controle.pedido && <PedidoDoCelular pedido={controle.pedido} />;
  if (mode === 'lista') return <>{pedido}<SuaLista controle={controle} onPronta={usarLista} /></>;

  if (mode === 'player') {
    // The playing channel's provider connection cap (Xtream) — lets the player turn
    // a connection-limit failure into an honest "streaming elsewhere?" hint.
    const playSid = (playing as Channel | null)?.source_id || activeSource?.source_id;
    const connectionCap = sources.find((s) => s.source_id === playSid)?.max_connections ?? null;
    return (
      <PlayerErrorBoundary onRecover={exitPlayer}>
      <PlayerScreen
        player={player}
        connectionCap={connectionCap}
        conta={avisoDaLista(t, true)}
        liveChannel={playing as Channel | null}
        title={playing?.name ?? ''}
        logo={playerIsLive ? (playing?.logo ?? null) : null}
        poster={playing?.logo ?? null}
        isLive={playerIsLive}
        nowNext={nowNext}
        status={pstatus}
        position={position}
        duration={duration}
        onExit={requestExitPlayer}
        onRetry={() => { setPstatus({ phase: 'connecting' }); player.retry(); }}
        onChannelStep={channelStep}
        t={t}
        isFavorite={playingFav}
        onToggleFavorite={togglePlayingFav}
        onPrevChannel={prevChannel ? () => void playChannel(prevChannel) : undefined}
        channels={playerIsLive ? channels : undefined}
        onTuneChannel={(c) => void playChannel(c)}
        onStartOver={() => { const ch = playing as Channel | null; if (ch && nowNext.now) void playCatchup(ch, nowNext.now); }}
        meta={playerIsLive ? (nowNext.now?.description ? { synopsis: nowNext.now.description } : null) : vodMeta}
        upNext={upNext}
        onUpNextPlay={playUpNext}
        onUpNextCancel={cancelUpNext}
        onNext={episodeQueueRef.current?.list[episodeQueueRef.current.index + 1] ? playUpNext : undefined}
        onBefore={episodeQueueRef.current?.list[episodeQueueRef.current.index - 1] ? playBefore : undefined}
      />
      {pedido}
      </PlayerErrorBoundary>
    );
  }

  // Which of Movies/Series the merged mobile "Browse" tab reopens to — the
  // last one actually visited (defaults to whichever exists). Only read by
  // mobileNavItems below; the TV NavRail keeps 'movies'/'series' as its own
  // separate rail items regardless.
  const navItems = navRoutes.map((r) => ({ route: r, icon: NAV_ICON[r], label: navLabel(r, t) }));

  return (
    <>
      {/* On real Tizen hardware, the TV page's live preview is anchored to the top-left
          corner (the only reliable AVPlay position — see Tv.tsx), so the collapsed rail
          would sit over the picture there — hide it and let Back open the drawer (the
          category-column Back rung already does). On the web (no such hardware
          constraint — Tv.tsx shifts its whole layout right by RAIL_W there instead), the
          collapsed rail stays visible like on every other screen. */}
      {FLUID ? (
        <MobileTabBar active={section} items={mobileNavItems} onSelect={goSection} />
      ) : (section !== 'tv' || railOpen || !hasTizenAvplay()) && (
        <NavRail active={section} items={navItems} onSelect={goSection} open={railOpen} />
      )}
      {pedido}
      {exitPrompt && (
        <ConfirmDialog
          title={t('exit.title')}
          body={t('exit.body')}
          cancelLabel={t('exit.stay')}
          confirmLabel={t('exit.leave')}
          focus={exitFocus}
        />
      )}
      {trailerKey && <TrailerOverlay youtubeKey={trailerKey} hint={t('title.trailerClose')} />}

      {!nudge && !top && <AvisoDaLista />}
      {nudge && (
        <div style={{
          position: 'fixed', top: 28, left: '50%', transform: 'translateX(-50%)', zIndex: 70,
          display: 'flex', alignItems: 'center', maxWidth: 980, minWidth: 560,
          background: 'rgba(12,13,18,0.97)', border: '1px solid rgba(251,191,36,0.45)', borderRadius: 18,
          padding: '18px 26px', boxShadow: '0 20px 60px rgba(0,0,0,0.55)',
        }}>
          <span style={{ color: '#FBBF24', flexShrink: 0, marginRight: 18 }}><Icon name="bellFilled" size={30} /></span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 26, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nudge.title}</div>
            <div style={{ fontSize: 20, color: '#9CA3AF', marginTop: 2 }}>
              {t('live.startsNow')} · {channels.find((c) => (c.tvg_id || c.name) === nudge.channel_id)?.name ?? nudge.channel_id}
            </div>
          </div>
          <span style={{ fontSize: 19, color: '#9CA3AF', flexShrink: 0, marginLeft: 22, whiteSpace: 'nowrap' }}>
            OK · {t('title.play')}
          </span>
        </div>
      )}
      {top ? (
        top.kind === 'title' ? (
          <TitleScreen
            key={topKey}
            restoreFocus={restaurar}
            sourceId={activeSource?.source_id ?? ''}
            item={top.item}
            onPlayMovie={(it, version) => void playMovie(it, version)}
            onPlayEpisode={(ep, name, cover, tmdbId, queue) => void playEpisode(ep, name, cover, tmdbId, queue)}
            onOpenActor={openActor}
            onOpenOwned={openOwned}
            onPlayTrailer={openTrailer}
            onRemoveResume={(key) => { removeResume(key); popDetail(); }}
          />
        ) : top.kind === 'actor' ? (
          <ActorScreen key={topKey} restoreFocus={restaurar} personId={top.personId} fallbackName={top.name} onOpenOwned={openOwned} />
        ) : null
      ) : (
        <>
          {section === 'discover' && (
            <DiscoverScreen
              channels={channels}
              restoreFocus={restaurar}
              hasVod={Boolean(hasVod || hasSeries)}
              showNoIptvSetup={sources.length === 0 && loadStatus === 'empty'}
              sourceLoading={loadStatus === 'loading'}
              sourceId={activeSource?.source_id}
              onPlayChannel={playChannel}
              onOpenOwned={openOwned}
              onResume={openResume}
              onOpenMyList={openMyListItem}
              onPreviewChannel={requestPreview}
              previewState={derivePreviewState({ previewing: previewing != null, phase: pstatus.phase, skipped: previewSkipped })}
              previewingChannel={previewing}
              onGoToSettings={() => goSection('settings')}
            />
          )}
          {section === 'tv' && (
            <Tv
              channels={channels}
              sourceId={activeSource?.source_id}
              showNoIptvSetup={sources.length === 0 && loadStatus === 'empty'}
              // ⚠️ `partial` conta como CARREGANDO aqui, e a Home é a única exceção.
              // A Tv varre a lista inteira (`channelsByGenre`): com a vitrine de 48
              // ela mostraria ~4 gêneros em vez de ~12 — uma grade de categorias
              // ERRADA, apresentada como definitiva. Ela já tem os placeholders.
              sourceLoading={loadStatus === 'loading' || loadStatus === 'partial'}
              onPlay={playChannel}
              onCatchup={(c, p) => void playCatchup(c, p)}
              onPreviewChannel={requestPreview}
              previewState={derivePreviewState({ previewing: previewing != null, phase: pstatus.phase, skipped: previewSkipped })}
              previewingChannel={previewing}
              onOpenNav={openRail}
              restore={tvReturnRef.current}
              onGoToSettings={() => goSection('settings')}
            />
          )}
          {section === 'search' && (
            <SearchScreen
              channels={channels}
              channelsPending={loadStatus === 'loading' || loadStatus === 'partial'}
              sourceId={activeSource?.source_id}
              hasVod={hasVod}
              hasSeries={hasSeries}
              showNoIptvSetup={sources.length === 0 && loadStatus === 'empty'}
              restoreFocus={restaurar}
              onTuneChannel={playChannel}
              onOpenTitle={openTitle}
              initialQuery={searchQuery}
              onQueryChange={HAS_HISTORY_API ? (q) => {
                // Só enquanto a página for a busca: a próxima já pode ter posto o endereço dela.
                if (navHistory.current().startsWith('/search')) navHistory.replace(pathFor({ kind: 'section', section: 'search', q: q || undefined }));
              } : undefined}
              onGoToSettings={() => goSection('settings')}
            />
          )}
          {section === 'movies' && activeSource && (
            <VodScreen sourceId={activeSource.source_id} content={'movie' as VodContent} restoreFocus={restaurar} onOpen={openTitle} onOpenOwned={openOwned}
              onSwitchContent={hasVod && hasSeries ? (c) => goSection(c === 'movie' ? 'movies' : 'series') : undefined} />
          )}
          {section === 'series' && activeSource && (
            <VodScreen sourceId={activeSource.source_id} content={'series' as VodContent} restoreFocus={restaurar} onOpen={openTitle} onOpenOwned={openOwned}
              onSwitchContent={hasVod && hasSeries ? (c) => goSection(c === 'movie' ? 'movies' : 'series') : undefined} />
          )}
          {section === 'mylist' && (
            <You
              channels={channels}
              channelsPending={loadStatus === 'loading' || loadStatus === 'partial'}
              sourceId={activeSource?.source_id}
              restoreFocus={restaurar}
              onResume={openResume}
              onOpenMyList={openMyListItem}
              onPlayChannel={playChannel}
              onOpenSettings={() => goSection('settings')}
            />
          )}
          {section === 'settings' && (
            <SettingsScreen onReler={() => reler(true)} sources={sources} canais={channels.length} controle={controle} onPronta={usarLista} onTirar={tirarLista} />
          )}
        </>
      )}
    </>
  );
}

function navLabel(r: NavRoute, t: (k: string) => string): string {
  switch (r) {
    case 'discover': return t('nav.home');
    case 'tv': return t('nav.tv');
    case 'movies': return t('vod.movies');
    case 'series': return t('vod.series');
    case 'search': return t('nav.search');
    case 'mylist': return t('nav.you');
    case 'settings': return t('home.settings');
  }
}

function Center({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, display: 'grid', placeItems: 'center', textAlign: 'center', padding: 48 }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>{children}</div>
    </div>
  );
}
