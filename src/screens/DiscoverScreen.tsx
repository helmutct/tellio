/**
 * DiscoverScreen — the adaptive Home. Composes itself from whatever the active
 * source carries: a pinned SPOTLIGHT, Continue watching (local resume), Live now
 * (channels), and the owned-library discovery rails (Movies/Series/genre).
 *
 * The spotlight FOLLOWS FOCUS (same model as Movies/Series): as you move across
 * cards it shows that title's backdrop · year · ★ · genres · synopsis (via
 * useTitleEnrichment, cached + debounced); on a live channel it shows just the
 * channel name (channels have no catalog details). It is PASSIVE — no Play/Trailer
 * buttons; those live on the full title page you open by pressing OK on a card.
 * The rails scroll UNDER the pinned spotlight, which stays put — so nothing is
 * ever clipped at the top.
 */
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doesFocusableExist } from '@noriginmedia/norigin-spatial-navigation';
import { focusWhenReady } from '../lib/focus';
import { fetchEpgCached } from '../lib/api';
import { catalogRails } from '../lib/enrich';
import { useTitleEnrichment } from '../lib/useTitleEnrichment';
import { useRowWindowing } from '../lib/useRowWindowing';
import type { PreviewState } from '../lib/previewState';
import { listResumable, type ResumeListItem } from '../lib/resume';
import { useMyList, type MyListItem } from '../lib/mylist';
import { buildChannelIndex } from '../lib/channelIndex';
import { useFavorites, channelKeyOf } from '../lib/favorites';
import { useRecentChannels } from '../lib/recentChannels';
import { useReminders } from '../lib/reminders';
import { channelIsAdult } from '../lib/genres';
import { useShowAdult } from '../lib/useSettings';
import { aoMudarCatalogo } from '../lib/provedor/catalogoCliente';
import { hasTizenAvplay } from '../player/createPlayer';
import type { CatalogRail, Channel, OwnedTitle, Programme } from '../lib/types';
import { color, font, gap, radius, space } from '../ui/tokens';
import { RAIL_W, contentInset } from '../ui/NavRail';
import { isTouchMobile } from '../webShell/deviceClass';
import { useViewportTier } from '../webShell/useViewportTier';
import { Rail } from '../ui/Rail';
import { PosterRail, type PosterDatum } from '../ui/PosterRail';
import { UnifiedBillboard, type BillboardView } from '../ui/UnifiedBillboard';
import { Skeleton } from '../ui/Skeleton';
import { POSTER_H, POSTER_W } from '../ui/PosterCard';
import { CARD_W as CHANNEL_CARD_W, CARD_H as CHANNEL_CARD_H } from '../ui/ChannelCard';
import { NoIptvSourceState } from '../ui/NoIptvSourceState';
import { EmptyChannelsState } from '../ui/EmptyChannelsState';
import { railHasFocus } from '../lib/remote';
import { useT } from '../lib/i18n';
import { horaCurta } from '../lib/formatoData';

type Spot =
  | { kind: 'title'; title: string; tmdbId?: number | null; mediaKind: 'movie' | 'tv'; poster: string | null; playId?: string | null; year?: string | null }
  | { kind: 'channel'; name: string; logo?: string | null; group?: string | null; tvgId?: string }
  | null;

const titleSpot = (o: { title: string; tmdb_id?: number | null; kind: 'movie' | 'series'; poster?: string | null; play_id?: string | null; year?: string | null }): Spot => ({
  kind: 'title', title: o.title, tmdbId: o.tmdb_id, mediaKind: o.kind === 'series' ? 'tv' : 'movie', poster: o.poster ?? null, playId: o.play_id, year: o.year,
});

/** Quantas fileiras de conteúdo montam na hora, e quantas por etapa depois (ver `railsMontadas`). */
const FILEIRAS_DE_SAIDA = 4;
const FILEIRAS_POR_ETAPA = 3;

export function DiscoverScreen({ channels, hasVod, showNoIptvSetup, sourceLoading, sourceId, restoreFocus, onPlayChannel, onOpenOwned, onResume, onOpenMyList, onPreviewChannel, previewState, previewingChannel = null, onGoToSettings }: {
  channels: Channel[];
  hasVod: boolean;
  showNoIptvSetup: boolean;
  /** On Back from a detail opened here, the focus key of the card to restore
   *  (so focus returns to it instead of the top of the page). */
  restoreFocus?: string;
  /** The active source's channels are still loading — so we show a skeleton, not
   *  the "no channels" empty state (which flashed on every cold start). */
  sourceLoading: boolean;
  /** Active source id — for favorite filtering + the ★ indicator. */
  sourceId?: string;
  onPlayChannel: (c: Channel) => void;
  onOpenOwned: (o: OwnedTitle) => void;
  onResume: (r: ResumeListItem) => void;
  onOpenMyList: (m: MyListItem) => void;
  /** Request a WINDOWED live preview of the focused channel into the billboard rect
   *  (null = stop). The rect keeps the video contained to the hero, never full-page. */
  onPreviewChannel?: (c: Channel | null, rect?: [number, number, number, number]) => void;
  /** Shared preview state (idle/loading/playing/failed/skipped) — drives the billboard
   *  transparency when playing + the loading dot / "press OK to watch" affordance,
   *  uniform with the TV guide. */
  previewState?: PreviewState;
  /** The channel actually loaded into the preview video right now (App.tsx's
   *  `previewing` — only updates once the debounced commit fires the native open,
   *  NOT on every focus move). Drives the billboard's name/program so a fast sweep
   *  — where the OLD channel keeps playing because no new one had time to load —
   *  shows info matching the video on screen, not the cursor. Null before the
   *  first commit (falls back to the focused spot, nothing plays yet). */
  previewingChannel?: Channel | null;
  /** Keeps the "no source" CTA fully in-app — switches to Settings rather than
   *  leaving the app for a browser hand-off. See NoIptvSourceState's doc. */
  onGoToSettings?: () => void;
}) {
  const t = useT();
  const vp = useViewportTier();
  const spotH = computeSpotH(FLUID, vp.height, vp.isPortrait);
  const myList = useMyList();
  const favorites = useFavorites();
  const recents = useRecentChannels();
  const reminders = useReminders();
  const showAdult = useShowAdult();

  // SafeSearch (default): adult channels are kept OUT of the passive Home rails.
  // They stay fully reachable in the Guide/browse + explicit search; the opt-in
  // setting flips them back in here.
  const visibleChannels = useMemo(
    () => (showAdult ? channels : channels.filter((c) => !channelIsAdult(c))),
    [channels, showAdult],
  );

  // Resolve favorite channels (this source) to playable Channel objects from the
  // loaded list (favorites store only id+name+logo, not the stream URL).
  const favChannels = useMemo(() => {
    if (!sourceId) return [];
    const want = new Set(favorites.filter((f) => f.source_id === sourceId).map((f) => f.channel_id));
    return visibleChannels.filter((c) => want.has(channelKeyOf(c)));
  }, [favorites, visibleChannels, sourceId]);
  const favIds = useMemo(() => new Set(favChannels.map(channelKeyOf)), [favChannels]);
  // Recently-watched (this source) — stored Channels, refreshed against the live
  // list when present (fresh URL), else the stored copy.
  // ⚠️ ÍNDICE, NÃO BUSCA LINEAR. Era um `find` sobre os 2.207 canais DENTRO de
  // um `map` sobre até 20 recentes: ~44.000 comparações, cada uma alocando duas
  // strings, no mount da Home e a cada mudança de `channels`. Ver `channelIndex.ts`.
  const chIndex = useMemo(() => buildChannelIndex(channels), [channels]);
  const recentChannels = useMemo(() => {
    if (!sourceId) return [];
    return recents.filter((r) => r.source_id === sourceId)
      .map((r) => chIndex.get(channelKeyOf(r.channel)) ?? r.channel)
      .filter((c) => showAdult || !channelIsAdult(c));
  }, [recents, chIndex, sourceId, showAdult]);
  const [rails, setRails] = useState<CatalogRail[]>([]);
  const [cont, setCont] = useState<ResumeListItem[]>([]);
  const [spot, setSpot] = useState<Spot>(null);
  // ⚠️ `false`, NÃO `!hasVod`. No 1º render `hasVod` ainda é false (ele deriva de
  // `activeSource`, que é assíncrono), então `useState(!hasVod)` nascia TRUE e
  // `contentReady` ficava true por um instante — a página revelava conteúdo antes
  // de saber se há catálogo, e regredia para esqueletos quando `hasVod` chegava.
  // Era literalmente o "carrega algo rapidamente, depois mostra placeholders".
  // O efeito abaixo o marca `true` no mesmo tick quando não há VOD.
  const [railsDone, setRailsDone] = useState(false);
  const { setFocusedRow, rowRef } = useRowWindowing();
  // The hero shows the focused card's details as soon as a REAL focus rests
  // somewhere — including the initial programmatic one TV/desktop-web needs from
  // frame one (Norigin can't compute "move right" from nothing; see
  // `didInitialFocus`/`setFocus(firstKey)` below). That initial focus already
  // paints a visible ring/scale on the card (FocusButton's `focused` via Norigin),
  // so leaving the hero blank/idle alongside it read as a broken/empty screen, not
  // as "nothing selected yet". `setInteracted(true)` now fires right there too, not
  // only on a genuine keypress/hover/restore-from-detail. FLUID skips the hero
  // entirely (see the render below) so this only visibly matters for non-FLUID.
  const [interacted, setInteracted] = useState(!!restoreFocus);
  useEffect(() => {
    if (FLUID || interacted) return;
    const onInput = () => setInteracted(true);
    window.addEventListener('keydown', onInput, { once: true });
    window.addEventListener('mousemove', onInput, { once: true });
    window.addEventListener('pointerdown', onInput, { once: true });
    return () => {
      window.removeEventListener('keydown', onInput);
      window.removeEventListener('mousemove', onInput);
      window.removeEventListener('pointerdown', onInput);
    };
  }, [interacted]);

  // ⚠️ `railsDone` nunca volta a false: a página encolheria ~4.400px para os
  // esqueletos e cresceria de novo. Um catálogo mais novo troca as fileiras no lugar.
  useEffect(() => {
    setCont(listResumable());
    let alive = true;
    if (!hasVod) { setRailsDone(true); return; }
    const ler = () => { void catalogRails(undefined, showAdult).then((r) => { if (alive) { setRails(r); setRailsDone(true); } }); };
    ler();
    const parar = aoMudarCatalogo(ler);
    return () => { alive = false; parar(); };
  }, [hasVod, showAdult, sourceId]);

  // Cada seção reserva o seu lugar com um esqueleto de altura fixa e preenche ali.
  // `catalogRails` trata a própria falha e devolve [], então não há como pendurar.
  const contentReady = railsDone;

  // ⚠️ MONTAGEM EM ETAPAS. A Home tem até 18 fileiras de 24 cartões, ~5 mil nós,
  // e montar tudo de uma vez travava a TV Xiaomi ~1 s depois que os dados
  // chegavam (medido em 2026-12-21), com a tela parada e o controle sem resposta.
  // As primeiras fileiras, as que se veem, montam já; as outras vêm em etapas,
  // como transição, que o React interrompe para atender uma tecla.
  //
  // ⚠️ SÓ CRESCE, nunca desmonta, e não olha o foco: não é a janela por foco
  // que `ui/railFocusStability.test.ts` proíbe.
  //
  // ⚠️ VOLTANDO DE UM TÍTULO monta tudo de uma vez: o cartão de onde a pessoa
  // saiu pode estar na fileira 12, e o foco tem de pousar nele.
  const [railsMontadas, setRailsMontadas] = useState(() => (restoreFocus ? Infinity : FILEIRAS_DE_SAIDA));
  useEffect(() => {
    if (!contentReady || railsMontadas >= rails.length) return;
    const id = setTimeout(() => startTransition(() => setRailsMontadas((n) => n + FILEIRAS_POR_ETAPA)), 0);
    return () => clearTimeout(id);
  }, [contentReady, railsMontadas, rails.length]);
  const showNoIptvSetupState = showNoIptvSetup && contentReady && !sourceLoading
    && !cont.length && !channels.length && !rails.length;
  useEffect(() => {
    if (showNoIptvSetupState) onPreviewChannel?.(null);
  }, [showNoIptvSetupState, onPreviewChannel]);

  // DOM-ORDER row numbering — every visible row gets a UNIQUE, sequential index in the
  // order it renders, so `useRowWindowing`'s scroll map has a clean 1:1 (index ↔ row) and
  // nothing collides. Movies occupy 2..(1+n); the rows after them are offset past the last
  // movie. A rail's position `i` is stable.
  const nMovies = rails.length;
  const ROW = {
    cont: 0, movies: (i: number) => 1 + i,
    channels: 1 + nMovies, mylist: 2 + nMovies, fav: 3 + nMovies, recent: 4 + nMovies, reminders: 5 + nMovies,
  };

  // Now/Next for the focused channel — powers the ChannelHero "info preview".
  // Lazy + cached per tvg-id (a fast sweep across channels fires one fetch each).
  const [chNN, setChNN] = useState<Record<string, { now?: Programme; next?: Programme }>>({});
  const chFetched = useRef(new Map<string, number>()); // até quando vale
  const fetchChNN = useCallback((c: Channel) => {
    const id = c.tvg_id;
    const start = Math.floor(Date.now() / 1000);
    if (!id || !sourceId || (chFetched.current.get(id) ?? 0) > start) return;
    chFetched.current.set(id, start + 1800);
    // 24h lookback (long/airing programme started hours ago) + 24h forward so the
    // "next" shows even when it's many hours out (load_epg_window returns one page).
    fetchEpgCached(c.source_id || sourceId, id, start - 86400, start + 86400)
      .then((progs) => {
        const now = progs.find((p) => start >= p.start_epoch && start < p.stop_epoch);
        const next = progs.find((p) => p.start_epoch >= (now?.stop_epoch ?? start));
        if (now) chFetched.current.set(id, now.stop_epoch);
        setChNN((m) => ({ ...m, [id]: { now, next } }));
      })
      .catch(() => { /* no guide for this channel — the hero shows "Ao vivo" */ });
  }, [sourceId]);
  const focusChannel = useCallback((c: Channel) => {
    setSpot({ kind: 'channel', name: c.name, logo: c.logo, group: c.group, tvgId: c.tvg_id });
    fetchChNN(c);
    // On touch, "focus" is just whatever card a scroll happens to settle on —
    // there's no deliberate D-pad sweep expressing real interest the way there
    // is on a TV remote. Netflix/Prime/Apple TV never autoplay a live stream
    // into the Home hero just because it's the first/scrolled-to item; they
    // show a calm static card and only start playback on an explicit tap. Live
    // streaming here would also burn mobile data/battery for content nobody
    // asked to watch yet. So FLUID never engages the video engine from Home —
    // the hero shows logo + name + now/next (ChannelMedia's static fallback)
    // until the user taps to actually open the channel.
    if (FLUID) return;
    // Never autoplay from the SILENT initial nav-cursor placement either — only once
    // the user has genuinely done something (see `interacted` above). `spot`/`fetchChNN`
    // above still run so the info is ready the instant it's allowed to show; only the
    // video engine itself waits.
    if (!interacted) return;
    previewChannelRef.current = c;
    // WINDOWED into the billboard box — the live preview shows inside the top hero
    // only, never full-page behind the rails (mirrors Tv.tsx's PREVIEW_RECT).
    onPreviewChannel?.(c, billboardRect(spotH));
  }, [fetchChNN, onPreviewChannel, spotH, interacted]);
  // Stop the preview when focus leaves channels (onto a title/VOD card) or the screen.
  const leaveChannel = useCallback(() => { previewChannelRef.current = null; onPreviewChannel?.(null); }, [onPreviewChannel]);
  useEffect(() => () => onPreviewChannel?.(null), [onPreviewChannel]);
  // Guide data for the COMMITTED preview channel too — normally already fetched
  // when it was itself focused a moment ago, but this covers the gap (e.g. a very
  // fast sweep that skipped fetchChNN's debounce window for that particular row).
  useEffect(() => { if (previewingChannel) fetchChNN(previewingChannel); }, [previewingChannel, fetchChNN]);
  // Non-FLUID only (TV/desktop, real hover/D-pad focus): the hero's real pixel
  // box changes with the viewport (window resize) — re-window the SAME
  // still-focused channel into the new box so the video never drifts out of
  // alignment with `heroWrap`. FLUID never sets `previewChannelRef` (see
  // focusChannel above — no autoplay on touch), so this is unreachable there.
  const previewChannelRef = useRef<Channel | null>(null);
  useEffect(() => {
    if (FLUID) return;
    const onResize = () => {
      if (!previewChannelRef.current) return;
      const w = window.innerWidth, h = window.innerHeight;
      onPreviewChannel?.(previewChannelRef.current, billboardRect(computeSpotH(FLUID, h, h >= w)));
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [onPreviewChannel]);

  // A sparse personal list (1 favourite, a 1-item My List) looks poor as a lonely rail
  // near the top — so on the Home we GATE personal rails to a minimum size and drop them
  // BELOW the content (they're always full lists in the You page). Continue-watching +
  // Live stay on top always (highest intent). Mirrors Netflix's "My Netflix" relocation.
  //
  // ⚠️ E O PISO CEDE NUMA FONTE PEQUENA, porque 4 significa coisas opostas em
  // fontes diferentes. Medido nas fontes reais cadastradas: elas vão de 2228
  // canais a 892 — e três estão vazias. Numa fonte de 15 canais, exigir 4
  // favoritos é exigir 27% do catálogo inteiro, e o resultado é uma Home com
  // QUATRO fileiras a menos: My List, favoritos, recentes e lembretes somem
  // todas de uma vez, deixando uma tela quase vazia sem explicar por quê.
  //
  // O raciocínio original ("uma fileira esparsa fica pobre") vale quando há
  // muito mais conteúdo ao redor. Com pouco catálogo, dois favoritos são uma
  // fileira útil — é o que o usuário tem. Então o piso vira 2 abaixo de 60
  // canais, e continua 4 acima: a constante deixa de descrever UMA fonte.
  const RAIL_MIN = channels.length && channels.length < 60 ? 2 : 4;
  const showMyList = myList.length >= RAIL_MIN;
  const showFav = favChannels.length >= RAIL_MIN;
  const showRecent = recentChannels.length >= RAIL_MIN;
  const showReminders = reminders.length >= RAIL_MIN;
  // Whether the user HAS stored favs/recents for this source (known from the local stores
  // BEFORE channels resolve) → lets us reserve those rail slots with a skeleton during the
  // channel merge, but ONLY when the rail will actually appear (never a skeleton→nothing).
  const favStored = favorites.filter((f) => f.source_id === sourceId).length;
  const recentStored = recents.filter((r) => r.source_id === sourceId).length;

  // As fileiras estruturais trazem a chave e o rótulo mora aqui, em cada idioma;
  // as de categoria trazem o nome que o provedor deu.
  const railLabel = useCallback((r: CatalogRail): string => {
    if (r.key.startsWith('cat:')) return r.title;
    const tipo = t(r.kind === 'series' ? 'discover.series' : 'discover.movies');
    return `${tipo} · ${t(r.key.startsWith('recent') ? 'discover.recentlyAdded' : 'discover.topRated')}`;
  }, [t]);

  // The first content card present, in the NEW render order — entry focus + spotlight seed.
  // Leads with high-intent (live, resume) then the content rails; gated personal rails last.
  const firstKey = cont.length ? 'cont-0'
    : rails.length ? 'cr0-0'
    : visibleChannels.length ? 'ch-0-0'
    : showMyList ? 'mlh-0'
    : showFav ? 'ch-1-0'
    : showRecent ? 'ch-2-0'
    : showReminders ? 'prox-0' : null;

  // Seed the spotlight DATA early (so enrichment/guide fetches are already warm by the
  // time the user does interact) — prefer a resume title, else a confident ★ from the
  // Top-rated rail, else the first content card. Never triggers the live preview/autoplay
  // side effect (that's `focusChannel`'s job on a REAL focus) — only sets the plain spot
  // record, since this runs before any user interaction and must stay silent (no video,
  // no visible hero swap — see `interacted` above, which gates whether it's ever shown).
  useEffect(() => {
    if (spot) return;
    if (cont[0]) { setSpot(titleSpot({ title: cont[0].meta.title, kind: cont[0].meta.kind, poster: cont[0].meta.poster })); return; }
    const topRail = rails.find((r) => r.key.startsWith('top_rated')) || rails[0];
    if (topRail?.items[0]) { setSpot(titleSpot(topRail.items[0])); return; }
    const c = visibleChannels[0];
    if (c) { setSpot({ kind: 'channel', name: c.name, logo: c.logo, group: c.group, tvgId: c.tvg_id }); fetchChNN(c); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cont, rails, visibleChannels]);

  // Enter on the first card (never the rail); don't steal from an open drawer. Fires
  // exactly ONCE (guarded) — so a rail that finishes loading LATER (e.g. sports/live)
  // can't change `firstKey` and yank focus + the spotlight away from a user who has
  // already started navigating (the "after sports loads, the movies change" jump).
  const didInitialFocus = useRef(false);
  useEffect(() => {
    // Wait for the movies section to settle (contentReady) so focus lands on the TOP row
    // with the sort final — then re-runs as `firstKey` resolves to the first card that
    // actually exists (live → cont → movies → channels). Only marks done on a real focus,
    // so a live-only source whose channels arrive later still gets focused once they do.
    if (didInitialFocus.current || !contentReady || !firstKey) return;
    // Back from a detail opened here → land on the exact card the user drilled
    // from (scroll follows via the card's onRowFocus → setFocusedRow). All Home
    // rails are mounted (no row-virtualization here), so the card exists as soon
    // as its rail is ready; focusWhenReady bridges Norigin's registration gap.
    // Fall back to firstKey when there's no restore target or it no longer exists.
    if (restoreFocus && !railHasFocus() && doesFocusableExist(restoreFocus)) {
      didInitialFocus.current = true;
      focusWhenReady(restoreFocus);
      setInteracted(true);
      return;
    }
    // ⚠️ `focusWhenReady`, e não um `setFocus` num requestAnimationFrame: a Norigin
    // registra `focusable` num efeito passivo, depois do paint, e um nó que acabou
    // de montar ainda não é focável. O tiro único falhava e nada mais o repetia.
    //
    // ⚠️ `didInitialFocus` e `setInteracted` SÓ podem ser marcados quando o foco
    // POUSA (`onLand`), nunca quando a tentativa começa — senão a guarda congela
    // um foco que não aconteceu, que é exatamente o estado que causou isto.
    //
    // ⚠️ E `railHasFocus()` é reconsultado a CADA frame (`canStart`): um drawer
    // pode abrir durante os 14 frames de retry, e roubar o foco dele seria pior
    // que não focar.
    focusWhenReady(
      firstKey,
      14,
      () => {
        didInitialFocus.current = true;
        // On TV/desktop-web this programmatic focus IS a real, visible focus (the card
        // already carries its ring/scale from FocusButton via Norigin's `focused` — no
        // keypress needed for that ring to show). Treating it as "not interacted" left
        // the hero blank/idle while the FIRST card visibly reads as selected — a jarring
        // mismatch. On touch (FLUID) this is a no-op: `showHero` is false there, so
        // `interacted` never paints anything. Real keydown/mousemove/pointerdown below
        // still cover the (rare) case a real focus/hover lands before this fires.
        setInteracted(true);
      },
      () => !didInitialFocus.current && !railHasFocus(),
    );
  }, [firstKey, contentReady, restoreFocus]);

  // ⚠️ A REDE DE SEGURANÇA. `focusWhenReady` desiste após 14 frames (~230 ms).
  // Se a fileira demorar mais que isso para se registrar — uma TV lenta, um
  // render pesado — voltaríamos ao estado do bug, em SILÊNCIO e para sempre,
  // porque o efeito acima não tem mais nenhuma dep que possa mudar.
  //
  // Esta rede re-tenta enquanto NINGUÉM tiver focado ainda. Ela roda quando a
  // lista de fileiras muda (`ctrlKeys` equivalente aqui: `rails`/`channels`/
  // `live`), que é justamente quando um alvo novo pode ter aparecido.
  //
  // ⚠️ NÃO é remover a guarda `didInitialFocus`: ela continua impedindo que uma
  // fileira lenta ROUBE o foco de quem já começou a navegar. Esta rede só cobre
  // o caso em que o foco nunca pousou em lugar nenhum.
  useEffect(() => {
    if (didInitialFocus.current || !contentReady || !firstKey) return;
    if (railHasFocus()) return;
    focusWhenReady(
      firstKey,
      14,
      () => { didInitialFocus.current = true; setInteracted(true); },
      () => !didInitialFocus.current && !railHasFocus(),
    );
  }, [rails, visibleChannels, firstKey, contentReady]);

  const { enr, loading: enrLoading } = useTitleEnrichment(
    spot?.kind === 'title' ? { title: spot.title, tmdbId: spot.tmdbId, kind: spot.mediaKind, playId: spot.playId, poster: spot.poster, year: spot.year } : null,
    300,
  );

  // ONE billboard for every content type — its interior (channel video / movie
  // backdrop / sports crest) cross-fades by spot kind; the frame never swaps.
  // CHANNEL kind shows the COMMITTED preview channel's name/program (previewingChannel),
  // not the raw focused `spot` — a fast sweep leaves the OLD channel playing (nothing
  // new had time to load) and the info must stay in lockstep with the video, not the
  // cursor (see the previewingChannel prop doc). Falls back to `spot` before the very
  // first preview ever commits (nothing plays yet, so showing the focus is correct).
  const chDisplayName = previewingChannel?.name ?? (spot?.kind === 'channel' ? spot.name : '');
  const chDisplayLogo = previewingChannel?.logo ?? (spot?.kind === 'channel' ? spot.logo : null) ?? null;
  const chDisplayGroup = previewingChannel?.group ?? (spot?.kind === 'channel' ? spot.group : null) ?? null;
  const chDisplayTvgId = previewingChannel?.tvg_id ?? (spot?.kind === 'channel' ? spot.tvgId : undefined);
  const billboardView: BillboardView = spot?.kind === 'channel'
    ? {
        kind: 'channel', name: chDisplayName, logo: chDisplayLogo, group: chDisplayGroup,
        now: chDisplayTvgId ? chNN[chDisplayTvgId]?.now : undefined,
        next: chDisplayTvgId ? chNN[chDisplayTvgId]?.next : undefined,
        liveLabel: t('epg.liveNow'),
        previewState: previewState ?? 'idle',
        loadingText: t('preview.loading'), watchTitle: hasTizenAvplay() ? t('preview.watch') : t('live.watch'),
        // "OK" wording only makes sense with a physical remote; this sub-line is a
        // rare failed-preview recovery hint, not worth 8-locale device-neutral
        // copy — just suppress it off-Tizen (the short title above still shows).
        watchSub: hasTizenAvplay() ? t('preview.watchSub') : undefined,
      }
    : {
          kind: 'title',
          title: spot?.kind === 'title' ? spot.title : '',
          enr: spot?.kind === 'title' ? enr : null,
          enrLoading: spot?.kind === 'title' && enrLoading,
          posterFallback: spot?.kind === 'title' ? spot.poster : null,
      };

  // ⚠️ AS FILEIRAS NÃO PODEM DEPENDER DO DESTAQUE. Cada card focado muda `spot`,
  // e depois `enr` duas vezes (carregando, pronto): três renders da Home por
  // tecla. Com `items` e `onRowFocus` recriados a cada render, as ~12 fileiras
  // (centenas de cards) re-renderizavam inteiras nas três — medido na TV Xiaomi,
  // era a maior parte do tempo de JS de cada tecla. Agora os itens só mudam
  // quando os DADOS mudam, e os handlers passam por `acoes`, então sempre chamam
  // a versão atual sem mudar de identidade. PosterRail e Rail são `memo`.
  const acoes = useRef({ onOpenOwned, onResume, onOpenMyList, onPlayChannel, leaveChannel, focusChannel });
  acoes.current = { onOpenOwned, onResume, onOpenMyList, onPlayChannel, leaveChannel, focusChannel };
  const aoFocarFileira = useMemo(() => {
    const feitos = new Map<number, () => void>();
    return (i: number) => {
      let f = feitos.get(i);
      if (!f) { f = () => setFocusedRow(i); feitos.set(i, f); }
      return f;
    };
  }, [setFocusedRow]);
  const itensCont = useMemo(() => cont.map<PosterDatum>((r, ci) => ({
    key: r.key + ci, poster: r.meta.poster ?? null,
    // Series cards read "Show · S2·E5" so two in-progress episodes don't collide.
    title: r.meta.kind === 'series' && r.meta.season != null && r.meta.episode != null
      ? `${r.meta.title} · ${t('title.sxe', { s: String(r.meta.season), e: String(r.meta.episode) })}`
      : r.meta.title,
    progress: r.dur > 0 ? r.pos / r.dur : undefined,
    onEnter: () => acoes.current.onResume(r),
    onFocus: () => { setSpot(titleSpot({ title: r.meta.title, kind: r.meta.kind, poster: r.meta.poster, play_id: r.meta.kind === 'series' ? r.meta.seriesId : r.meta.playId })); acoes.current.leaveChannel(); },
  })), [cont, t]);
  const itensRails = useMemo(() => rails.map((r) => r.items.map<PosterDatum>((o, ci) => ({
    key: `${o.play_id}-${ci}`, poster: o.poster ?? null, title: o.title,
    subtitle: o.year ?? undefined, rating: o.rating ?? null, onEnter: () => acoes.current.onOpenOwned(o),
    // Kind tag so mixed movie+series discovery rows are legible at a glance.
    badge: o.kind === 'series' ? t('discover.seriesTag') : undefined,
    onFocus: () => { setSpot(titleSpot(o)); acoes.current.leaveChannel(); },
  }))), [rails, t]);
  const itensMyList = useMemo(() => myList.map<PosterDatum>((m) => ({
    key: m.item_id, poster: m.poster ?? null, title: m.title, subtitle: m.year ?? undefined,
    onEnter: () => acoes.current.onOpenMyList(m),
    onFocus: () => { setSpot(titleSpot({ title: m.title, tmdb_id: m.tmdb_id, kind: m.kind, poster: m.poster, play_id: m.play_id, year: m.year })); acoes.current.leaveChannel(); },
  })), [myList]);
  const itensLembretes = useMemo(() => reminders.slice(0, 20).map<PosterDatum>((r) => {
    const ch = chIndex.get(r.channel_id);
    const when = horaCurta(r.start_epoch);
    return {
      key: `${r.channel_id}@${r.start_epoch}`, poster: r.logo ?? null, title: r.title,
      subtitle: `${ch?.name ?? r.channel_id} · ${when}`,
      onEnter: () => { if (ch) acoes.current.onPlayChannel(ch); },
      onFocus: () => { setSpot({ kind: 'channel', name: ch?.name ?? r.channel_id, logo: r.logo, group: ch?.group, tvgId: ch?.tvg_id }); acoes.current.leaveChannel(); },
    };
  }), [reminders, chIndex]);
  const canaisAoVivo = useMemo(() => visibleChannels.slice(0, 24), [visibleChannels]);
  const canaisFavoritos = useMemo(() => favChannels.slice(0, 24), [favChannels]);
  const canaisRecentes = useMemo(() => recentChannels.slice(0, 20), [recentChannels]);
  const ehFavorito = useCallback((c: Channel) => favIds.has(channelKeyOf(c)), [favIds]);
  const sempreFavorito = useCallback(() => true, []);
  const focarCanal = useCallback((c: Channel) => acoes.current.focusChannel(c), []);
  const tocarCanal = useCallback((c: Channel) => acoes.current.onPlayChannel(c), []);

  if (showNoIptvSetupState) {
    return (
      <div style={emptyRoot}>
        <NoIptvSourceState focusKey="discover-iptv-setup" autoFocus edge onGoToSettings={onGoToSettings} />
      </div>
    );
  }

  // rowRef indices: ver `ROW` acima.
  const showHero = !FLUID;
  const body = (
    <div style={root}>
      {/* ONE UnifiedBillboard, TV/desktop-web only. On touch there is no focus concept at
          all — a hero that only ever shows "whatever loaded first" reads as a phantom
          selection nobody made, so FLUID skips it entirely and rails start at the very
          top (see `scroll` below). On non-FLUID the internal nav cursor still rests
          somewhere from frame one (Norigin requires it to compute "move right"), but that
          silent default no longer paints into the hero — only once `interacted` flips
          true (a real keypress/mouse move, or returning from a detail page) does the
          billboard show; until then a calm idle state avoids implying a selection. */}
      {showHero && (
        <div style={{ ...heroWrap, height: spotH }}>
          {!contentReady ? <HeroSkeleton height={spotH} />
            : !interacted ? <IdleHero height={spotH} />
            : spot ? <UnifiedBillboard view={billboardView} height={spotH} fluid={FLUID} /> : <HeroSkeleton height={spotH} />}
        </div>
      )}

      <div className="hq-route-in" style={{ ...scroll, top: showHero ? spotH : 0 }}>
        <>
        {cont.length > 0 && (
          <div ref={rowRef(ROW.cont)}>
            <PosterRail
              railKey="cont"
              title={t('home.continue')}
              onRowFocus={aoFocarFileira(ROW.cont)}
              items={itensCont}
            />
          </div>
        )}

        {/* Content-led discovery FIRST (right under Continue): the AI category rails +
            Top rated + decade + genre rails. Held on a reserved skeleton until the movies
            read AND the final sort order settle (contentReady) — so they never render in
            backend order and re-sort under the user when genres land. A sparse home leads
            with this, not lonely personal rows. */}
        {/* ⚠️ `!contentReady` SOZINHO — o `&& hasVod` abria um buraco de altura
            ZERO no começo de TODA carga. `hasVod` deriva de `activeSource`, que
            vem da rede e não tem cache local: no 1º render ele é `false`, a
            condição inteira dá `false`, e o ramo cai no `.map()` de um
            `rails` ainda vazio — que renderiza NADA.
            Três saltos de altura onde devia haver um:
              0px → (hasVod chega) ~986px de esqueleto → (contentReady) 5.916px.
            Reservar enquanto AINDA NÃO SE SABE é o comportamento certo: se a
            fonte não tiver VOD, o efeito lá em cima marca `railsDone` no mesmo
            tick e este esqueleto nem chega a pintar. */}
        {!contentReady ? <HomeSkeleton /> : rails.slice(0, railsMontadas).map((r, i) => (
          <div key={r.key} ref={rowRef(ROW.movies(i))}>
            <PosterRail
              railKey={`cr${i}`}
              title={railLabel(r)}
              onRowFocus={aoFocarFileira(ROW.movies(i))}
              items={itensRails[i]}
            />
          </div>
        ))}

        {/* Channels: if the (slow) channel merge is still running when the rest has revealed,
            hold its SLOT with a shimmer skeleton and fill it IN PLACE — so it never pops in
            below the content and shifts the page. Once loaded: the real rail, or nothing. */}
        {sourceLoading
          ? <RailSkeleton title={t('home.liveNow')} cardW={CHANNEL_CARD_W} cardH={CHANNEL_CARD_H} />
          : visibleChannels.length > 0 && (
          <div ref={rowRef(ROW.channels)}>
            <Rail railIndex={0} title={t('home.liveNow')} channels={canaisAoVivo} onPlay={tocarCanal}
              onRowFocus={aoFocarFileira(ROW.channels)}
              isFavorite={ehFavorito}
              onItemFocus={focarCanal} blurAdult={!showAdult} />
          </div>
        )}

        {/* Your lists — gated to RAIL_MIN and placed BELOW the content (never lonely at
            the top; always available as FULL lists in the You page). */}
        {showMyList && (
          <div ref={rowRef(ROW.mylist)}>
            <PosterRail
              railKey="mlh"
              title={t('nav.myList')}
              onRowFocus={aoFocarFileira(ROW.mylist)}
              items={itensMyList}
            />
          </div>
        )}

        {sourceLoading && favStored >= RAIL_MIN
          ? <RailSkeleton title={t('live.favorites')} cardW={CHANNEL_CARD_W} cardH={CHANNEL_CARD_H} />
          : showFav && (
          <div ref={rowRef(ROW.fav)}>
            <Rail railIndex={1} title={t('live.favorites')} channels={canaisFavoritos} onPlay={tocarCanal}
              onRowFocus={aoFocarFileira(ROW.fav)}
              isFavorite={sempreFavorito}
              onItemFocus={focarCanal} blurAdult={!showAdult} />
          </div>
        )}

        {sourceLoading && recentStored >= RAIL_MIN
          ? <RailSkeleton title={t('live.recent')} cardW={CHANNEL_CARD_W} cardH={CHANNEL_CARD_H} />
          : showRecent && (
          <div ref={rowRef(ROW.recent)}>
            <Rail railIndex={2} title={t('live.recent')} channels={canaisRecentes} onPlay={tocarCanal}
              onRowFocus={aoFocarFileira(ROW.recent)}
              isFavorite={ehFavorito}
              onItemFocus={focarCanal} blurAdult={!showAdult} />
          </div>
        )}

        {showReminders && (
          <div ref={rowRef(ROW.reminders)}>
            <PosterRail
              railKey="prox"
              title={t('live.upcoming')}
              onRowFocus={aoFocarFileira(ROW.reminders)}
              items={itensLembretes}
            />
          </div>
        )}

        {/* Genuinely nothing to show → the empty message. Gated on ALL sections having
            settled (contentReady + channels done) so it can't flash mid-load
            while the reserved skeletons above are still filling. */}
        {contentReady && !sourceLoading
          && !cont.length && !channels.length && !rails.length && (
          <div style={{ display: 'grid', placeItems: 'center', minHeight: 320 }}>
            <EmptyChannelsState label={t('home.empty')} />
          </div>
        )}
        </>
      </div>
    </div>
  );
  // On fluid/touch devices this renders at REAL resolution (no canvas/transform) —
  // `root`/`heroWrap`/`scroll` are already expressed in real CSS units (top/left/
  // right/bottom + a fixed SPOT_H), so they reflow naturally to any width. The only
  // thing that needed the 1920-canvas crutch was the live-preview video rect (see
  // `billboardRect`/the resize effect above `focusChannel`) — now real-pixel too.
  return body;
}

/** Placeholder rails shown during the first load — modern apps show a skeleton,
 *  never an empty/error state, until data settles. */
/** One shimmering rail placeholder (title + a row of posters). `title` renders the real
 *  section label (so a mid-load section reads as "<label> — loading"); omit for a bare
 *  placeholder in the first-load skeleton. */
/**
 * ⚠️ `cardW`/`cardH` SÃO OBRIGATÓRIOS — e eram opcionais, com default
 * `POSTER_W/POSTER_H`. As três fileiras de CANAIS (Ao vivo / Favoritos /
 * Recentes) chamavam sem eles e reservavam 360px para um card de 177px. Medido
 * na Home real: 241px de erro por seção, três seções — a página encolhia ~723px
 * quando os canais chegavam. Um default silencioso é o que torna esse erro
 * invisível na chamada.
 */
function RailSkeleton({ title, cardW, cardH, n = 6 }: { title?: string; cardW: number; cardH: number; n?: number }) {
  return (
    <div className="hq-fade-in" style={{ marginBottom: space.x4 }}>
      {title
        ? <h2 style={{ fontSize: font.h3, fontWeight: font.wSemi, margin: `0 0 ${space.md}px`, color: color.text }}>{title}</h2>
        : <Skeleton width={220} height={28} style={{ marginBottom: space.lg }} />}
      <div className="hq-gx" style={{ ...gap(24), display: 'flex' }}>
        {Array.from({ length: n }).map((_, i) => <Skeleton key={i} width={cardW} height={cardH} radiusPx={radius.md} />)}
      </div>
    </div>
  );
}
/** First-load placeholder — a few rail skeletons so the Home's SHAPE is visible instantly
 *  (shimmer = clearly loading), then the assembled page replaces it in one transition. */
function HomeSkeleton() {
  // ⚠️ DUAS FILEIRAS, NÃO TRÊS — e o número vem de medição, não de gosto.
  //
  // Reservar a altura CERTA aqui é impossível: quantas fileiras de catálogo
  // chegam vem do servidor (medido na Home real: 12). Fingir 3 e entregar 12 é
  // um salto de ~4.400px inserido ACIMA de tudo que vem depois — o "fica
  // carregando aos poucos" do relato.
  //
  // A saída é reservar só o que o usuário VÊ, e deixar o resto crescer abaixo da
  // dobra, onde crescer é invisível. Medido numa TV 1080p: o hero ocupa 420px e
  // sobram 660px de janela útil; uma fileira de pôster mede 493px. Cabe UMA
  // inteira mais um terço da segunda — então duas cobrem tudo que está à vista.
  //
  // ⚠️ Isto só é seguro porque o scroll agora re-ancora no ELEMENTO focado (ver
  // `lib/useRowWindowing.ts`). Sem isso, crescer embaixo ainda desloca a
  // viewport pelo scroll-anchoring do navegador.
  return <div>{[0, 1].map((r) => <RailSkeleton key={r} cardW={POSTER_W} cardH={POSTER_H} />)}</div>;
}

/** Hero placeholder while the spotlight seed loads — a full-bleed shimmer with title/synopsis
 *  bars, so the TOP of the page also reads clearly as "loading" (not a blank billboard). */
function HeroSkeleton({ height = SPOT_H }: { height?: number }) {
  return (
    <div className="hq-fade-in" style={{ position: 'relative', height, overflow: 'hidden' }}>
      <Skeleton width="100%" height="100%" radiusPx={0}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <div style={{
        position: 'absolute', left: FLUID ? space.lg : space.x5, right: FLUID ? space.lg : undefined,
        bottom: FLUID ? space.lg : space.x4, display: 'grid', gap: space.md, zIndex: 1,
      }}>
        <Skeleton width={FLUID ? '70%' : 520} height={FLUID ? 30 : 46} />
        {!FLUID && <Skeleton width={680} height={20} />}
        <Skeleton width={FLUID ? '85%' : 560} height={20} />
      </div>
    </div>
  );
}

/** Hero's calm resting state: data is ready but the user hasn't focused/hovered anything
 *  yet — deliberately does NOT show any card's title/synopsis (that would look like a
 *  selection nobody made). Just a quiet brand wash, same frame/height as the real
 *  billboard so nothing jumps once a real focus lands. */
function IdleHero({ height = SPOT_H }: { height?: number }) {
  return (
    <div className="hq-fade-in" style={{
      position: 'relative', height, overflow: 'hidden',
      background: 'radial-gradient(1200px 700px at 50% 8%, rgba(139,92,246,0.10), #09090b 62%)',
    }} />
  );
}

const SPOT_H = 420;
// The hero/billboard media box. On Tizen/desktop this is expressed in 1920×1080
// canvas coords (the outer Stage still scales everything uniformly) and always
// SPOT_H tall. On fluid/touch devices there is no canvas — the hero height is
// derived from the REAL viewport (see `useHeroHeight` in the component) since a
// fixed 420px hero can eat almost an entire phone-LANDSCAPE viewport (~390px
// tall), leaving no room for anything below it. `billboardRect()` takes that
// live height so the windowed live-preview video box always matches `heroWrap`.
const FLUID = isTouchMobile();
const CONTENT_X = FLUID ? 0 : RAIL_W;
function billboardRect(spotH: number = SPOT_H): [number, number, number, number] {
  return FLUID ? [0, 0, window.innerWidth, spotH] : [CONTENT_X, 0, 1920 - CONTENT_X, spotH];
}
/** Fluid-only hero height: a fixed 420px (fine on TV/tablet) leaves almost
 *  nothing below it on a phone held in LANDSCAPE (~360-430px tall total). Scale
 *  with viewport height instead, with a lower ceiling in landscape than portrait
 *  (there's much less vertical room to spare) and sensible floors/caps so it
 *  never gets too small to read or too tall on a big tablet. */
function computeSpotH(fluid: boolean, vpHeight: number, isPortrait: boolean): number {
  if (!fluid) return SPOT_H;
  const ratio = isPortrait ? 0.42 : 0.58;
  const min = isPortrait ? 260 : 190;
  const max = isPortrait ? 460 : 320;
  return Math.round(Math.min(max, Math.max(min, vpHeight * ratio)));
}
const root: React.CSSProperties = {
  position: 'fixed', top: 0, right: 0, overflow: 'hidden', ...contentInset(FLUID),
};
const emptyRoot: React.CSSProperties = {
  position: 'fixed', top: 0, right: 0, overflowY: 'auto', ...contentInset(FLUID),
  padding: `${space.x5}px`, display: 'grid', placeItems: 'center', background: color.bg,
};
// ABSOLUTE, not flex: the hero occupies exactly [0, spotH] and the scroll starts at
// EXACTLY spotH — deterministic, so no Chromium-69 flex-sizing quirk can let a focused
// rail render up under the pinned billboard (the recurring "first row clipped by the top
// description" bug that flex + minHeight:0 did NOT cure).
// `overflow:hidden` CLIPS the billboard to spotH — its media/text use `hq-fade-in`
// (an opacity animation) which Blink composites into its own layer, and a composited
// layer can spill past its box on Chromium ~69; clip it here at the source.
const heroWrap: React.CSSProperties = {
  position: 'absolute', top: 0, left: 0, right: 0, height: SPOT_H, zIndex: 1, overflow: 'hidden',
};
// OPAQUE rails surface, on a HIGHER stacking level than the hero (zIndex 2 > 1) — so
// even if a composited billboard layer paints past spotH, this solid region sits
// definitively ABOVE it and the first rails are never covered. (Compositing respects
// the stacking-context hierarchy, so a lower-level sibling can't paint over this.)
// The video plane still shows only through the transparent hero hole above spotH.
const scroll: React.CSSProperties = {
  // `root` (this div's positioned ancestor) already reserves TAB_BAR_H at its own
  // bottom edge via `contentInset` — this must be 0, NOT TAB_BAR_H again. Double-
  // subtracting it here left an unpainted ~64px gap between the last rail and the
  // tab bar (root has no background, so whatever sits behind the page showed
  // through as a flat black band right above the tab bar, clipping the rails).
  position: 'absolute', top: SPOT_H, left: 0, right: 0, bottom: 0,
  overflowY: 'auto', padding: FLUID ? `${space.md}px ${space.lg}px ${space.lg}px` : `${space.x3}px ${space.x5}px ${space.x5}px`,
  // scroll-padding-top (Chromium 69+, honored by scrollIntoView block:'start'): the
  // focused rail aligns THIS far below the scroll region's top edge, so its heading sits
  // just under the billboard with a small breathing gap — never flush, never clipped.
  scrollPaddingTop: 28,
  zIndex: 2, background: color.bg,
};
