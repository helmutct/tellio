/**
 * SearchScreen — global "search my content" (Netflix-style), across the user's
 * own LIVE channels + PROGRAMMES (what's airing) + MOVIES + SERIES (everything
 * immediately playable). Search-as-you-type (debounced); recent searches show
 * before you type.
 *
 * INPUT adapts to the device instead of one fixed layout for all of them:
 *  - Remote-only TV (real Tizen, or any device with neither a mouse/trackpad
 *    NOR touch — old Tizen/Chromium-69 can't summon its native IME from a web
 *    app): an on-screen D-pad keyboard grid, the proven 10-foot pattern.
 *  - Desktop/laptop (a real mouse/trackpad — a keyboard is always attached)
 *    and phone/tablet (tapping the `<input>` summons the OS's own IME): the
 *    on-screen grid is pure friction there, so it's hidden — just a full-width
 *    search bar, typed into directly. See `hasNativeTextInput()`.
 *
 * SafeSearch: adult results are excluded UNLESS the query itself is explicitly
 * adult (e.g. "xxx", "porn") or the user opted adult in. Adult thumbnails that
 * do show are blurred until focused.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doesFocusableExist, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { fetchVodStreams } from '../lib/vod';
import { searchEpg } from '../lib/api';
import { foldText, rankTokenMatches, searchTokens } from '../lib/text';
import { isAdult } from '../lib/adult';
import { asGenre, channelIsAdult, genresMatchingQuery } from '../lib/genres';
import { useAdultSearch } from '../lib/useSettings';
import { hasNativeTextInput, isTouchMobile } from '../webShell/deviceClass';
import type { Channel, Programme, VodItem } from '../lib/types';
import { color, font, fontFluid, gap, radius, safe, space } from '../ui/tokens';
import { contentInset } from '../ui/NavRail';
import { useViewportTier } from '../webShell/useViewportTier';
import { FocusButton } from '../ui/FocusButton';
import { PosterCard, POSTER_W, POSTER_H } from '../ui/PosterCard';
import { ChannelCard } from '../ui/ChannelCard';
import { ProgramResultRow, CARD_W as PROGRAM_CARD_W, ROW_H as PROGRAM_ROW_H } from '../ui/guide/ProgramResultRow';
import { ChannelResultRow } from '../ui/guide/ChannelResultRow';
import { Icon } from '../ui/Icon';
import { NoIptvSourceState } from '../ui/NoIptvSourceState';
import { Spinner } from '../ui/Spinner';
import { Skeleton } from '../ui/Skeleton';
import { useT } from '../lib/i18n';
import { focusWhenReady } from '../lib/focus';
import { searchKey } from '../lib/focusKeys';

const KB_ROWS = ['ABCDEF', 'GHIJKL', 'MNOPQR', 'STUVWX', 'YZ0123', '456789'];
const CAP = 24; // per-group result cap (keeps the list snappy on the weak panel)
const RECENTS_KEY = 'tellio-search-recents';

type Row =
  | { kind: 'channel'; channel: Channel; adult: boolean }
  | { kind: 'movie' | 'series'; item: VodItem; adult: boolean };

export function SearchScreen({ channels, channelsPending = false, sourceId, hasVod, hasSeries, showNoIptvSetup = false, restoreFocus, onTuneChannel, onOpenTitle, initialQuery, onQueryChange, onGoToSettings }: {
  /** Depois de um Voltar: o resultado que a pessoa tinha aberto. */
  restoreFocus?: string;
  channels: Channel[];
  /** A lista ainda não está completa — ver o comentário de `searching`. */
  channelsPending?: boolean;
  sourceId?: string;
  hasVod: boolean;
  hasSeries: boolean;
  /** Same flag Discover/Tv use (`sources.length === 0 && loadStatus === 'empty'`):
   *  true only once we've CONFIRMED the account has zero sources (not just
   *  "sourceId isn't set yet" mid-load, nor a fetch error). Gates the ENTIRE
   *  screen — keyboard/input included — so a user can't type/search at all
   *  before adding a source, instead of the old per-branch `!sourceId` check
   *  that only covered the pre-typed state and let typed queries through. */
  showNoIptvSetup?: boolean;
  onTuneChannel: (c: Channel) => void;
  onOpenTitle: (item: VodItem) => void;
  /** Seeds the query on mount (web `/search?q=` deep link). Undefined on a
   *  normal in-app nav to this section (starts empty, as before). */
  initialQuery?: string;
  /** Fires whenever the committed query changes, so the parent can keep the
   *  URL's `?q=` in sync (web only; a no-op prop off-web). Not debounced here —
   *  callers use `navHistory.replace` (never a history-spamming `push`). */
  onQueryChange?: (q: string) => void;
  /** Keeps the "no source" CTA fully in-app — switches to Settings rather than
   *  leaving the app for a browser hand-off. See NoIptvSourceState's doc. */
  onGoToSettings?: () => void;
}) {
  const t = useT();
  const adultSearch = useAdultSearch();
  const [query, setQuery] = useState(initialQuery ?? '');
  const [vod, setVod] = useState<{ movies: VodItem[]; series: VodItem[] }>({ movies: [], series: [] });
  const [vodLoading, setVodLoading] = useState(false);
  const [programs, setPrograms] = useState<Programme[]>([]);
  const [programsLoading, setProgramsLoading] = useState(false);
  const [recents, setRecents] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]') as string[]; } catch { return []; }
  });
  const reqRef = useRef(0);
  const progReqRef = useRef(0);
  const nowSec = useMemo(() => Math.floor(Date.now() / 1000), []);
  const channelById = useMemo(() => {
    const m = new Map<string, Channel>();
    for (const c of channels) if (c.tvg_id) m.set(c.tvg_id, c);
    return m;
  }, [channels]);

  // O que se escreve no celular chega por aqui, com a tela já aberta.
  useEffect(() => { if (initialQuery !== undefined) setQuery(initialQuery); }, [initialQuery]);

  // Keep the caller (App's URL sync, web-only) informed of the live query so
  // `/search?q=` reflects what's actually on screen — a real shareable link.
  useEffect(() => { onQueryChange?.(query); }, [query, onQueryChange]);

  // Adult in search is its OWN opt-in (Settings → default OFF), independent of browse.
  const explicitAdult = adultSearch;

  // Live channels — instant, client-side (they're already in memory). SafeSearch
  // hides adult unless the query is explicitly adult / the user opted in.
  const channelHits = useMemo(() => {
    const q = foldText(query.trim());
    if (q.length < 1) return [];
    // A GENRE WORD IS A SEARCH TERM. This used to filter on `name + raw group`
    // only, so "esporte" found nothing — even though the backend had already
    // classified SporTV and ESPN as `sports`, cached it, and used it to build
    // the browse shelves on the very next screen. The classification existed
    // and this one surface ignored it. Measured on a real channel list:
    // "esporte", "news" and "kids" all returned zero before this.
    //
    // ADULT IS GATED BY `channelIsAdult`, NOT `isAdult(c.group)`, and matching
    // on genre is exactly why that had to change. The old gate is a KEYWORD
    // GUESS on the raw provider group string; `channelIsAdult` also honours the
    // backend's authoritative `is_adult` flag and the classified genre. A
    // channel the backend marked adult but whose group name reads innocuously
    // passed the old guess — harmless while nothing searched by genre, and a
    // leak the moment typing "adult" starts matching on it.
    // WORDS, NOT ONE CONTIGUOUS STRING. `includes()` alone failed queries that
    // are perfectly transcribed — "globo news" missed GloboNews (the space is
    // not in the name), "the soprano's" missed The Sopranos (one apostrophe),
    // and "jogo do flamengo" missed Flamengo x Palmeiras (spoken filler the
    // title lacks). A spoken request never arrives as a contiguous substring of
    // a channel name. `rankTokenMatches` scores each row by how much of the
    // query it matches, weighted by word length, and keeps the best — so filler
    // excludes itself by matching nothing, with no stopword list to maintain.
    // Still not fuzzy: "flamengu" stays a miss, because playing the wrong thing
    // unprompted is worse than a blank.
    //
    // The genre lookup gets the TOKENS, not the raw string: "the sports" must
    // find the sports shelf, and the raw query is not a prefix of "sports".
    const wantedGenres = genresMatchingQuery(searchTokens(q).join(' '));
    const byText = rankTokenMatches(channels, q, (c) => `${c.name} ${c.group ?? ''}`);
    const textHits = new Set(byText);
    return channels
      .filter((c) => textHits.has(c) || wantedGenres.has(asGenre(c.genre)))
      .filter((c) => explicitAdult || !channelIsAdult(c))
      // A NAME MATCH OUTRANKS A GENRE MATCH. Someone typing "news" who owns a
      // channel called "News 24" wants that channel, not 40 news channels with
      // it buried among them. Within each tier, name-start still leads.
      .sort((a, b) => {
        const named = (c: Channel) => (textHits.has(c) ? 0 : 1);
        return named(a) - named(b)
          || (foldText(a.name).startsWith(q) ? 0 : 1) - (foldText(b.name).startsWith(q) ? 0 : 1);
      })
      .slice(0, CAP);
  }, [channels, query, explicitAdult]);

  // Movies + series — backend search (the `q=` filter already exists); it also
  // excludes adult unless include_adult (derived from the explicit-query rule).
  // `vodLoading` covers the WHOLE round trip (set the instant a search-worthy query
  // exists, cleared only once results for THAT query land) — see the loading-UX note
  // above this file's imports: async results with no "still working" signal read as
  // broken, especially when they trickle in section-by-section like this one does.
  useEffect(() => {
    const q = query.trim();
    if (!sourceId || q.length < 2) { setVod({ movies: [], series: [] }); setVodLoading(false); return; }
    const ticket = ++reqRef.current;
    setVodLoading(true);
    const id = setTimeout(async () => {
      const [movies, series] = await Promise.all([
        hasVod ? fetchVodStreams({ sourceId, content: 'movie', q, includeAdult: explicitAdult }).catch(() => []) : Promise.resolve([]),
        hasSeries ? fetchVodStreams({ sourceId, content: 'series', q, includeAdult: explicitAdult }).catch(() => []) : Promise.resolve([]),
      ]);
      if (ticket === reqRef.current) { setVod({ movies: movies.slice(0, CAP), series: series.slice(0, CAP) }); setVodLoading(false); }
    }, 250);
    return () => clearTimeout(id);
  }, [query, sourceId, hasVod, hasSeries, explicitAdult]);

  // Programação — search programme titles across EVERY channel of this source
  // (one backend call, one S3 read — see api.ts's searchEpg), restricted to
  // "now .. +24h" so results always read as a near-term timeline. A SEPARATE
  // group from "Canais" (channel-name matches): this is "something airing
  // SOMEWHERE", found by what's ON, not by the channel's own name.
  useEffect(() => {
    const q = query.trim();
    if (!sourceId || q.length < 2) { setPrograms([]); setProgramsLoading(false); return; }
    const ticket = ++progReqRef.current;
    setProgramsLoading(true);
    const id = setTimeout(async () => {
      const hits = await searchEpg(sourceId, q, nowSec, nowSec + 24 * 3600).catch(() => []);
      if (ticket === progReqRef.current) {
        // SafeSearch applies here too: drop hits on channels that are themselves
        // adult unless the user opted in — a title match shouldn't leak past it.
        const safe = hits.filter((p) => {
          const c = channelById.get(p.channel_id);
          return explicitAdult || !c || !isAdult(c.group);
        });
        setPrograms(safe.slice(0, CAP));
        setProgramsLoading(false);
      }
    }, 250);
    return () => clearTimeout(id);
  }, [query, sourceId, nowSec, channelById, explicitAdult]);

  // BUG FIX: vodLoading/programsLoading only flip to `true` inside the effects
  // above, which run AFTER this render commits — so the very FIRST render for
  // a NEW query (before its effect has had a chance to run) still shows the
  // PREVIOUS query's settled loading flags. If channelHits (computed
  // synchronously, above) also happens to have nothing for the new query at
  // that instant, `searching` below reads false for that one paint and
  // "Nenhum resultado" flashes before the spinner/results ever show — "antes
  // do search retornar... aparece que nao retornou nada". Detect the query
  // transition DURING render (not in an effect) and flip the flags right now,
  // so THIS render already reflects "still working" instead of the next one.
  const lastLoadingQueryRef = useRef(query);
  if (lastLoadingQueryRef.current !== query) {
    lastLoadingQueryRef.current = query;
    if (sourceId && query.trim().length >= 2) {
      if (!vodLoading) setVodLoading(true);
      if (!programsLoading) setProgramsLoading(true);
    }
  }

  const rows: Row[] = useMemo(() => [
    ...channelHits.map<Row>((c) => ({ kind: 'channel', channel: c, adult: isAdult(c.group) })),
    ...vod.movies.map<Row>((it) => ({ kind: 'movie', item: it, adult: !!it.is_adult })),
    ...vod.series.map<Row>((it) => ({ kind: 'series', item: it, adult: !!it.is_adult })),
  ], [channelHits, vod]);
  const hasResults = rows.length > 0 || programs.length > 0;
  // Still waiting on ANY async section for the CURRENT query — drives both the
  // spinner in the search box and holding off "Nenhum resultado" until every
  // section has actually had its say (channels are synchronous, so they're never
  // part of this).
  // ⚠️ OS CANAIS PENDENTES CONTAM COMO BUSCANDO, e sem isto o "Nenhum
  // resultado" MENTE. O comentário abaixo em `:227` dizia *"channels are
  // synchronous, so they're never pending"* — era verdade e deixou de ser: a
  // Home passou a pintar com uma vitrine de ≤48 canais enquanto a lista inteira
  // (2207) ainda carrega. Buscar "Globo" nesse intervalo acharia nada e diria
  // isso como definitivo, sem spinner e sem se corrigir.
  //
  // É a mesma correção que VOD e programas já receberam três vezes neste
  // arquivo, pelo mesmo motivo: uma seção que ainda não teve sua vez não pode
  // ser reportada como vazia.
  const searching = vodLoading || programsLoading || channelsPending;

  const pushRecent = useCallback((q: string) => {
    const v = q.trim();
    if (v.length < 2) return;
    setRecents((prev) => {
      const next = [v, ...prev.filter((r) => r.toLowerCase() !== v.toLowerCase())].slice(0, 8);
      try { localStorage.setItem(RECENTS_KEY, JSON.stringify(next)); } catch { /* quota */ }
      return next;
    });
  }, []);

  const openRow = useCallback((r: Row) => {
    pushRecent(query);
    if (r.kind === 'channel') onTuneChannel(r.channel);
    else onOpenTitle(r.item);
  }, [query, pushRecent, onTuneChannel, onOpenTitle]);

  // A programme result isn't independently playable — confirming it tunes
  // the CHANNEL it airs on (live-now shows it playing; upcoming at least
  // lands you there already, guide/now-next takes it from there).
  const openProgram = useCallback((p: Programme) => {
    const c = channelById.get(p.channel_id);
    if (!c) return;
    pushRecent(query);
    onTuneChannel(c);
  }, [query, pushRecent, onTuneChannel, channelById]);

  const press = useCallback((ch: string) => setQuery((q) => (q + ch).slice(0, 40)), []);
  const backspace = useCallback(() => setQuery((q) => q.slice(0, -1)), []);
  const clear = useCallback(() => setQuery(''), []);
  const [focusedKey, setFocusedKey] = useState('');

  // Fluid/touch card sizing: the TV's fixed card widths (240px posters, 224px
  // channels, and a 420px-wide ProgramResultRow — WIDER than most phone
  // viewports outright) don't fit a real phone's content width at all. Derive
  // column-count-aware widths from the live viewport instead; TV/desktop keeps
  // the exact original constants (metrics below are simply unused there).
  const vp = useViewportTier();
  const gridMetrics = useMemo(() => {
    // rootPlain's FLUID horizontal padding (space.md each side) PLUS the results
    // list's own `paddingRight: space.md` (added below, to keep the scrollbar off
    // the cards) — missing that second term left `contentW` ~12px too generous,
    // so 2 cards-plus-gap (each sized off the inflated contentW) summed to a hair
    // MORE than the real available width and flex-wrap dropped every card onto
    // its own line — the "each poster takes a whole row" bug.
    const sidePad = space.md * 3;
    const contentW = Math.max(240, vp.width - sidePad);
    const gapPx = space.lg;
    // Same column breakpoints as the Movies/Series browse grid (VodScreen) so a
    // phone sees the SAME density in both places — search used to switch to 3
    // columns only past 520px content width, which never happens on a real
    // phone (a 390px-wide device leaves ~350px here), so it was stuck at 2.
    const cols = contentW < 420 ? 3 : contentW < 700 ? 4 : contentW < 1000 ? 5 : 6;
    // `cell` (below) gives EVERY card a trailing `marginRight` (flex-wrap + margins,
    // no CSS `gap` — the old Tizen Chromium can't do that), including the last one
    // in a row — so a row of `cols` cards actually consumes `cols` margins, not
    // `cols - 1`. Sizing for only `cols - 1` gaps left each row a hair WIDER than
    // the container, so flex-wrap dropped every card onto its own line instead of
    // packing `cols` per row — the actual mechanism behind the "each poster takes
    // a whole line" bug (on top of the sidePad miscalculation above).
    const posterW = Math.floor((contentW - gapPx * cols) / cols);
    return {
      posterW, posterH: Math.round(posterW * 1.5),
      // Channels used to reuse ChannelCard (a small poster-style tile — tiny
      // logo, cramped truncated all-caps name) in this same multi-column grid.
      // The column-math bug that made it wrap to one-per-row is fixed, but the
      // tile itself still read as cramped/lower-quality next to the vibrant
      // Filmes/Séries poster art, AND it looked nothing like the real Live TV
      // page (which is a full-width ROW list, not tiles) — so on FLUID, Canais
      // now renders as ChannelResultRow (full content width, one per line,
      // same visual language as ChannelList.tsx's own rows) instead of a tile
      // grid. TV/desktop is untouched (still ChannelCard, unset width below).
      channelW: contentW,
      // ProgramResultRow is a ROW, not a poster tile — full content width so it
      // stacks one-per-line and never overflows, instead of trying to also fit
      // 2-3 narrow columns of it.
      programW: contentW,
    };
  }, [vp.width]);

  // Device-capability check, not viewport size: a real mouse/trackpad (desktop)
  // or any touch device (phone/tablet — tapping the <input> summons its own OS
  // IME) already has its own way to type, so the on-screen D-pad grid below is
  // pure friction there. It only earns its place on remote-only TV input (real
  // Tizen always; see hasNativeTextInput's doc for why it's checked first).
  // Computed once — a device's input capabilities don't change mid-session.
  const showOnScreenKeyboard = useMemo(() => !hasNativeTextInput(), []);

  useEffect(() => { if (showOnScreenKeyboard) void setFocus('key-0'); }, [showOnScreenKeyboard]);
  // O resultado aberto só volta a existir quando a busca responde de novo. Se a pessoa
  // já andou nesse meio-tempo, o foco é dela.
  const aRestaurar = useRef(restoreFocus?.startsWith('res-') ? restoreFocus : null);
  useEffect(() => {
    const desistir = () => { aRestaurar.current = null; };
    window.addEventListener('keydown', desistir, true);
    return () => window.removeEventListener('keydown', desistir, true);
  }, []);
  useEffect(() => {
    const alvo = aRestaurar.current;
    if (!alvo || !showOnScreenKeyboard) return;
    const id = requestAnimationFrame(() => {
      if (aRestaurar.current && doesFocusableExist(alvo)) { aRestaurar.current = null; focusWhenReady(alvo); }
    });
    return () => cancelAnimationFrame(id);
  }, [rows, programs, showOnScreenKeyboard]);

  // Real physical-keyboard typing (desktop) — the on-screen grid below exists
  // because old Tizen/Chromium-69 can't summon its native IME from a web app, but
  // a real keyboard has none of that problem: letters/digits/space/backspace type
  // directly, no click-per-letter needed. Harmless on Tizen too (its remote never
  // sends printable keydown events for D-pad/colour keys, so this never double-fires
  // there) — purely additive, same as the queryInput below for mouse/touch.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Skip when the native <input> already has focus — its own onChange handles
      // typing there; without this guard every keystroke would double-insert.
      if (document.activeElement instanceof HTMLInputElement) return;
      if (e.key === 'Backspace') { backspace(); return; }
      if (e.key.length === 1 && /[a-zA-Z0-9 ]/.test(e.key)) press(e.key.toUpperCase());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press, backspace]);

  const typed = query.trim().length > 0;

  // A real (not just cosmetic) <input>: clicking/tapping it opens the OS virtual
  // keyboard on phones/tablets with full IME, and it's a normal tab/click target
  // for a mouse. Not part of the D-pad focus graph (no focusKey/useFocusable), so
  // Tizen navigation is unaffected — a parallel path for pointer/native-keyboard
  // input. Autofocus ONLY when there's no on-screen grid (desktop/phone) — the
  // cursor should be ready to type immediately there; on TV, autofocus would
  // fight the D-pad's own `key-0` focus and buy nothing (no cursor to show).
  //
  // The leading icon swaps to a spinner while a search is actually in flight
  // (`searching`, from the Filmes/Séries/Programação effects above — Canais is
  // synchronous so it never needs this): the single clearest "still working" signal
  // right where the user's eyes already are, the same place Google/Spotlight-style
  // search boxes put it. Fixed 26×26 box so swapping icon↔spinner never shifts the
  // input text next to it.
  const queryInputEl = (
    <div style={showOnScreenKeyboard ? queryBox : queryBoxWide}>
      <div style={{ width: 26, height: 26, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
        {searching && typed
          ? <Spinner size={20} />
          : <Icon name="search" size={26} style={{ color: color.textMuted }} />}
      </div>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value.slice(0, 40))}
        placeholder={t('search.hint')}
        maxLength={40}
        autoFocus={!showOnScreenKeyboard}
        style={queryInput}
      />
    </div>
  );

  if (showNoIptvSetup) {
    return (
      <div style={emptyRoot}>
        <NoIptvSourceState focusKey="search-iptv-setup" autoFocus edge onGoToSettings={onGoToSettings} />
      </div>
    );
  }

  return (
    <div style={showOnScreenKeyboard ? root : rootPlain} className="hq-route-in">
      {showOnScreenKeyboard ? (
        <>
          {/* Left — keyboard (remote-only TV input). */}
          <div style={kbCol}>
            {queryInputEl}
            {KB_ROWS.map((rowChars, ri) => (
              <div key={ri} style={kbRow}>
                {rowChars.split('').map((ch, ci) => {
                  const idx = ri * 6 + ci;
                  return (
                    <FocusButton key={ch} focusKey={searchKey(idx)} variant="chip" radiusPx={radius.md} edge={ci === 0} onEnter={() => press(ch)}>
                      <span style={keyCap}>{ch}</span>
                    </FocusButton>
                  );
                })}
              </div>
            ))}
            <div style={kbRow}>
              <FocusButton focusKey="key-space" variant="chip" radiusPx={radius.md} edge onEnter={() => press(' ')}>
                <span style={{ ...keyCap, width: 232 }}>{t('search.space')}</span>
              </FocusButton>
              <FocusButton focusKey="key-del" variant="chip" radiusPx={radius.md} onEnter={backspace}>
                <span style={keyCap}><Icon name="chevronLeft" size={24} /></span>
              </FocusButton>
              <FocusButton focusKey="key-clear" variant="chip" radiusPx={radius.md} onEnter={clear}>
                <span style={keyCap}><Icon name="trash" size={22} /></span>
              </FocusButton>
            </div>
          </div>
        </>
      ) : queryInputEl}

      {/* Results (or recents before typing). */}
      <div style={showOnScreenKeyboard ? resCol : resColWide}>
        {!typed ? (
          !sourceId ? (
            // No IPTV source registered yet — same onboarding card Discover/Tv
            // show, instead of the generic "type to search" hint: without a
            // source there's nothing to search at all, and this is the very
            // first screen some users land on (bottom tab bar order puts
            // Search after Discover/TV — a new user tapping it before setting
            // up anything used to hit a completely silent, unhelpful blank).
            <NoIptvSourceState focusKey="search-iptv-setup" autoFocus edge onGoToSettings={onGoToSettings} />
          ) : recents.length > 0 ? (
            <>
              <h2 style={resHead}>{t('search.recent')}</h2>
              <div className="hq-gx" style={{ ...gap(space.md), display: 'flex', flexWrap: 'wrap' }}>
                {recents.map((r, i) => (
                  <FocusButton key={r} focusKey={`recent-${i}`} variant="chip" radiusPx={radius.pill} onEnter={() => setQuery(r)}>
                    <span style={recentChip}>{r}</span>
                  </FocusButton>
                ))}
              </div>
            </>
          ) : (
            <Centered>{t('search.hint')}</Centered>
          )
        ) : !hasResults ? (
          // Don't claim "nothing found" while Filmes/Séries/Programação might still
          // be mid-flight (Canais is instant, so a bare typed query with no channel
          // match still needs to wait on the other three before this is truthful).
          searching ? <SearchingState label={t('search.searching')} /> : <Centered>{t('search.none')}</Centered>
        ) : (
          // Per-section grids that match the Movies/Series browse: 2:3 POSTER cards
          // for movies/series, LOGO tiles (ChannelCard) for live channels (no poster).
          // scrollOnFocus on every card = the single scroll authority — this is what
          // makes a long result set actually scroll (the old row list never did).
          // "Programação" sits right after Canais (both are TV-domain, easy to scan
          // together) and BEFORE Filmes/Séries. It reuses the SAME `grid`/`cell`
          // flex-wrap layout as the other three sections (not a single full-width
          // column) — each ProgramResultRow is a fixed-width card (see its own file
          // doc comment), so results wrap into 2-5 columns depending on screen width
          // instead of stacking one-per-line and wasting space on wide/desktop
          // screens. The internal ROW styling (title-led, logo+time below) is what
          // keeps it reading as "something airing on a channel" rather than a piece
          // of content of its own — only the outer sizing changed.
          //
          // A section that's STILL loading and has NOTHING yet (e.g. Canais matched
          // instantly but Programação/Filmes/Séries haven't landed) shows a shimmer
          // skeleton in its place instead of just not existing — same "reserve the
          // slot, never a silent gap" rule the Home screen already follows for its
          // rails. A section that already has results from an earlier keystroke
          // keeps showing them (stale-while-revalidating) instead of being blanked
          // by the skeleton — the spinner in the search box is what tells the user
          // a fresher answer is still coming.
          <div style={{ overflowY: 'auto', height: '100%', paddingRight: space.md }}>
            {channelHits.length > 0 && (
              <>
                <h2 style={resHead}>{t('home.title')}</h2>
                <div style={grid}>
                  {channelHits.map((c, i) => {
                    const fk = `res-c-${i}`;
                    // FLUID: full-width ROW (matches the real Live TV channel
                    // list's own visual language) instead of a poster-style
                    // tile — see gridMetrics.channelW's comment for why.
                    return FLUID ? (
                      <div key={fk} style={cell}>
                        <ChannelResultRow
                          channel={c} liveLabel={t('epg.liveNow')} focusKey={fk} scrollOnFocus
                          width={gridMetrics.channelW}
                          onFocus={() => setFocusedKey(fk)}
                          onEnter={() => openRow({ kind: 'channel', channel: c, adult: isAdult(c.group) })}
                        />
                      </div>
                    ) : (
                      <div key={fk} style={cell}>
                        <ChannelCard
                          channel={c} focusKey={fk} loadImg
                          dim={focusedKey !== fk} adult={isAdult(c.group)} scrollOnFocus
                          onFocus={() => setFocusedKey(fk)}
                          onPlay={() => openRow({ kind: 'channel', channel: c, adult: isAdult(c.group) })}
                        />
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            {programs.length > 0 ? (
              <>
                <h2 style={resHead}>{t('search.programs')}</h2>
                <div style={grid}>
                  {programs.map((p, i) => {
                    const fk = `res-p-${i}`;
                    return (
                      <div key={fk} style={cell}>
                        <ProgramResultRow
                          programme={p} channel={channelById.get(p.channel_id) ?? null} nowSec={nowSec}
                          focusKey={fk} scrollOnFocus
                          width={FLUID ? gridMetrics.programW : undefined}
                          onFocus={() => setFocusedKey(fk)}
                          onEnter={() => openProgram(p)}
                        />
                      </div>
                    );
                  })}
                </div>
              </>
            ) : programsLoading && (
              <SectionSkeleton title={t('search.programs')} cardW={FLUID ? gridMetrics.programW : PROGRAM_CARD_W} cardH={PROGRAM_ROW_H} n={3} />
            )}
            {vod.movies.length > 0 ? (
              <>
                <h2 style={resHead}>{t('vod.movies')}</h2>
                <div style={grid}>
                  {vod.movies.map((it, i) => {
                    const fk = `res-m-${i}`;
                    return (
                      <div key={fk} style={cell}>
                        <PosterCard
                          focusKey={fk} poster={it.icon} title={it.name}
                          adult={!!it.is_adult} dim={focusedKey !== fk} scrollOnFocus
                          width={FLUID ? gridMetrics.posterW : undefined} height={FLUID ? gridMetrics.posterH : undefined}
                          onFocus={() => setFocusedKey(fk)}
                          onEnter={() => openRow({ kind: 'movie', item: it, adult: !!it.is_adult })}
                        />
                      </div>
                    );
                  })}
                </div>
              </>
            ) : vodLoading && hasVod && (
              <SectionSkeleton title={t('vod.movies')} cardW={FLUID ? gridMetrics.posterW : POSTER_W} cardH={FLUID ? gridMetrics.posterH : POSTER_H} n={4} />
            )}
            {vod.series.length > 0 ? (
              <>
                <h2 style={resHead}>{t('vod.series')}</h2>
                <div style={grid}>
                  {vod.series.map((it, i) => {
                    const fk = `res-s-${i}`;
                    return (
                      <div key={fk} style={cell}>
                        <PosterCard
                          focusKey={fk} poster={it.icon} title={it.name}
                          adult={!!it.is_adult} dim={focusedKey !== fk} scrollOnFocus
                          width={FLUID ? gridMetrics.posterW : undefined} height={FLUID ? gridMetrics.posterH : undefined}
                          onFocus={() => setFocusedKey(fk)}
                          onEnter={() => openRow({ kind: 'series', item: it, adult: !!it.is_adult })}
                        />
                      </div>
                    );
                  })}
                </div>
              </>
            ) : vodLoading && hasSeries && (
              <SectionSkeleton title={t('vod.series')} cardW={FLUID ? gridMetrics.posterW : POSTER_W} cardH={FLUID ? gridMetrics.posterH : POSTER_H} n={4} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** A section that's still loading and has no results YET (of this render's set) —
 *  reserves its place with shimmering placeholders sized like the real cards, so
 *  the section's slot never just silently doesn't exist while its request is still
 *  in flight (see the "no demonstrative that results are still processing" note
 *  at the top of this file). Vanishes in place once real results replace it (or
 *  the whole heading disappears if the search settles with zero matches). */
function SectionSkeleton({ title, cardW, cardH, n }: { title: string; cardW: number; cardH: number; n: number }) {
  return (
    <div className="hq-fade-in">
      <h2 style={resHead}>{title}</h2>
      <div style={grid}>
        {Array.from({ length: n }).map((_, i) => (
          <div key={i} style={cell}><Skeleton width={cardW} height={cardH} radiusPx={radius.md} /></div>
        ))}
      </div>
    </div>
  );
}

/** Nothing has landed at all yet for a brand-new query (not even Canais, which is
 *  instant) — a centered spinner + label reads more honestly than a blank screen
 *  while the async sections below are still working. */
function SearchingState({ label }: { label: string }) {
  return (
    <div style={{ display: 'grid', placeItems: 'center', height: '100%', gap: space.lg, color: color.textSec, fontSize: font.h3 }}>
      <Spinner size={44} />
      {label}
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div style={{ display: 'grid', placeItems: 'center', height: '100%', color: color.textSec, fontSize: font.h3, textAlign: 'center', padding: space.x5 }}>{children}</div>;
}

const FLUID = isTouchMobile();
const emptyRoot: React.CSSProperties = {
  position: 'fixed', top: 0, right: 0, overflowY: 'auto', ...contentInset(FLUID),
  display: 'grid', placeItems: 'center', padding: `${space.x5}px`, background: color.bg,
};
const root: React.CSSProperties = {
  position: 'fixed', top: 0, right: 0, display: 'flex', ...contentInset(FLUID),
  padding: `${safe.y}px ${space.x5}px ${space.x5}px`,
};
// Desktop/phone (no on-screen keyboard): a top-to-bottom layout instead of the
// TV's left-keyboard/right-results split — a full-width search bar up top,
// results filling the rest, the conventional shape of a search page anywhere
// that isn't a 10-foot remote-driven screen.
const rootPlain: React.CSSProperties = {
  position: 'fixed', top: 0, right: 0, display: 'flex', flexDirection: 'column', ...contentInset(FLUID),
  padding: FLUID ? `${space.lg}px ${space.md}px ${space.md}px` : `${safe.y}px ${space.x5}px ${space.x5}px`,
};
const kbCol: React.CSSProperties = { width: 560, flexShrink: 0, paddingRight: space.x5 };
const resCol: React.CSSProperties = { flex: 1, minWidth: 0, height: '100%' };
const resColWide: React.CSSProperties = { flex: 1, minWidth: 0, minHeight: 0 };
const queryBox: React.CSSProperties = {
  display: 'flex', alignItems: 'center', height: 64, padding: `0 ${space.lg}px`, marginBottom: space.xl,
  background: color.surface, border: `1px solid ${color.border}`, borderRadius: radius.lg,
};
const queryBoxWide: React.CSSProperties = {
  ...queryBox, maxWidth: 720, flexShrink: 0,
};
const queryInput: React.CSSProperties = {
  flex: 1, minWidth: 0, marginLeft: space.md, fontSize: FLUID ? fontFluid.title : 28, fontFamily: 'inherit',
  color: color.text, background: 'transparent', border: 'none', outline: 'none',
};
const kbRow: React.CSSProperties = { display: 'flex', gap: space.sm, marginBottom: space.sm };
const keyCap: React.CSSProperties = {
  display: 'grid', placeItems: 'center', width: 72, height: 64, fontSize: 26, fontWeight: 600, color: color.text,
  background: color.surface, border: `1px solid ${color.border}`, borderRadius: radius.md,
};
const resHead: React.CSSProperties = { fontSize: 17, fontWeight: 700, letterSpacing: 1.4, textTransform: 'uppercase', color: color.textMuted, margin: `${space.lg}px 0 ${space.md}px` };
const recentChip: React.CSSProperties = { display: 'inline-block', padding: '10px 22px', fontSize: 22, color: color.text, background: color.surface, border: `1px solid ${color.border}`, borderRadius: radius.pill };
// Wrapping grid without CSS flex `gap` (absent on the TV's Chromium ~69): each card
// sits in a `cell` carrying its own right+bottom margin. flex-wrap + margins are
// both ancient, so this lays out reliably on the panel.
const grid: React.CSSProperties = { display: 'flex', flexWrap: 'wrap' };
const cell: React.CSSProperties = { marginRight: space.lg, marginBottom: space.lg };
