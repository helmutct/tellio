/**
 * Tv — the "TV" destination, on the proven IPTV pattern (TiviMate / OTT Navigator /
 * IPTV Smarters): a CATEGORY column · a CHANNEL LIST spine · a WINDOWED video
 * preview of the focused channel + its now/next/later, with the full EPG time-grid
 * on demand (GREEN). The preview plays into a fixed RECTANGLE (never full-screen),
 * so the nav + all menus stay visible.
 *
 * Navigation (Netflix-style Back → nav, never a page jump):
 *   entry lands on the FIRST CATEGORY · Up/Down pick a category (live-filters the
 *   list) · OK/Right enter the list · in the list Left/Back return to the SELECTED
 *   category (a capture-phase interceptor beats spatial-nav so it's deterministic)
 *   · from the category column Back opens the nav rail · GREEN = full grid.
 *
 * Transparency model (Tizen): the AVPlay plane renders BEHIND the web layer and is
 * only visible where the DOM is transparent — so the root is transparent, every
 * panel is OPAQUE, and ONLY the preview pane is the transparent "hole".
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { setFocus, getCurrentFocusKey, doesFocusableExist } from '@noriginmedia/norigin-spatial-navigation';
import { fetchEpgBulk, fetchProgramEnrich, type ProgramEnrich } from '../lib/api';
import { useFavorites, channelKeyOf, toggleFavorite } from '../lib/favorites';
import { useRecentChannels } from '../lib/recentChannels';
import type { PreviewState } from '../lib/previewState';
import { channelsByGenre, channelIsAdult } from '../lib/genres';
import { useShowAdult } from '../lib/useSettings';
import { useKeyboardAnchor } from '../lib/useKeyboardAnchor';
import { guideWindow, upcomingSchedule, synthNowPlaying } from '../lib/guide';
import { useAgora } from '../lib/useAgora';
import { pushBackGuard } from '../lib/backGuard';
import { KEY, useRemoteKey } from '../lib/remote';
import { teclaNaTvAoVivo, BOTAO_GUIA } from '../lib/teclasDaTvAoVivo';
import { hasTizenAvplay } from '../player/createPlayer';
import type { Channel, Programme } from '../lib/types';
import { color, radius, space } from '../ui/tokens';
import { FocusButton } from '../ui/FocusButton';
import { Icon } from '../ui/Icon';
import { ChannelList } from '../ui/guide/ChannelList';
import { ChannelHero } from '../ui/guide/ChannelHero';
import { GuideGrid } from '../ui/guide/GuideGrid';
import { NoIptvSourceState } from '../ui/NoIptvSourceState';
import { EmptyChannelsState } from '../ui/EmptyChannelsState';
import { Skeleton } from '../ui/Skeleton';
import { RAIL_W, TAB_BAR_H, contentInset } from '../ui/NavRail';
import { isTouchMobile } from '../webShell/deviceClass';
import { useT } from '../lib/i18n';
import { tvGroup } from '../lib/focusKeys';

// --- Layout geometry, in 1920×1080 canvas coords ---
// Cable-EPG composition (TiviMate / Sky Q class): a compact LIVE PREVIEW pinned to the TOP-LEFT
// corner + the focused channel's info below it, and a category chip row + wide channel-list spine
// on the right.
//
// On REAL Tizen hardware the preview must stay anchored at the ORIGIN (0,0) — the ONLY position
// AVPlay renders reliably on every Samsung panel (a non-origin rect drifts / goes black; see
// avplay.ts) — so the collapsed nav rail is hidden on this page there instead (App.tsx) rather
// than risk moving that origin. On the web (`BrowserVideoPlayer`, a plain `<video>` — no such
// hardware constraint, see player/browserVideo.ts), the collapsed rail stays visible like every
// other screen, so the whole layout shifts right by RAIL_W to make room for it.
// Fluid/touch devices show a BOTTOM tab bar (MobileTabBar), not a left rail —
// so, like Tizen, they need no horizontal offset either.
const OFFSET_X = (hasTizenAvplay() || isTouchMobile()) ? 0 : RAIL_W;
const FLUID = isTouchMobile();
const PW = 768;                                     // compact preview width (~40%)
const PH = Math.round(PW * 9 / 16);                 // 432 — always 16:9
const PREVIEW_RECT: [number, number, number, number] = [OFFSET_X, 0, PW, PH];
const R_X = OFFSET_X + PW + 44;                     // right area left edge (44px gutter)
const R_W = 1920 - R_X - 56;                        // right area width (56px right inset)
const CHIP_TOP = 40;                                // category chip row top
const CHIP_H = 56;                                  // category chip row height (desktop/TV — 1920 canvas, large chips)
const LIST_TOP = CHIP_TOP + CHIP_H + 28;            // channel list starts below the chips
// Mobile's own header height — deliberately separate from CHIP_H above. The
// desktop/TV chips (fontSize 21, 48px tall) are sized for a 1920 canvas viewed
// from a couch; reusing that same size+CHIP_H for a ~360-430px-wide phone
// screen is what caused categories + the fav/guide buttons to not fit. Keep
// these independent so the desktop/TV layout is untouched by mobile tuning.
const FLUID_CHIP_H = 48;                            // mobile category-chip row height
const BOTTOM = 56;                                  // overscan-safe bottom inset
const VWIN = 9;

// Merge freshly-fetched EPG into the store WITHOUT churning the Map identity when
// nothing actually changed — a no-op clone would needlessly re-render ChannelList and
// re-run nowNextLater for every windowed row. Returns the SAME map reference when every
// fetched key already holds the same value.
function mergeEpg(prev: Map<string, Programme[]>, m: Map<string, Programme[]>): Map<string, Programme[]> {
  let changed = false;
  for (const k of m.keys()) { if (prev.get(k) !== m.get(k)) { changed = true; break; } }
  if (!changed) return prev;
  const next = new Map(prev);
  m.forEach((v, k) => next.set(k, v));
  return next;
}

// Placeholder rows shown WHILE the account's channels are still loading — an
// empty `rows` array during that window means "not fetched yet", not "this
// source has zero channels", so it must never render the `home.empty` copy
// (that read as "no channels in this source" the instant the guide opened,
// before the real list had a chance to arrive). Mirrors ChannelList's own row
// geometry (76px + 6px gap) so the list doesn't jump/reflow once real rows swap in.
function ChannelListSkeleton() {
  return (
    <div style={{ padding: `0 ${space.md}px`, display: 'flex', flexDirection: 'column', gap: 6 }}>
      {Array.from({ length: 7 }).map((_, i) => (
        <div key={i} style={{ height: 76, borderRadius: radius.md, display: 'flex', alignItems: 'center', gap: space.md, padding: `0 ${space.md}px` }}>
          <Skeleton width={56} height={56} radiusPx={radius.sm} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
            <Skeleton width="40%" height={16} />
            <Skeleton width="65%" height={14} />
          </div>
        </div>
      ))}
    </div>
  );
}

// Survives the unmount while the full-screen player is up, so RETURNING from
// playback restores the category + channel you were on (a fresh entry from another
// section resets to the first category instead). Module scope = outlives the mount.
const SEM_CANAIS: Channel[] = [];
let savedTvState: { sourceId?: string; groupKey: string; focusedRow: number } | null = null;

export function Tv({ channels, sourceId, showNoIptvSetup, sourceLoading = false, onPlay, onCatchup, onPreviewChannel, previewState = 'idle', previewingChannel = null, onOpenNav, restore, onGoToSettings }: {
  channels: Channel[];
  sourceId?: string;
  showNoIptvSetup: boolean;
  /** The account's sources are still being fetched/merged (App.tsx's `loadStatus === 'loading'`).
   *  While true, `channels` may simply not have arrived YET — an empty list here means
   *  "still loading", not "this source truly has zero channels". Must be checked BEFORE
   *  rendering the "no channels" empty state, or every load shows a false-negative flash. */
  sourceLoading?: boolean;
  onPlay: (c: Channel) => void;
  onCatchup: (c: Channel, p: Programme) => void;
  onPreviewChannel?: (c: Channel | null, rect?: [number, number, number, number]) => void;
  /** What the windowed preview is doing — drives the "passing-by" affordance:
   *  idle (resting info) · loading (a glance is coming) · playing (video shown) ·
   *  failed (no glance, but still watchable full-screen). */
  previewState?: PreviewState;
  /** The channel actually loaded into the preview video right now (App.tsx's
   *  `previewing` — only updates once the debounced commit actually fires the
   *  native open, NOT on every D-pad move). Drives the hero's name/program so a
   *  fast sweep — where the OLD channel keeps playing because no new one had time
   *  to load — shows info that matches the video on screen, not the cursor. Null
   *  before the first commit (falls back to the focused row, nothing plays yet). */
  previewingChannel?: Channel | null;
  /** Open the app's nav rail (Back out of the category column). */
  onOpenNav: () => void;
  /** Returning from the player → restore the saved place (don't reset to first). */
  restore?: boolean;
  /** Keeps the "no source" CTA fully in-app — switches to Settings rather than
   *  leaving the app for a browser hand-off. See NoIptvSourceState's doc. */
  onGoToSettings?: () => void;
}) {
  const t = useT();
  const favorites = useFavorites();
  const recents = useRecentChannels();
  const showAdult = useShowAdult();
  const nowSec = useAgora();
  const { start: winStart, end: winEnd } = guideWindow(nowSec); // anda de meia em meia hora

  const visible = useMemo(
    () => (showAdult ? channels : channels.filter((c) => !channelIsAdult(c))),
    [channels, showAdult],
  );
  const favChannels = useMemo(() => {
    if (!sourceId) return [];
    const want = new Set(favorites.filter((f) => f.source_id === sourceId).map((f) => f.channel_id));
    return visible.filter((c) => want.has(channelKeyOf(c)));
  }, [favorites, visible, sourceId]);
  const recentChannels = useMemo(() => {
    if (!sourceId) return [];
    return recents.filter((r) => r.source_id === sourceId)
      .map((r) => channels.find((c) => channelKeyOf(c) === channelKeyOf(r.channel)) ?? r.channel)
      .filter((c) => showAdult || !channelIsAdult(c));
  }, [recents, channels, sourceId, showAdult]);

  const groups = useMemo(() => {
    const g: { key: string; label: string; channels: Channel[] }[] = [];
    if (favChannels.length) g.push({ key: 'fav', label: t('live.favorites'), channels: favChannels });
    if (recentChannels.length) g.push({ key: 'rec', label: t('live.recent'), channels: recentChannels });
    g.push({ key: 'all', label: t('guide.all'), channels: visible });
    for (const grp of channelsByGenre(visible)) {
      if (showAdult || grp.genre !== 'adult') g.push({ key: grp.genre, label: grp.label, channels: grp.channels });
    }
    return g;
  }, [favChannels, recentChannels, visible, showAdult, t]);

  // On a restore mount (returning from the player), seed from the saved place.
  const restoreState = restore && savedTvState && savedTvState.sourceId === sourceId ? savedTvState : null;
  // Selection tracked by a stable KEY, not a numeric index — `groups` reorders
  // as data streams in (favourites/recents start EMPTY and get PREPENDED once
  // they load), so an index alone silently pointed at the wrong category the
  // instant that happened (e.g. "Todos" at position 0 while empty → the
  // moment Favoritos loads and gets prepended, index 0 now means "Favoritos"
  // even though the user never touched it — the exact "chips flash/reorder"
  // bug reported). Deriving the index from the key every render is immune to
  // that: the SAME category stays selected no matter where it slides to.
  const [groupKey, setGroupKey] = useState<string>(restoreState?.groupKey ?? 'all');
  const groupIdx = Math.max(0, groups.findIndex((g) => g.key === groupKey));
  const rows = groups[groupIdx]?.channels ?? SEM_CANAIS;
  const [focusedRow, setFocusedRow] = useState(restoreState?.focusedRow ?? 0);
  // Drives ChannelList's scroll/virtualization window — anchored to keyboard/
  // remote/wheel-driven changes only (see lib/useKeyboardAnchor.ts), so mouse
  // hover over an already-visible row updates the hero/preview (via the live
  // `focusedRow` below) without yanking the whole list into a new scroll spot.
  const scrollAnchorRow = useKeyboardAnchor(focusedRow);
  const [focused, setFocused] = useState<Channel | null>(rows[focusedRow] ?? rows[0] ?? null);
  const [epg, setEpg] = useState<Map<string, Programme[]>>(new Map());
  // Em que janela cada canal foi pedido: quando ela anda, pede de novo por trás do que já está na tela.
  const pedidos = useRef(new Map<string, number>());
  const [showGrid, setShowGrid] = useState(false);

  // Reset the list to the top when the user PICKS a new category — but NOT on the
  // first run (which would clobber a restored focusedRow).
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return; }
    setFocusedRow(0); setFocused(rows[0] ?? null);
  }, [groupKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Persist the current place so a play → return restores it.
  useEffect(() => { savedTvState = { sourceId, groupKey, focusedRow }; }, [sourceId, groupKey, focusedRow]);

  // Bulk-fetch the DEEP 12h schedule for the channels around focus (one cache-first
  // call). DEBOUNCED 250ms keyed on focusedRow: a fast hold-Down sweep fires ONE
  // trailing fetch at rest instead of one per fly-by row (the deep schedule only
  // matters for the channel you STOP on; the group prefetch below already covers
  // now/next for everyone you pass). Cleared on the next move so a stale fetch from a
  // prior focus can't land.
  useEffect(() => {
    const h = setTimeout(() => {
      const slice = rows.slice(Math.max(0, focusedRow - VWIN), focusedRow + VWIN + 1);
      const need = slice.map((c) => c.tvg_id).filter((id): id is string => !!id && pedidos.current.get(id) !== winStart);
      if (!sourceId || !need.length) return;
      // Um pedido por canal, então só os da tela, e cada linha preenche ao chegar.
      for (const id of need) pedidos.current.set(id, winStart);
      void fetchEpgBulk(sourceId, need, winStart, winEnd, (m) => setEpg((prev) => mergeEpg(prev, m)));
    }, 250);
    return () => clearTimeout(h);
  }, [rows, focusedRow, sourceId, winStart, winEnd]);

  const onFocusRow = useCallback((i: number, c: Channel) => {
    setFocusedRow(i);
    setFocused(c);
    // No live-preview engine on touch at all (see the FLUID render branch below —
    // there's no video, no windowed rect to fill). Netflix/Prime/Apple TV never
    // autoplay a stream just because a list row scrolled to rest; each row's own
    // now/next text (ChannelList) already carries the info a preview would show.
    if (FLUID) return;
    onPreviewChannel?.(c, PREVIEW_RECT); // WINDOWED — never full-screen
  }, [onPreviewChannel]);

  useEffect(() => () => onPreviewChannel?.(null), [onPreviewChannel]);

  // Entry: returning from the player restores the channel you were on; a fresh
  // entry lands on the FIRST CATEGORY. Runs once, on mount.
  const enteredRef = useRef(false);
  useEffect(() => {
    if (showNoIptvSetup || enteredRef.current || !groups.length) return;
    enteredRef.current = true;
    if (restoreState) {
      const c = rows[focusedRow] ?? rows[0] ?? null;
      setFocused(c);
      requestAnimationFrame(() => setFocus(`tv-ch-${focusedRow}`));
      if (c && !FLUID) onPreviewChannel?.(c, PREVIEW_RECT);
    } else {
      requestAnimationFrame(() => setFocus(`tv-grp-${groupKey}`));
    }
  }, [groups.length, showNoIptvSetup]); // eslint-disable-line react-hooks/exhaustive-deps

  // Left out of the channel list → the SELECTED category. CAPTURE phase so it runs
  // BEFORE spatial-nav moves (otherwise focus drifts to the geometrically-aligned
  // group). Deterministic — always lands on the selected one.
  const groupKeyRef = useRef(groupKey); groupKeyRef.current = groupKey;
  const focusedRowRef = useRef(focusedRow); focusedRowRef.current = focusedRow;
  const showGridRef = useRef(false); showGridRef.current = showGrid;

  // Enter the channel list at the category's CURRENT cursor row — 0 right after a
  // category change (the reset effect above), or wherever you left off when merely
  // peeking at the column and coming back. OK and Right share this so entry is
  // DETERMINISTIC (never the geometry-nearest row spatial-nav would otherwise pick,
  // and never the hardcoded row-0 that silently fails when it's scrolled out of the
  // window). The target row is always the window centre → guaranteed rendered.
  const enterList = useCallback(() => {
    requestAnimationFrame(() => setFocus(`tv-ch-${focusedRowRef.current}`));
  }, []);

  // Chip TAP (touch): a D-pad never "enters" a chip without first RESTING focus
  // on it — so `onFocus` (below) is what actually switches `groupIdx` there,
  // and `onEnter`/OK just hands off into the list. A touch tap skips focus
  // entirely (FocusButton's onClick calls onEnter directly, see FocusButton.tsx)
  // — so on FLUID, `onEnter` must ALSO select the group itself, or tapping a
  // chip silently does nothing to the list. Desktop/TV keeps the old
  // enter-list hand-off; touch stays on the list in place (no focus to jump).
  const selectGroup = useCallback((i: number) => {
    const key = groups[i]?.key;
    if (key) setGroupKey(key);
    if (!FLUID) enterList();
  }, [enterList, groups]);
  const groupsRef = useRef(groups); groupsRef.current = groups;

  // ◀▶ na lista troca a categoria sem tirar o foco da lista. A fila de cima vai
  // junto (efeito abaixo) e o foco cai na 1ª linha da categoria nova SÓ depois
  // que ela está na tela: focar antes erra a linha (a janela ainda é a velha).
  const focarAposTroca = useRef<string | null>(null);
  const trocarCategoria = useCallback((i: number) => {
    const key = groupsRef.current[i]?.key;
    if (!key) return;
    focarAposTroca.current = key;
    setGroupKey(key); setFocusedRow(0);
  }, []);
  useEffect(() => {
    if (focarAposTroca.current !== groupKey || focusedRow !== 0) return;
    focarAposTroca.current = null;
    requestAnimationFrame(() => setFocus(doesFocusableExist('tv-ch-0') ? 'tv-ch-0' : tvGroup(groupKey)));
  }, [groupKey, focusedRow]);

  // A categoria trocada pela lista (◀▶) fica à vista na fileira de cima, que rola
  // sozinha: o foco continua na lista, então o scrollOnFocus do chip não age.
  useEffect(() => {
    if (FLUID) return;
    const el = document.querySelector(`[data-grupo="${CSS.escape(groupKey)}"]`);
    try { el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* webview antiga */ }
  }, [groupKey]);

  // ▲▼◀▶ antes da navegação espacial: as regras e o porquê em lib/teclasDaTvAoVivo.ts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (showNoIptvSetup) return;
      if (showGridRef.current) return; // the grid owns its keys
      const gs = groupsRef.current;
      const acao = teclaNaTvAoVivo(e.keyCode, getCurrentFocusKey() || '', {
        linha: focusedRowRef.current,
        categoria: Math.max(0, gs.findIndex((g) => g.key === groupKeyRef.current)),
        categorias: gs.length,
      });
      if (!acao) return;
      if (acao.tipo === 'entrarNaLista') enterList();
      else if (acao.tipo === 'irParaACategoria') void setFocus(`tv-grp-${groupKeyRef.current}`);
      else if (acao.tipo === 'trocarDeCategoria') trocarCategoria(acao.indice);
      else if (acao.tipo === 'irParaOGuia') void setFocus(BOTAO_GUIA);
      e.preventDefault(); e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [enterList, showNoIptvSetup, trocarCategoria]);

  // Back ladder (Netflix-style — never jumps to Home): full grid → close · channel
  // list → SELECTED category · category column → nav rail.
  const closeGrid = useCallback(() => {
    setShowGrid(false);
    requestAnimationFrame(() => setFocus(`tv-ch-${focusedRowRef.current}`));
  }, []);

  useEffect(() => pushBackGuard(() => {
    if (showNoIptvSetup) { onOpenNav(); return true; }
    if (showGridRef.current) { closeGrid(); return true; }
    const cur = getCurrentFocusKey() || '';
    if (cur === 'tv-fav-btn' || cur === 'tv-guide-btn') { enterList(); return true; }
    if (cur.startsWith('tv-ch-')) { void setFocus(`tv-grp-${groupKeyRef.current}`); return true; }
    if (cur.startsWith('tv-grp-')) { onOpenNav(); return true; }
    return false; // rail open / elsewhere → let the app handle Back (exit prompt)
  }), [closeGrid, enterList, onOpenNav, showNoIptvSetup]);

  // Stop the windowed preview while the full grid is up (it's its own view).
  useEffect(() => { if (showGrid) onPreviewChannel?.(null); }, [showGrid, onPreviewChannel]);
  useEffect(() => { if (showNoIptvSetup) onPreviewChannel?.(null); }, [showNoIptvSetup, onPreviewChannel]);

  useRemoteKey((code) => {
    if (showNoIptvSetup) return;
    if (showGrid) return; // the grid owns its keys (FocusButton); Back via the guard
    if (code === KEY.RED && focused && sourceId) void toggleFavorite(sourceId, focused);
    else if (code === KEY.GREEN && sourceId) setShowGrid(true);
  });

  const favIds = useMemo(() => new Set(favChannels.map(channelKeyOf)), [favChannels]);
  // The channel actually shown by the hero: the committed preview target when one
  // exists (matches the video on screen), else the raw focus (nothing preview-
  // committed yet, e.g. the very first row on entry). See the previewingChannel
  // prop doc — this is the fix for the info desyncing from the video on a fast sweep.
  const heroChannel = previewingChannel ?? focused;
  // The focused channel's schedule from now forward (a real time-ordered guide,
  // not just now/next/later) — reuses the EPG already bulk-fetched for the list.
  // Memoised: these recompute ONLY when the focused channel / EPG / minute change,
  // not on every unrelated Tv re-render (preview-state ticks, etc.) — keeps the
  // per-D-pad-move work to the minimum that showing a new channel actually requires.
  const schedule = useMemo(
    () => upcomingSchedule(heroChannel?.tvg_id ? epg.get(heroChannel.tvg_id) ?? [] : [], nowSec, 6),
    [heroChannel, epg, nowSec],
  );
  // What's on the focused channel RIGHT NOW — shown in the preview so the user,
  // while passing by, knows what this is before deciding to wait for the glance.
  const liveNow = useMemo(
    () => schedule.find((p) => p.start_epoch <= nowSec && nowSec < p.stop_epoch),
    [schedule, nowSec],
  );
  // For a scheduleless 24h/FAST loop, a name-derived "now playing" (free, no EPG) so
  // the panel reads as intentional rather than blank. Null for normal no-guide channels.
  const synthNow = useMemo(
    () => (!schedule.length && heroChannel ? synthNowPlaying(heroChannel.name) : null),
    [schedule, heroChannel],
  );

  // LAZY program enrichment: when the user RESTS on a channel whose now-playing program
  // is a movie/series, fetch its TMDB poster + synopsis + ★ (globally cached server-side)
  // and turn the bare info card into a poster billboard. Debounced (only the channels you
  // actually pause on), race-guarded, off the guide-load path — one call per rest, never
  // per focus move. Cleared the instant focus/programme changes so a stale poster never lingers.
  const [enrich, setEnrich] = useState<ProgramEnrich | null>(null);
  const enrichReq = useRef(0);
  useEffect(() => {
    const title = liveNow?.title || '';
    setEnrich(null);
    if (!heroChannel || !sourceId || !title) return;
    const my = ++enrichReq.current;
    const h = setTimeout(() => {
      void fetchProgramEnrich(sourceId, title).then((e) => { if (enrichReq.current === my) setEnrich(e); });
    }, 600);
    return () => clearTimeout(h);
  }, [heroChannel, liveNow, sourceId]);

  if (showNoIptvSetup) {
    return (
      <div style={emptyRoot}>
        <NoIptvSourceState focusKey="tv-iptv-setup" autoFocus edge onGoToSettings={onGoToSettings} />
      </div>
    );
  }

  if (showGrid) {
    const grid = (
      <GuideGrid channels={rows} sourceId={sourceId} title={t('home.guide')} initialRow={focusedRow}
        emptyLabel={t('home.empty')} liveLabel={t('epg.liveNow')} onPlay={onPlay} onCatchup={onCatchup} onClose={closeGrid} />
    );
    // Unlike Tv.tsx's own list view, GuideGrid never hardcoded any 1920-canvas
    // geometry and hosts no video — it's a horizontally-scrollable time-grid table
    // (fixed inset:0 + flex, `pxForSec`/`scrollX` positioned relative to its own
    // track, not the viewport). So it reflows to any real width already — no canvas
    // fallback needed here, unlike GuideGrid's sibling views above.
    return grid;
  }

  // Fluid/touch mobile layout: no video preview at all — on touch there's no
  // "resting focus" the way a D-pad has, so a live-preview box would just
  // autoplay whatever the finger last scrolled past (burning data/battery for
  // a stream nobody asked for) or sit static and eat ~40% of a phone's height
  // for no benefit. This mirrors YouTube TV / Sling TV / fuboTV's own mobile
  // Guide tab: category chips up top, then a plain scrollable list where each
  // row already carries the channel + what's on now + a progress bar
  // (ChannelList) — tapping a row opens the full-screen player directly, same
  // one-tap-to-play as everywhere else in FLUID. The desktop/TV branch below
  // (unreachable here) keeps its windowed live glance — that's the 10-foot,
  // D-pad-driven "passing by" affordance a phone has no equivalent of.
  //
  // 2026-07-23 mobile header redesign: this row previously reused the
  // desktop/TV chip sizing (48px-tall, 21px-font chips built for a 1920
  // canvas) plus TWO icon buttons crammed at the end — none of it fit a
  // ~360-430px phone width. Two changes, following how App Store / Netflix /
  // YouTube TV structure a filter-chip header on mobile:
  //  1. Smaller, mobile-native chip sizing (fluidChip/fluidCountBadge below),
  //     so 3-4 categories are legible AND scannable at a glance, same idea as
  //     any app's horizontally-scrolling filter row (App Store's category
  //     chips, Netflix's genre row).
  //  2. The standalone favourite-toggle button is GONE — "toggle favourite of
  //     whatever's currently centred" doesn't map to touch (there's no
  //     resting focus concept to reference), and it duplicated a destination
  //     that already exists as its own filter chip ("Favoritos", pushed into
  //     `groups` above when non-empty). Favouriting itself still works on
  //     mobile — from the full-screen player's OSD while watching (App.tsx's
  //     `togglePlayingFav`), the natural "I'm watching this, save it" moment,
  //     same as adding a song to a playlist mid-play rather than from a list
  //     header. The Guide button stays (a real second destination, the full
  //     schedule grid) but now carries a text label — a bare icon read as
  //     unclear ("guide" isn't an obvious glyph); a small label removes the
  //     ambiguity the same way a bottom tab always pairs an icon with a word.
  if (FLUID) {
    return (
      <div style={root}>
        <div style={fluidChipRow}>
          <div style={fluidChipScroll}>
            {groups.map((g, i) => {
              const active = i === groupIdx;
              return (
                // focusKey keyed by the group's STABLE key (not its volatile array
                // index): favorites/recentes load async and get PREPENDED, so a
                // category's index shifts under it. useFocusable only registers a
                // focusKey once at mount — an index-based key left the OLD chip at
                // that index (e.g. "Todos", now shifted to a new index) still
                // registered under it alongside the NEW chip that took over that
                // index (e.g. "Favoritos"), so both showed the focus ring at once.
                <FocusButton key={g.key} focusKey={tvGroup(g.key)} variant="chip" radiusPx={radius.pill} scrollOnFocus
                  onFocus={() => { if (groups[i]) setGroupKey(groups[i].key); }} onEnter={() => selectGroup(i)}>
                  <div style={fluidChip(active)}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.label}</span>
                    <span style={fluidCountBadge(active)}>{g.channels.length}</span>
                  </div>
                </FocusButton>
              );
            })}
          </div>
          <FocusButton focusKey="tv-guide-btn" variant="chip" radiusPx={radius.pill}
            onEnter={() => { if (sourceId) setShowGrid(true); }}>
            <div style={fluidGuideChip}>
              <Icon name="guide" size={16} />
              <span>{t('home.guide')}</span>
            </div>
          </FocusButton>
        </div>

        <div style={{ ...fluidListPanel, top: FLUID_CHIP_H }}>
          {sourceLoading ? <ChannelListSkeleton />
            : rows.length === 0
            ? <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}><EmptyChannelsState label={t('home.empty')} /></div>
            : <ChannelList channels={rows} epg={epg} nowSec={nowSec} isFav={(c) => favIds.has(channelKeyOf(c))}
                focusedRow={scrollAnchorRow} focusPrefix="tv-ch" liveLabel={t('epg.liveNow')}
                onFocusRow={onFocusRow} onPlay={onPlay}
                onToggleFav={(c) => { if (sourceId) void toggleFavorite(sourceId, c); }} />}
        </div>
      </div>
    );
  }

  const body = (
    <div style={root}>
      {/* LEFT — the live preview (top-left, origin-anchored video hole) + the focused channel's
          program info below it. All chrome lives in ChannelHero. */}
      <ChannelHero channel={heroChannel} previewState={previewState} enrich={enrich}
        onPlay={() => { if (heroChannel) onPlay(heroChannel); }}
        liveNow={liveNow} synthNow={synthNow} schedule={schedule} nowSec={nowSec} previewW={PW} previewH={PH} previewX={OFFSET_X} />

      {/* RIGHT — category tabs (horizontal) over a wide channel-list spine. The SELECTED
          category reads as a soft underline; the D-pad cursor adds the FocusButton ring.
          Favorito e Guia vêm FIXOS no começo da fileira, com a bolinha da tecla colorida
          do controle (vermelha, verde): antes ficavam no rodapé com só um ícone, e quem
          tem as teclas coloridas não sabia qual apertar. Quem não tem chega pelo ◀. */}
      <div style={chipRow}>
        <div style={acoes}>
          <FocusButton focusKey="tv-fav-btn" variant="chip" radiusPx={radius.pill} edge
            onEnter={() => { if (focused && sourceId) void toggleFavorite(sourceId, focused); }}>
            <div style={actionChip}>
              <span style={teclaColorida(COR_VERMELHA)}><Icon name={focused && favIds.has(channelKeyOf(focused)) ? 'starFilled' : 'star'} size={17} /></span>
              <span style={{ marginLeft: 10 }}>{t('live.favorite')}</span>
            </div>
          </FocusButton>
          <span style={{ width: space.sm, flexShrink: 0 }} />
          <FocusButton focusKey="tv-guide-btn" variant="chip" radiusPx={radius.pill}
            onEnter={() => { if (sourceId) setShowGrid(true); }}>
            <div style={actionChip}>
              <span style={teclaColorida(COR_VERDE)}><Icon name="guide" size={17} /></span>
              <span style={{ marginLeft: 10 }}>{t('home.guide')}</span>
            </div>
          </FocusButton>
          <span style={divisor} />
        </div>
        <div style={chipStrip}>
          {groups.map((g, i) => {
            const active = i === groupIdx;
            return (
              // See the FLUID branch above for why this is keyed by g.key, not i.
              <FocusButton key={g.key} focusKey={tvGroup(g.key)} variant="chip" radiusPx={radius.pill} scrollOnFocus
                onFocus={() => { if (groups[i]) setGroupKey(groups[i].key); }} onEnter={() => selectGroup(i)}>
                <div style={chip(active)} data-grupo={g.key}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.label}</span>
                  <span style={countBadge(active)}>{g.channels.length}</span>
                </div>
              </FocusButton>
            );
          })}
        </div>
      </div>

      <div style={listPanel}>
        {sourceLoading ? <ChannelListSkeleton />
          : rows.length === 0
          ? <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}><EmptyChannelsState label={t('home.empty')} /></div>
          : <ChannelList channels={rows} epg={epg} nowSec={nowSec} isFav={(c) => favIds.has(channelKeyOf(c))}
              focusedRow={scrollAnchorRow} focusPrefix="tv-ch" liveLabel={t('epg.liveNow')}
              onFocusRow={onFocusRow} onPlay={onPlay} />}
      </div>

    </div>
  );
  // FLUID already returned its own stacked layout above — this desktop/Tizen path
  // is unreachable when FLUID, so it's always the plain 1920-canvas body (the outer
  // Stage/ScaledCanvas already wraps it).
  return body;
}

// Stays transparent — ChannelHero (a child of this root) contains the
// preview video's one legit see-through hole (`previewBox`), and an opaque
// background HERE would paint over that hole before ChannelHero ever gets a
// chance to punch it out (a parent's own background paints behind ALL of
// its children, video plane included, since the video sits BEHIND `root` in
// the DOM). Only `listPanel` below (which never overlaps the preview) needs
// its own explicit opaque fill.
const root: React.CSSProperties = { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0 };
const emptyRoot: React.CSSProperties = {
  position: 'fixed', top: 0, right: 0, overflowY: 'auto', ...contentInset(FLUID),
  display: 'grid', placeItems: 'center', padding: `${space.x5}px`, background: color.bg,
};
// Category chips — a horizontal row above the list. Left/Right move between categories
// (live-filtering the list); Down / OK enters the list.
const chipRow: React.CSSProperties = {
  position: 'absolute', left: R_X, top: CHIP_TOP, width: R_W, height: CHIP_H,
  display: 'flex', alignItems: 'center',
};
const acoes: React.CSSProperties = { display: 'flex', alignItems: 'center', flexShrink: 0, height: '100%' };
const divisor: React.CSSProperties = { width: 2, height: 32, background: color.border, margin: `0 ${space.md}px`, flexShrink: 0 };
// As cores das teclas do controle (as mesmas da Samsung e do Android TV).
const COR_VERMELHA = '#E5484D';
const COR_VERDE = '#30A46C';
const chipStrip: React.CSSProperties = {
  flex: 1, minWidth: 0, height: '100%', display: 'flex', alignItems: 'center', gap: space.sm,
  // Native horizontal scroll (not overflow:hidden): chips aren't windowed/virtualized,
  // so this lets mouse wheel/trackpad and touch swipe reach chips scrolled out of
  // view — `scrollOnFocus` (FocusButton's scrollIntoView) already covers D-pad/
  // keyboard. Scrollbar hidden globally (global.css `::-webkit-scrollbar`).
  overflowX: 'auto', overflowY: 'hidden', overscrollBehaviorX: 'contain',
};
// Fluid/touch mobile equivalent of chipRow — pinned to the very TOP of the
// screen now (there's no video above it to push it down), full width (no left
// rail to offset around), with the Guide button pinned at the right end
// (outside the scrollable chip strip, so it's always reachable) instead of
// living in its own separate hint bar (no vertical room to spare on a phone).
const fluidChipRow: React.CSSProperties = {
  position: 'absolute', top: 0, left: 0, right: 0, height: FLUID_CHIP_H,
  display: 'flex', alignItems: 'center', gap: space.sm, padding: `0 ${space.md}px`,
};
const fluidChipScroll: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: space.sm, flex: 1, minWidth: 0,
  overflowX: 'auto', overflowY: 'hidden', overscrollBehaviorX: 'contain',
};
function chip(active: boolean): React.CSSProperties {
  return {
    display: 'inline-flex', alignItems: 'center', height: 48, padding: `0 ${space.xl}px`,
    fontSize: 21, fontWeight: active ? 700 : 600, whiteSpace: 'nowrap', letterSpacing: 0.2,
    color: active ? color.accentBright : color.textMuted,
    background: active ? 'rgba(139,92,246,0.16)' : 'transparent',
    borderRadius: radius.pill,
    transition: 'color 160ms ease, background 160ms ease',
  };
}
// Channel-count badge inside a category tab — a filled accent chip when selected, faint otherwise.
function countBadge(active: boolean): React.CSSProperties {
  return {
    marginLeft: space.sm, minWidth: 24, height: 24, padding: '0 7px', borderRadius: radius.pill,
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700,
    color: active ? '#08080b' : 'rgba(255,255,255,0.5)',
    background: active ? color.accentBright : 'rgba(255,255,255,0.08)',
  };
}
// Mobile category chip — a scaled-DOWN sibling of `chip()` above, NOT a shared
// function: the desktop/TV version is deliberately large (couch viewing
// distance, D-pad target size); reusing it here is what made categories +
// buttons not fit on a phone. Sized like any mobile filter-chip row (App
// Store category chips, Netflix's genre row): compact enough that 3-4 tabs
// plus the Guide button all sit comfortably on one line.
function fluidChip(active: boolean): React.CSSProperties {
  return {
    display: 'inline-flex', alignItems: 'center', height: 34, padding: `0 ${space.md}px`,
    fontSize: 14, fontWeight: active ? 700 : 600, whiteSpace: 'nowrap', letterSpacing: 0.1,
    color: active ? color.accentBright : color.textMuted,
    background: active ? 'rgba(139,92,246,0.16)' : color.bgRaise,
    borderRadius: radius.pill,
    transition: 'color 160ms ease, background 160ms ease',
  };
}
// Mobile equivalent of `countBadge()` — smaller, matching `fluidChip`'s scale.
function fluidCountBadge(active: boolean): React.CSSProperties {
  return {
    marginLeft: 6, minWidth: 18, height: 18, padding: '0 5px', borderRadius: radius.pill,
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700,
    color: active ? '#08080b' : 'rgba(255,255,255,0.5)',
    background: active ? color.accentBright : 'rgba(255,255,255,0.08)',
  };
}
// The Guide button, mobile-sized to match `fluidChip` — icon + a text label
// (an icon alone read as unclear; "guide" isn't a self-explanatory glyph the
// way e.g. a magnifying glass is). Sits outside the scrollable chip strip so
// it's always reachable regardless of how many categories there are.
const fluidGuideChip: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, height: 34, padding: `0 ${space.md}px`,
  borderRadius: radius.pill, background: color.bgRaise, color: color.textSec,
  fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0,
};
// Wide channel-list spine — OPAQUE (see `root` above). The video only ever needs to
// show through ChannelHero's own small `previewBox`, which sits entirely to the left
// of this panel; this being "transparent" was the actual white-background bug.
const listPanel: React.CSSProperties = {
  position: 'absolute', left: R_X, top: LIST_TOP, width: R_W, bottom: BOTTOM,
  background: color.bg,
};
// Fluid/touch mobile equivalent — full width, and reserves the bottom tab bar's
// height instead of the desktop's fixed overscan-safe BOTTOM inset.
const fluidListPanel: React.CSSProperties = {
  position: 'absolute', left: 0, right: 0, bottom: TAB_BAR_H,
  background: color.bg,
};
// O ícone vai DENTRO de um círculo da cor da tecla do controle: a cor é o que se
// procura no controle, o ícone diz o que faz. Uma bolinha de 10 px ao lado do texto
// não se via do sofá.
function teclaColorida(cor: string): React.CSSProperties {
  return { width: 32, height: 32, borderRadius: 999, background: cor, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 };
}
const actionChip: React.CSSProperties = {
  display: 'flex', alignItems: 'center', padding: '6px 20px 6px 6px',
  borderRadius: radius.pill, background: color.bgRaise, color: color.text, fontSize: 20, whiteSpace: 'nowrap',
};
