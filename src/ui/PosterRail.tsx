/**
 * PosterRail — one horizontal row of PosterCards. Scrolls via a REAL native
 * `overflow-x: auto` container (+ CSS scroll-snap), not a JS-driven transform
 * — see ChannelList.tsx / Rail.tsx for the full rationale: native scroll runs
 * on the browser's compositor thread, immune to main-thread jank elsewhere on
 * the page. Keyboard/remote focus still drives a scripted `scrollTo`; free
 * mouse/trackpad scrolling is reported back to `col`/focus only once it
 * SETTLES. Mirrors Rail.tsx (channels) for the on-demand catalog.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FocusContext, setFocus, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { color, font, fontFluid, gap, motion, space } from './tokens';
import { FOLGA_ALTO, FOLGA_LADO, propsDoCartao } from './cartaoPulavel';
import { PosterCard, POSTER_H, POSTER_W } from './PosterCard';
import { RailArrow } from './RailArrow';
import { useKeyboardAnchor } from '../lib/useKeyboardAnchor';
import { isPointerDriven } from '../lib/inputMode';
import { isTouchMobile } from '../webShell/deviceClass';
import { useViewportTier } from '../webShell/useViewportTier';
import { vizinhoNaFileira } from '../lib/vizinhoNaFileira';

export interface PosterDatum {
  key: string;
  poster: string | null;
  title: string;
  subtitle?: string | null;
  onEnter: () => void;
  /** Fired when this card takes focus — lets a screen drive a spotlight hero
   *  (details-before-click), independent of the row-level onRowFocus. */
  onFocus?: () => void;
  /** 0–1 watch progress (Continue watching rail) → a thin bar on the card. */
  progress?: number;
  /** SafeSearch: adult poster — blurred until focused, with an 18+ chip. */
  adult?: boolean;
  /** TMDB ★ rating (0–10) → a chip on the card. */
  rating?: number | null;
  /** Device-local "last play failed" identity → a subtle "!" badge on the card. */
  failSourceId?: string;
  failItemId?: string;
  /** Short kind tag ("Série") for mixed movie+series rails (the Home). */
  badge?: string;
}

const GAP_TV = 24;
const STEP_TV = POSTER_W + GAP_TV;
const IMG_WINDOW = 8;
const SETTLE_MS = 120;
const SIDE_PAD = 14;
const FLUID = isTouchMobile();
/** A folga onde o card focado cresce além da fileira — o padding do contêiner
 *  de rolagem abaixo (22px embaixo, 14px à esquerda). Com `content-visibility`
 *  (classe `hq-fileira`, ver global.css) a pintura é cortada na caixa da seção,
 *  então ela estica até cobrir a folga e devolve com margem negativa. */
const FOLGA_V = FOLGA_ALTO;
const FOLGA_E = FOLGA_LADO;
export const FILEIRA_VISIVEL = {
  marginBottom: space.x4 - FOLGA_V, paddingBottom: FOLGA_V,
  marginLeft: -FOLGA_E, paddingLeft: FOLGA_E,
} as const;

/** TV/desktop keeps the tuned 240×360/24px-gap density untouched. On a phone,
 *  a 240px poster is more than half the screen — nothing like Netflix/Prime's
 *  mobile home rails (~2.3–2.6 cards peeking per row). Derive a touch-sized
 *  card from the REAL viewport width instead. */
function useRailMetrics(fluid: boolean, width: number) {
  return useMemo(() => {
    if (!fluid) return { gap: GAP_TV, step: STEP_TV, posterW: POSTER_W, posterH: POSTER_H };
    const cardGap = 10;
    const visible = 2.35;
    const posterW = Math.max(100, Math.min(168, Math.round((width - SIDE_PAD - cardGap * (visible - 1)) / visible)));
    const posterH = Math.round(posterW * 1.5);
    return { gap: cardGap, step: posterW + cardGap, posterW, posterH };
  }, [fluid, width]);
}

/** `memo`: a Home re-renderiza a cada card focado (o destaque do topo muda), e
 *  sem isto TODAS as fileiras re-renderizavam junto. Quem usa precisa passar
 *  `items` e `onRowFocus` estáveis — ver DiscoverScreen. */
export const PosterRail = memo(function PosterRail({ railKey, title, items, onRowFocus, edgeColumn = true }: {
  railKey: string;
  title?: string;
  items: PosterDatum[];
  onRowFocus?: () => void;
  /** Mark column 0 as the left edge (Left → nav rail). Off when the rail is not
   *  the leftmost column of its screen. */
  edgeColumn?: boolean;
}) {
  // Ver Rail.tsx: agrupar os focáveis desta fileira sob um contêiner registrado
  // é o que impede a Norigin de medir `getBoundingClientRect()` de TODOS os
  // focáveis da tela a cada tecla. O `railKey` já é único por fileira.
  //
  // E andar PARA OS LADOS não mede nada: o vizinho é o índice ±1 (ver
  // lib/vizinhoNaFileira.ts). Ao entrar na fileira sem `lastFocusedChild`, o
  // `preferredChildFocusKey` aponta a coluna atual — o que a Norigin acharia
  // medindo todos os cards (o mais à esquerda, já que `col` nasce 0).
  const [col, setCol] = useState(0);
  const resolver = useMemo(() => vizinhoNaFileira(railKey), [railKey]);
  const { ref: railRef, focusKey: railFocusKey } = useFocusable({
    focusKey: `prail-${railKey}`,
    trackChildren: true,
    saveLastFocusedChild: true,
    isFocusBoundary: false,
    nextFocusResolver: resolver,
    measureChildrenLayout: false,
    preferredChildFocusKey: `${railKey}-${col}`,
  });
  const { width } = useViewportTier();
  const { gap: GAP, step: STEP, posterW, posterH } = useRailMetrics(FLUID, width);
  const [hover, setHover] = useState(false);
  // See Rail.tsx / lib/useKeyboardAnchor.ts: only keyboard/remote/click-driven
  // focus changes should scroll the rail — mouse hover must not.
  const anchorCol = useKeyboardAnchor(col);
  const containerRef = useRef<HTMLDivElement>(null);
  const settleRef = useRef<number | null>(null);
  // See Rail.tsx: refs (not props/state directly) hold whatever the settle
  // handler needs, so a pending timeout from an older render can never fire
  // against stale props/state.
  const lastReportedCol = useRef(col);
  const lenRef = useRef(items.length); lenRef.current = items.length;
  const railKeyRef = useRef(railKey); railKeyRef.current = railKey;
  const onRowFocusRef = useRef(onRowFocus); onRowFocusRef.current = onRowFocus;

  // A mouse click (or the rail arrows) jumps by roughly one screenful — the
  // same "paging" behaviour as Netflix/Prime's rail arrows.
  // ⚠️ HANDLERS ESTÁVEIS — o mesmo motivo documentado em ui/Rail.tsx:
  // `useFocusable` reage à IDENTIDADE de `onFocus`, e `updateFocusable` faz
  // `layoutUpdatedAt = 0` ("force a layout update"). Com uma lambda inline nova
  // a cada render, TODO pôster era remedido na tecla seguinte e o cache de
  // 16 ms da Norigin nunca valia nada. Esta fileira ficou de fora da primeira
  // rodada — e é justamente a das telas Início e Filmes & Séries.
  const itemsRef = useRef(items); itemsRef.current = items;
  const handlersRef = useRef(new Map<number, { focus: () => void }>());
  const handlersFor = useCallback((ci: number) => {
    const cache = handlersRef.current;
    let h = cache.get(ci);
    if (!h) {
      h = {
        focus: () => {
          setCol(ci);
          onRowFocusRef.current?.();
          itemsRef.current[ci]?.onFocus?.();
        },
      };
      cache.set(ci, h);
    }
    return h;
  }, []);

  const goto = (i: number) => {
    const next = Math.max(0, Math.min(items.length - 1, i));
    if (next === col) return;
    setCol(next);
    void setFocus(`${railKey}-${next}`);
  };
  const page = () => Math.max(1, Math.floor(window.innerWidth / STEP) - 1);

  // Mount only: physically seat the real scrollLeft at the initial column.
  useEffect(() => {
    const el = containerRef.current;
    if (!FLUID) return;
    if (el) el.scrollLeft = Math.max(0, anchorCol - 1) * STEP;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard/remote-driven column change → the container catches up. Skipped
  // when `anchorCol` just mirrors what WE reported from a scroll settle, AND
  // whenever input is currently pointer-driven — see Rail.tsx.
  useEffect(() => {
    if (!FLUID) return;   // na TV o movimento é por transform, não por scroll
    if (lastReportedCol.current === anchorCol) return;
    lastReportedCol.current = anchorCol;
    if (isPointerDriven()) return;
    const el = containerRef.current;
    if (!el) return;
    // ⚠️ INSTANTÂNEO, NÃO 'smooth' — e isto é uma correção de FLUIDEZ, não uma
    // desistência de polimento. O smooth scroll programático do Chromium ~69
    // interpola na THREAD PRINCIPAL, disputando com a tecla, o re-render do
    // React e a medição de layout da Norigin; dispara `onScroll` a cada frame; e
    // é CANCELADO pela tecla seguinte, então segurando a direita a fileira
    // persegue o foco sem nunca alcançar. O fundador viu isso como "o conteúdo
    // arreda pra esquerda, lento e com flickering".
    //
    // O feedback de movimento já vem do `transform: scale` do card focado, que é
    // compositado. Reposicionar na hora ACOMPANHA a tecla em vez de correr atrás
    // dela — é o que apps de TV nativos fazem. Ver ui/railScroll.test.ts.
    // Só no modo TOUCH — na TV o track desliza por `translateX` (ver abaixo).
    el.scrollTo({ left: Math.max(0, anchorCol - 1) * STEP });
  }, [anchorCol]);

  useEffect(() => () => { if (settleRef.current != null) clearTimeout(settleRef.current); }, []);

  // Free native scroll is reported back to `col`/focus only once it SETTLES.
  const onScroll = () => {
    if (settleRef.current != null) clearTimeout(settleRef.current);
    settleRef.current = window.setTimeout(() => {
      settleRef.current = null;
      const el = containerRef.current;
      if (!el) return;
      const idx = Math.max(0, Math.min(lenRef.current - 1, Math.round(el.scrollLeft / STEP) + 1));
      if (idx !== lastReportedCol.current) {
        lastReportedCol.current = idx;
        setCol(idx);
        void setFocus(`${railKeyRef.current}-${idx}`);
        onRowFocusRef.current?.();
      }
    }, SETTLE_MS);
  };

  return (
    <FocusContext.Provider value={railFocusKey}>
    <section ref={railRef} className="hq-fileira" style={FILEIRA_VISIVEL}>
      {title ? <h2 style={{ fontSize: FLUID ? fontFluid.h3 : font.h3, fontWeight: font.wSemi, margin: `0 0 ${FLUID ? space.md : space.lg + 6}px`, color: color.text }}>{title}</h2> : null}
      {/* Outer wrapper does NOT scroll — arrows pinned against IT (see Rail.tsx). */}
      <div
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        style={{ position: 'relative' }}
      >
        <RailArrow dir="left" show={hover && col > 0} onClick={() => goto(col - page())} />
        <RailArrow dir="right" show={hover && col < items.length - 1} onClick={() => goto(col + page())} />
        <div
          ref={containerRef}
          onScroll={onScroll}
          // NO scroll-snap here (unlike ChannelList's vertical list): Chromium has
          // a known bug class where `scroll-snap-type` fights real trackpad
          // MOMENTUM — the snap engine keeps re-targeting the animation while
          // momentum is still decelerating, and the two feed into each other,
          // producing a scroll that never decelerates until it runs out of
          // content ("scroll sozinho, acelerado, até acabar"). No snap needed
          // here anyway (no fixed framing lines like the channel list).
          style={{ overflowX: FLUID ? 'auto' : 'hidden', overflowY: 'hidden', overflowAnchor: 'none', overscrollBehaviorX: 'contain', padding: '22px 0 22px 14px', margin: '-22px 0 -22px -14px' }}
        >
          {/* Desliza por transform na TV — ver ui/Rail.tsx para o histórico
              completo (esta fileira também nasceu assim). */}
          <div className="hq-gx" style={{
            ...gap(GAP), display: 'flex', width: 'max-content',
            ...(FLUID ? null : {
              transform: `translateX(${-Math.max(0, anchorCol - 1) * STEP}px)`,
              transition: `transform ${motion.slide}`,
              willChange: 'transform',
            }),
          }}>
            {items.map((it, ci) => (
              <div key={it.key} {...propsDoCartao(ci, POSTER_W, POSTER_H, GAP, FLUID)}>
                <PosterCard
                  focusKey={`${railKey}-${ci}`}
                  poster={it.poster}
                  title={it.title}
                  subtitle={it.subtitle}
                  width={FLUID ? posterW : undefined}
                  height={FLUID ? posterH : undefined}
                  progress={it.progress}
                  adult={it.adult}
                  rating={it.rating}
                  failSourceId={it.failSourceId}
                  failItemId={it.failItemId}
                  badge={it.badge}
                  edge={edgeColumn && ci === 0}
                  dim={ci !== col}
                  loadImg={Math.abs(ci - col) <= IMG_WINDOW}
                    onFocus={handlersFor(ci).focus}
                  onEnter={it.onEnter}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
    </FocusContext.Provider>
  );
});
