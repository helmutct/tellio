/**
 * VodScreen — the COMPLETE, findable Movies / Series browse (the "find anything" surface,
 * distinct from the Home which is curated discovery).
 *
 * Modern grid-browse model (Disney+/Max/Netflix-genre): a CATEGORY FILTER bar + a SORT
 * toggle over one windowed vertical GRID. Category navigation is a filter, not fixed rows —
 * pick a category → the grid shows that WHOLE category (fetched server-side per category, so
 * a huge source's tail is never capped away like the old flat 300-item rails did). Sort A-Z
 * (find a known title) or Recently added (discover). Every title is reachable by browsing its
 * category; SafeSearch (browse setting) hides provider-adult unless opted in.
 *
 * No big hero here — this page is for scanning many titles; full details live on the
 * TitleScreen you open with OK. The Home keeps the cinematic spotlight + curated rails.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { doesFocusableExist, getCurrentFocusKey, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { focusWhenReady } from '../lib/focus';
import { fetchVodCategories, fetchVodStreams } from '../lib/vod';
import { enrichTitle } from '../lib/enrich';
import { fichaPeloProvedor } from '../lib/fichaDoProvedor';
import type { TitleEnrichment, VodCategory, VodContent, VodItem } from '../lib/types';
import { color, font, fontFluid, gap, radius, space } from '../ui/tokens';
import { FatosDoTitulo } from '../ui/FatosDoTitulo';
import { duracaoCurta } from '../lib/duracao';
import { seriesSizeLabel } from '../lib/seriesLabel';
import { contentInset } from '../ui/NavRail';
import { isTouchMobile } from '../webShell/deviceClass';
import { useViewportTier } from '../webShell/useViewportTier';
import { Faixa } from '../ui/Faixa';
import { FocusButton } from '../ui/FocusButton';
import { PosterCard, POSTER_H, POSTER_W } from '../ui/PosterCard';
import { Skeleton } from '../ui/Skeleton';
import { Mark } from '../ui/Mark';
import { KEY, railHasFocus } from '../lib/remote';
import { useShowAdult } from '../lib/useSettings';
import { isPointerDriven } from '../lib/inputMode';
import { useT } from '../lib/i18n';
import { naPrimeiraFileira, vodItem } from '../lib/focusKeys';

const COLS = 6;                       // TV/desktop posters per grid row (10-foot density)
const GRID_GAP = 24;
const FOLGA_DO_FOCO = 28;             // o cartaz focado cresce 9%: sem folga, a borda some sob o topo e o rodapé
const CELL_H = POSTER_H + 70;         // poster + label
const ROW_H = CELL_H + GRID_GAP;      // fixed row pitch → constant scroll height for virtualizing
const WINDOW = 4;                     // mount grid rows within ±this of the focused row
const GRID_SIDE_PAD_TV = space.x5;    // matches `grid` style below
const GRID_SIDE_PAD_FLUID = space.lg;
type Sort = 'az' | 'recent';

/** Real responsive grid metrics — replaces the old fixed COLS=6/240px posters,
 *  which overflowed a phone viewport outright (6×240px + gaps ≈ 1560px on a
 *  ~390px-wide screen). Column count + poster size are derived from the ACTUAL
 *  viewport width so the grid always fits, at any phone/tablet size/orientation,
 *  while TV/desktop keeps the exact tuned 240×360/6-across density unchanged.
 *  `reserveAzBar` shrinks the available width by the floating A-Z jump-bar's
 *  footprint on FLUID (see azBar below) — otherwise it floats OVER the
 *  rightmost card column on a long alphabetical list instead of beside it. */
function useGridMetrics(fluid: boolean, reserveAzBar: boolean) {
  const { width } = useViewportTier();
  return useMemo(() => {
    if (!fluid) {
      return { cols: COLS, gap: GRID_GAP, posterW: POSTER_W, posterH: POSTER_H, cellH: CELL_H, rowH: ROW_H, sidePad: GRID_SIDE_PAD_TV };
    }
    const gridGap = 12;
    const sidePad = GRID_SIDE_PAD_FLUID;
    const azReserve = reserveAzBar ? 44 : 0;
    const cols = width < 420 ? 3 : width < 700 ? 4 : width < 1000 ? 5 : 6;
    const avail = width - sidePad * 2 - azReserve - gridGap * (cols - 1);
    const posterW = Math.max(90, Math.floor(avail / cols));
    const posterH = Math.round(posterW * 1.5);
    const cellH = posterH + 44; // tighter label area on a phone grid
    const rowH = cellH + gridGap;
    return { cols, gap: gridGap, posterW, posterH, cellH, rowH, sidePad };
  }, [fluid, width, reserveAzBar]);
}


/** A categoria e a ordem em que cada catálogo ficou, para o Voltar de uma ficha. */
const ondeEstava = new Map<string, { cat: string; sort: Sort }>();

/** A-Z sem diferenciar acento nem caixa — o mesmo que `localeCompare(b, undefined,
 *  { sensitivity: 'base' })`, mas com UM comparador. Com as opções na chamada, o
 *  `localeCompare` monta um `Intl.Collator` novo a CADA comparação: numa categoria
 *  grande são dezenas de milhares, e abrir Séries na TV Xiaomi travava ~750 ms só
 *  nisso (medido em 2026-12-21). */
const ORDEM_AZ = new Intl.Collator(undefined, { sensitivity: 'base' });

export function VodScreen({ sourceId, content, restoreFocus, onOpen, onSwitchContent }: {
  sourceId: string;
  content: VodContent;
  /** On Back from a detail opened here, the grid card focus key to restore. */
  restoreFocus?: string;
  onOpen: (item: VodItem) => void;
  onOpenOwned?: unknown;  // (kept for call-site compatibility; unused in the grid browse)
  /** FLUID-only: lets the mobile "Movies & Series" merged tab swap content
   *  type in place via a small segmented toggle, instead of needing two
   *  separate top-level tabs (no major streaming app splits catalog-browse
   *  that way). Omitted entirely on TV — separate NavRail items already
   *  cover this there. */
  onSwitchContent?: (c: VodContent) => void;
}) {
  const t = useT();
  const showAdult = useShowAdult();
  const [cats, setCats] = useState<VodCategory[]>([]);
  const [activeCat, setActiveCat] = useState<string | null>(null);
  const [items, setItems] = useState<VodItem[] | null>(null);
  const [voltando] = useState(() => (restoreFocus ? ondeEstava.get(`${sourceId}:${content}`) : undefined));
  const [sort, setSort] = useState<Sort>(voltando?.sort ?? 'az');
  const [focusedRow, setFocusedRow] = useState(0);
  const [focused, setFocused] = useState<VodItem | null>(null);
  // Enriched details for the preview band, tagged by the item id they belong to so a
  // late-arriving fetch never paints over a title the user already scrolled past.
  const [pv, setPv] = useState<{ id: string; data: TitleEnrichment | null } | null>(null);
  const rowRefs = useRef<Map<number, HTMLElement>>(new Map());
  // FLUID-only: the AZ jump-bar (below) is `position:absolute`, so its `top`
  // must clear however tall the header (filter bar + preview band) actually
  // renders — no longer a fixed number now that the header can be ONE row or
  // TWO (see the mobile category-row split below: `cats.length` varying, or
  // locale text wrapping, changes the header's real height). Desktop/TV keeps
  // its own hardcoded `110` (unaffected — that layout never changed shape).
  const headerRef = useRef<HTMLDivElement>(null);
  const [azTop, setAzTop] = useState(110);
  useEffect(() => {
    if (!FLUID) return;
    const el = headerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAzTop(el.offsetHeight));
    ro.observe(el);
    setAzTop(el.offsetHeight);
    return () => ro.disconnect();
  }, []);

  // Categories → the filter chips. Default to the first (every item lives in a category,
  // so browsing categories reaches everything). A source with no categories falls back to
  // the flat list (a bounded preview).
  useEffect(() => {
    let alive = true;
    setCats([]); setActiveCat(null); setItems(null); setFocused(null); setPv(null);
    fetchVodCategories(sourceId, content, showAdult)
      .then((c) => { if (alive) { setCats(c); setActiveCat((c.find((x) => x.category_id === voltando?.cat) ?? c[0])?.category_id ?? '__all__'); } })
      .catch(() => { if (alive) setActiveCat('__all__'); });
    return () => { alive = false; };
  }, [sourceId, content, showAdult, voltando]);
  useEffect(() => { if (activeCat) ondeEstava.set(`${sourceId}:${content}`, { cat: activeCat, sort }); }, [sourceId, content, activeCat, sort]);

  // Ao voltar de uma ficha, a categoria pode estar fora da faixa visível.
  const iCat = cats.findIndex((c) => c.category_id === activeCat);
  useEffect(() => {
    if (iCat > 0) document.getElementById(`cat-${iCat}`)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [iCat]);

  // ⚠️ ▲ da 1ª fileira do grid volta à categoria ESCOLHIDA. Pela geometria, ia ao
  // botão mais próximo em cima da coluna — quase sempre o "A-Z", que fica na borda
  // esquerda: numa categoria lá da direita, o ◀ seguinte abria o menu lateral em vez
  // de andar para a categoria anterior (relatado em 2026-12-22, na TV ao vivo; aqui
  // era o mesmo caminho). Mesma regra de screens/Tv.tsx.
  const iCatRef = useRef(iCat); iCatRef.current = iCat;
  useEffect(() => {
    if (FLUID) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.keyCode !== KEY.UP || !naPrimeiraFileira(getCurrentFocusKey() || '')) return;
      const alvo = `cat-${Math.max(0, iCatRef.current)}`;
      if (!doesFocusableExist(alvo)) return;
      void setFocus(alvo);
      e.preventDefault(); e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // Items for the active category (fetched WHOLE, server-side). '__all__' = the flat preview.
  useEffect(() => {
    if (activeCat == null) return;
    let alive = true;
    setItems(null); setFocusedRow(0); setFocused(null);
    fetchVodStreams({ sourceId, content, categoryId: activeCat === '__all__' ? null : activeCat })
      .then((s) => { if (alive) setItems(s); })
      .catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, [activeCat, sourceId, content]);

  // SafeSearch (browse) + sort. A-Z uses locale-aware compare (accents); Recent uses the
  // provider `added` epoch (missing → sinks to the end).
  const shown = useMemo(() => {
    let list = (items ?? []).filter((it) => showAdult || !it.is_adult);
    list = [...list];
    if (sort === 'az') list.sort((a, b) => ORDEM_AZ.compare(a.name, b.name));
    else list.sort((a, b) => (b.added ?? 0) - (a.added ?? 0));
    return list;
  }, [items, showAdult, sort]);

  // Approximates `showAz` below (which needs `rows`, computed from `metrics.cols`
  // — a circular dependency) using just the item count, so the grid can reserve
  // the jump-bar's width on FLUID from the START, before rows/cols exist. Same
  // >40 threshold; the only edge case this can miss is >40 titles that ALL start
  // with the same letter (azIndex.length would stay 1) — reserving unused space
  // then, never an overlap.
  const azCandidate = FLUID && sort === 'az' && shown.length > 40;
  const metrics = useGridMetrics(FLUID, azCandidate);

  const rows = useMemo(() => {
    const out: VodItem[][] = [];
    for (let i = 0; i < shown.length; i += metrics.cols) out.push(shown.slice(i, i + metrics.cols));
    return out;
  }, [shown, metrics.cols]);

  // First-letter jump index (only when sorted alphabetically): first row for each distinct
  // starting character — so the jump-bar leaps across thousands of titles. LANGUAGE-AGNOSTIC
  // and REGEX-FREE: it just takes the first character of each title (uppercased), so any
  // script (Latin, Cyrillic, kana, hangul, Devanagari, …) gets its own entries; Latin digits
  // collapse to "#". No alphabet assumption, no Unicode-regex dependency on the old panel.
  const azIndex = useMemo(() => {
    if (sort !== 'az') return [] as { letter: string; row: number }[];
    const seen = new Map<string, number>();
    rows.forEach((r, ri) => {
      const c = (r[0]?.name || '').trim().charAt(0).toUpperCase();
      const letter = !c ? '#' : (c >= '0' && c <= '9') ? '#' : c;
      if (!seen.has(letter)) seen.set(letter, ri);  // rows are already locale-sorted → in order
    });
    return [...seen.entries()].map(([letter, row]) => ({ letter, row }));
  }, [rows, sort]);
  const showAz = azIndex.length > 1 && shown.length > 40;

  // VIRTUALIZE: mount only the rows near focus + a top/bottom SPACER sized to the rest — so a
  // 3000-title (500-row) category renders ~9 DOM rows, not 500. Row height is fixed so the
  // scroll height is constant (no jump as the window slides). This is the key perf lever on
  // the weak Chromium-69 panel.
  const start = Math.max(0, focusedRow - WINDOW);
  const end = Math.min(rows.length, focusedRow + WINDOW + 1);
  const topPad = start * metrics.rowH;
  const botPad = Math.max(0, (rows.length - end) * metrics.rowH);

  const jumpTo = (row: number) => { setFocusedRow(row); requestAnimationFrame(() => setFocus(`gc-${row}-0`)); };

  // Scroll the focused grid row into view (once per row change, not per card).
  // Skipped for mouse-hover-driven changes (see lib/inputMode.ts) — hovering a
  // row already on screen must not yank the page to reposition it.
  useEffect(() => {
    if (isPointerDriven()) return;
    rowRefs.current.get(focusedRow)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [focusedRow]);

  // Entry focus: land on the first card once items are in (never steal from an open drawer).
  // On the FIRST mount, if we arrived via Back from a detail opened here, restore the grid
  // position instead of the top. The grid is row-virtualized, so seed focusedRow first (that
  // mounts the row's window), then focusWhenReady + the row-scroll effect bring it into view.
  // (Category/sort reset on remount, so this restores the same grid COORDINATE — exact only
  // when the default category matches, but still far better than jumping to the top.)
  const didInit = useRef(false);
  useEffect(() => {
    if (items === null || !shown.length) return;
    if (!didInit.current) {
      didInit.current = true;
      const m = /^gc-(\d+)-\d+$/.exec(restoreFocus ?? '');
      if (m) {
        const row = Math.min(Number(m[1]), Math.max(0, rows.length - 1));
        setFocusedRow(row);
        if (!railHasFocus()) focusWhenReady(restoreFocus!);
        return;
      }
    }
    requestAnimationFrame(() => { if (!railHasFocus()) void setFocus('gc-0-0'); });
  }, [items, shown.length, activeCat, restoreFocus, rows.length]);

  // Preview enrichment: after the focus RESTS on a card (380ms), resolve its rich
  // details for the top preview band. Debounced so fast scrolling never fires a
  // burst; cached in enrich.ts so revisits are free AND it warms the TitleScreen
  // (opening the title is then instant). Provider items often lack a tmdb_id, so
  // this falls back to a name match — the same resolution the detail page uses.
  const head = focused ?? shown[0] ?? null;
  useEffect(() => {
    if (!head) return;
    const it = head;
    const timer = window.setTimeout(() => {
      void enrichTitle(it.name, { kind: content === 'series' ? 'tv' : 'movie', tmdbId: it.tmdb_id, year: it.year, capa: it.icon })
        .then((e) => e ?? fichaPeloProvedor(content === 'series' ? 'tv' : 'movie', it.id, it.name, it.icon))
        .then((data) => setPv({ id: it.id, data }));
    }, 380);
    return () => window.clearTimeout(timer);
  }, [head, content]);
  const pd = pv && head && pv.id === head.id ? pv.data : null;

  const catLabel = (c: VodCategory | null): string => c?.name ?? t('vod.all');

  // Shared between the desktop single-row layout and the FLUID two-row layout
  // below — same chips, same behavior, just arranged differently by screen size.
  const categoryChips = cats.map((c, i) => {
    const on = c.category_id === activeCat;
    return (
      <FocusButton key={c.category_id} focusKey={`cat-${i}`} variant="chip" radiusPx={radius.lg}
        edge={FLUID && i === 0} scrollOnFocus onEnter={() => setActiveCat(c.category_id)}>
        <span id={`cat-${i}`} style={{
          display: 'inline-block', whiteSpace: 'nowrap', padding: `${space.sm}px ${space.lg}px`,
          borderRadius: radius.lg, fontSize: FLUID ? fontFluid.label : 20, color: on ? color.bg : color.text,
          background: on ? color.accent : color.surface, border: `1px solid ${on ? color.accent : color.border}`,
        }}>{catLabel(c)}</span>
      </FocusButton>
    );
  });
  const sortChip = (
    <FocusButton focusKey="vod-sort" variant="chip" radiusPx={radius.lg} edge={!FLUID} onEnter={() => setSort((s) => (s === 'az' ? 'recent' : 'az'))}>
      <span style={{
        display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', flexShrink: 0,
        padding: `${space.sm}px ${space.lg}px`, borderRadius: radius.lg, fontSize: FLUID ? fontFluid.label : 20, color: color.text,
        background: color.surface, border: `1px solid ${color.border}`,
      }}>↕ {sort === 'az' ? t('vod.sortAz') : t('vod.sortRecent')}</span>
    </FocusButton>
  );
  const contentToggleOrLabel = FLUID && onSwitchContent ? (
    <div style={contentToggleWrap}>
      {(['movie', 'series'] as VodContent[]).map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onSwitchContent(c)}
          style={{
            ...contentToggleBtn,
            color: c === content ? color.bg : color.text,
            background: c === content ? color.accent : 'transparent',
          }}
        >
          {c === 'movie' ? t('vod.movies') : t('vod.series')}
        </button>
      ))}
    </div>
  ) : (
    <span style={{ fontSize: FLUID ? fontFluid.h3 : font.h3, fontWeight: font.wSemi, color: color.text, marginRight: space.md, flexShrink: 0 }}>
      {content === 'movie' ? t('vod.movies') : t('vod.series')}
    </span>
  );

  return (
    <div style={root}>
      {/* Header — filter/sort bar + focus-preview strip, measured as one block
          (headerRef) so the AZ jump-bar below knows exactly where to start.
          FLUID/desktop render genuinely different shapes here (see below), so
          "one block" is the only thing they share. */}
      <div ref={headerRef} style={{ flexShrink: 0 }}>
        {/* Filter/sort bar. Pinned; the grid scrolls under. */}
        <div style={bar}>
          {FLUID ? (
            // Mobile: split into two rows. A single row cramming the Movies/
            // Series toggle + every category chip + the A-Z/Recent sort chip
            // never fit a phone width — categories got clipped with no way to
            // reach the rest (the row used `overflow:hidden`, not `auto`, so
            // touch-scrolling through them didn't even work). Row 1 keeps the
            // two controls that only ever have ONE state each (content type,
            // sort order) side by side; row 2 gives categories — the thing
            // that can be arbitrarily long and genuinely needs to scroll — a
            // full-width lane of their own, with real touch-scroll enabled.
            <div style={{ display: 'flex', flexDirection: 'column', gap: space.sm }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
                {contentToggleOrLabel}
                {sortChip}
              </div>
              <div className="hq-gx" style={{ ...gap(space.sm), display: 'flex', overflowX: 'auto', overflowY: 'hidden', overscrollBehaviorX: 'contain' }}>
                {categoryChips}
              </div>
            </div>
          ) : (
            <div className="hq-gx" style={{ ...gap(space.md), display: 'flex', alignItems: 'center', overflow: 'hidden' }}>
              {contentToggleOrLabel}
              {/* A ordenação vem antes: depois das categorias, seriam 50 toques até ela. */}
              {sortChip}
              <Faixa k="vod-cats" entrada={`cat-${Math.max(0, cats.findIndex((c) => c.category_id === activeCat))}`}
                className="hq-gx" style={{ ...gap(space.sm), display: 'flex', overflow: 'hidden', flex: 1, padding: 8, margin: '-8px 0' }}>
                {categoryChips}
              </Faixa>
            </div>
          )}
        </div>

        {/* Focus PREVIEW — the focused card already shows the poster; this slim strip
          adds the DETAILS it can't (★ · age · year · genres · a one-line synopsis),
          filled from the debounced, cached enrichment. Space-frugal so the grid keeps
          its rows on a 720p panel. Title shows instantly; the rest fills in. */}
        <PreviewBand item={head} pd={pd} blurAdult={!showAdult} fluid={FLUID} />
      </div>

      <div className="hq-route-in" style={{ ...grid, padding: `${FLUID ? space.lg : FOLGA_DO_FOCO}px ${metrics.sidePad}px ${metrics.sidePad}px` }}>
        {items === null && <GridSkeleton metrics={metrics} />}
        {items !== null && shown.length === 0 && (
          <div style={{ display: 'grid', placeItems: 'center', minHeight: 320, gap: space.lg, color: color.textSec }}>
            <Mark size={64} /><div style={{ fontSize: FLUID ? fontFluid.h3 : font.h3 }}>{t('vod.empty')}</div>
          </div>
        )}
        {items !== null && rows.length > 0 && (
          <>
            {topPad > 0 && <div style={{ height: topPad }} />}
            {rows.slice(start, end).map((row, idx) => {
              const ri = start + idx;
              return (
                <div key={ri} ref={(el) => { if (el) rowRefs.current.set(ri, el); else rowRefs.current.delete(ri); }}
                  className="hq-gx" style={{ ...gap(metrics.gap), display: 'flex', height: metrics.cellH, marginBottom: metrics.gap, scrollMargin: FLUID ? 0 : `${FOLGA_DO_FOCO}px 0 ${FOLGA_DO_FOCO * 2}px` }}>
                  {row.map((it, ci) => (
                    <PosterCard key={it.id} focusKey={vodItem(ri, ci)}
                      poster={it.icon} title={it.name} adult={it.is_adult}
                      width={metrics.posterW} height={metrics.posterH}
                      failSourceId={it.source_id ?? sourceId} failItemId={it.id}
                      edge={ci === 0} onFocus={() => { setFocusedRow(ri); setFocused(it); }} onEnter={() => onOpen(it)} />
                  ))}
                </div>
              );
            })}
            {botPad > 0 && <div style={{ height: botPad }} />}
          </>
        )}
      </div>

      {/* A-Z jump-bar (alphabetical sort only) — leap across thousands of titles by letter.
          Reachable with Right from the grid; OK on a letter jumps + returns focus to the grid. */}
      {showAz && (
        <div style={azBar(FLUID ? azTop : 110)}>
          {azIndex.map(({ letter, row }) => (
            <FocusButton key={letter} focusKey={`az-${letter}`} variant="chip" radiusPx={radius.sm} scrollOnFocus onEnter={() => jumpTo(row)}>
              <span style={{
                display: 'block', width: FLUID ? 30 : 34, textAlign: 'center', padding: FLUID ? '6px 0' : '3px 0', borderRadius: radius.sm,
                fontSize: FLUID ? fontFluid.caption : 18, fontWeight: 700, color: color.textSec,
              }}>{letter}</span>
            </FocusButton>
          ))}
        </div>
      )}
    </div>
  );
}

/** Slim focus-preview strip: title (instant) + a details line (age · year ·
 *  runtime · ★ · genres) and a one-line synopsis once enrichment resolves. No poster —
 *  the focused grid card already carries it — so it costs minimal vertical space. */
function PreviewBand({ item, pd, blurAdult, fluid }: {
  item: VodItem | null;
  pd: TitleEnrichment | null;
  blurAdult: boolean;
  fluid: boolean;
}) {
  const veil = blurAdult && !!item?.is_adult;   // SafeSearch: don't spell out adult plots
  const title = pd?.title || item?.name || '';
  return (
    <div style={bandWrap}>
      <div style={{ ...bandTitle, fontSize: fluid ? fontFluid.h3 : 26 }}>{title || ' '}</div>
      <div style={bandMeta}>
        <FatosDoTitulo
          classificacao={pd?.age_rating} paisDaClassificacao={pd?.age_rating_country} ano={pd?.year}
          duracao={pd?.media_type === 'tv' ? seriesSizeLabel(pd.number_of_seasons, pd.number_of_episodes) : duracaoCurta(pd?.runtime)}
          nota={pd?.rating} generos={pd?.genres} fonte={fluid ? fontFluid.label : 20}
        />
      </div>
      {!fluid && <div style={bandSyn}>{!veil && pd?.overview ? pd.overview : ' '}</div>}
    </div>
  );
}

function GridSkeleton({ metrics }: { metrics: { cols: number; gap: number; posterW: number; posterH: number } }) {
  return (
    <div className="hq-fade-in">
      {[0, 1, 2].map((r) => (
        <div key={r} className="hq-gx" style={{ ...gap(metrics.gap), display: 'flex', marginBottom: metrics.gap }}>
          {Array.from({ length: metrics.cols }).map((_, i) => <Skeleton key={i} width={metrics.posterW} height={metrics.posterH} radiusPx={radius.md} />)}
        </div>
      ))}
    </div>
  );
}

const FLUID = isTouchMobile();
const root: React.CSSProperties = {
  position: 'fixed', top: 0, right: 0, overflow: 'hidden', ...contentInset(FLUID),
  display: 'flex', flexDirection: 'column',
};
const bar: React.CSSProperties = {
  flexShrink: 0, padding: FLUID ? `${space.md}px ${space.lg}px ${space.sm}px` : `${space.x3}px ${space.x5}px ${space.md}px`,
  background: color.bg, borderBottom: `1px solid ${color.border}`, zIndex: 1,
};
// FLUID-only segmented toggle standing in for the TV's separate Movies/Series
// rail items — one tap switches content type in place, no extra tab needed.
const contentToggleWrap: React.CSSProperties = {
  display: 'flex', flexShrink: 0, marginRight: space.md, borderRadius: radius.lg,
  border: `1px solid ${color.border}`, overflow: 'hidden',
};
const contentToggleBtn: React.CSSProperties = {
  border: 'none', font: 'inherit', fontSize: 15, fontWeight: font.wSemi, cursor: 'pointer',
  padding: `${space.sm}px ${space.lg}px`, WebkitTapHighlightColor: 'transparent',
};
// Slim focus-preview strip (details the poster card can't show). Fixed-ish height via
// the always-present title/meta/synopsis rows so it never jumps as enrichment lands.
const bandWrap: React.CSSProperties = {
  flexShrink: 0, padding: FLUID ? `${space.xs}px ${space.lg}px ${space.sm}px` : `${space.sm}px ${space.x5}px ${space.md}px`,
  background: color.bg, borderBottom: `1px solid ${color.border}`,
};
const bandTitle: React.CSSProperties = {
  fontSize: 26, fontWeight: font.wBold, color: color.text,
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};
// Altura fixa: a linha aparece quando o TMDB responde, e não pode empurrar a grade.
const bandMeta: React.CSSProperties = { marginTop: 4, minHeight: 32, display: 'flex', alignItems: 'center' };
const bandSyn: React.CSSProperties = {
  fontSize: 18, color: color.textSec, marginTop: 4, maxWidth: 1300,
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};
const grid: React.CSSProperties = {
  flex: 1, minHeight: 0, overflowY: 'auto', padding: `${space.lg}px ${space.x5}px ${space.x5}px`,
  background: color.bg,
};
// A-Z jump-bar: a slim letter column pinned to the right edge, vertically centred, in the
// slack right of the 6-card grid (scrolls if all 27 letters don't fit). `top` is measured
// live on FLUID (the header can now be 1 or 2 rows tall depending on category count/locale
// text wrapping — see `headerRef`/`azTop` above); desktop keeps its known-fixed header height.
const azBar = (top: number): React.CSSProperties => ({
  position: 'absolute', right: space.sm, top, bottom: space.lg, width: 40, zIndex: 2,
  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
  gap: 2, overflowY: 'auto',
});
