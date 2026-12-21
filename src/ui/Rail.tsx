/**
 * Rail — one horizontal row of channels. Scrolls via a REAL native
 * `overflow-x: auto` container (+ CSS scroll-snap), not a JS-driven transform
 * — see ChannelList.tsx for the full rationale: native scroll runs on the
 * browser's compositor thread, immune to any main-thread jank elsewhere on
 * the page (unlike a hand-rolled wheel handler, which was found to itself be
 * a source of "scrolls on its own" bugs no amount of tuning fully cured).
 * Keyboard/remote focus still drives a scripted `scrollTo` (Norigin can only
 * navigate to cards actually in the DOM — all of them are here, unlike the
 * windowed ChannelList, so no virtualization is needed, just the scroll
 * position itself). Free mouse/trackpad scrolling is reported back to
 * `col`/focus only once it SETTLES, mirroring ChannelList's preview commit.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FocusContext, setFocus, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import type { Channel } from '../lib/types';
import { channelIsAdult } from '../lib/genres';
import { color, font, fontFluid, gap, motion, space } from './tokens';
import { propsDoCartao } from './cartaoPulavel';
import { ChannelCard, CARD_H, CARD_W } from './ChannelCard';
import { RailArrow } from './RailArrow';
import { useKeyboardAnchor } from '../lib/useKeyboardAnchor';
import { isPointerDriven } from '../lib/inputMode';
import { isTouchMobile } from '../webShell/deviceClass';
import { useViewportTier } from '../webShell/useViewportTier';
import { vizinhoNaFileira } from '../lib/vizinhoNaFileira';
import { FILEIRA_VISIVEL } from './PosterRail';

const GAP_TV = 20;
const STEP_TV = CARD_W + GAP_TV;
const IMG_WINDOW = 8;   // load images within ±8 of focus
const SETTLE_MS = 120;  // same idea as ChannelList's preview-commit debounce
const SIDE_PAD = 14;
const FLUID = isTouchMobile();

/** Same rationale as PosterRail.tsx: a 224px TV channel tile is too big for a
 *  phone row (barely 1.5 visible) — derive a touch-sized card from the real
 *  viewport width instead, ~2.35 cards peeking per row. */
function useRailMetrics(fluid: boolean, width: number) {
  return useMemo(() => {
    if (!fluid) return { gap: GAP_TV, step: STEP_TV, cardW: CARD_W };
    const cardGap = 10;
    const visible = 2.35;
    const cardW = Math.max(96, Math.min(160, Math.round((width - SIDE_PAD - cardGap * (visible - 1)) / visible)));
    return { gap: cardGap, step: cardW + cardGap, cardW };
  }, [fluid, width]);
}

/** `memo`: ver PosterRail — a Home re-renderiza a cada card focado. */
export const Rail = memo(function Rail({ railIndex, title, channels, onPlay, onRowFocus, onItemFocus, isFavorite, blurAdult }: {
  railIndex: number;
  title: string;
  channels: Channel[];
  onPlay: (c: Channel) => void;
  onRowFocus: (railIndex: number) => void;
  /** Fired when a channel card takes focus — lets Home drive its spotlight. */
  onItemFocus?: (c: Channel) => void;
  /** Marks a card with a ★ badge when true for that channel. */
  isFavorite?: (c: Channel) => boolean;
  /** SafeSearch: blur adult channels' logos until focused (off when the user
   *  opted adult in). */
  blurAdult?: boolean;
}) {
  // O contêiner precisa estar REGISTRADO na Norigin, não só fornecer o contexto:
  // os filhos citam esta `focusKey` como pai, e `getNextFocusKey` sobe até ela
  // quando o foco sai da fileira. Um Provider apontando para uma chave que não
  // existe no registro quebraria a navegação ENTRE fileiras.
  //
  // `trackChildren` mantém `lastFocusedChild`, o que faz o foco VOLTAR ao card
  // onde o usuário estava ao reentrar na fileira — comportamento esperado numa
  // TV (Netflix/Prime fazem isso) e que sai de graça aqui.
  //
  // Para os lados, o vizinho é o índice ±1 — sem medir (ver PosterRail e
  // lib/vizinhoNaFileira.ts).
  const [col, setCol] = useState(0);
  const resolver = useMemo(() => vizinhoNaFileira(`ch-${railIndex}`), [railIndex]);
  const { ref: railRef, focusKey: railFocusKey } = useFocusable({
    focusKey: `rail-${railIndex}`,
    trackChildren: true,
    saveLastFocusedChild: true,
    isFocusBoundary: false,
    nextFocusResolver: resolver,
    measureChildrenLayout: false,
    preferredChildFocusKey: `ch-${railIndex}-${col}`,
  });
  const { width: vpWidth } = useViewportTier();
  const { gap: GAP, step: STEP, cardW } = useRailMetrics(FLUID, vpWidth);
  const [hover, setHover] = useState(false);
  // Anchor the SCROLL to keyboard/remote-driven focus only — hovering with the
  // mouse still updates `col` live (dim/highlight), but must not yank the whole
  // rail sideways just because the cursor crossed a card that's already
  // visible. See lib/useKeyboardAnchor.ts.
  const anchorCol = useKeyboardAnchor(col);
  const containerRef = useRef<HTMLDivElement>(null);
  const settleRef = useRef<number | null>(null);
  // Tracks the col WE most recently reported from a scroll-settle, so the
  // anchor-sync effect below can tell "already scrolled there" (skip) apart
  // from "keyboard/remote moved elsewhere" (scrollTo) — same idiom as
  // ChannelList.tsx. Refs (not the `channels`/`railIndex` props directly) hold
  // whatever the settle handler needs, so a pending timeout from an older
  // render can never fire against stale props/state (the exact bug class
  // fixed in useWheelSteps v5).
  const lastReportedCol = useRef(col);
  const lenRef = useRef(channels.length); lenRef.current = channels.length;
  // ⚠️ A closure em cache foi criada num render antigo. Ler o canal por ÍNDICE
  // daqui (e não da variável capturada) impede que ela dispare com um canal
  // obsoleto quando a lista muda — o mesmo cuidado que `lenRef`/`railIndexRef`
  // já tomam para o handler de scroll-settle.
  const chanRef = useRef(channels); chanRef.current = channels;
  const railIndexRef = useRef(railIndex); railIndexRef.current = railIndex;
  const onRowFocusRef = useRef(onRowFocus); onRowFocusRef.current = onRowFocus;
  // ⚠️ HANDLERS ESTÁVEIS SÃO O QUE FAZ O CACHE DE LAYOUT DA NORIGIN VALER.
  // `useFocusable` reage à identidade de `onFocus`/`onEnterPress`, e
  // `updateFocusable` faz `component.layoutUpdatedAt = 0` ("force a layout
  // update"). Com lambdas inline recriadas a cada render, TODO card era
  // remedido na tecla seguinte — o cache de 16 ms nunca protegia nada.
  const onItemFocusRef = useRef(onItemFocus); onItemFocusRef.current = onItemFocus;
  const onPlayRef = useRef(onPlay); onPlayRef.current = onPlay;
  //
  // Um cache de closures POR ÍNDICE: a mesma função é devolvida a cada render
  // para o mesmo card, então `useFocusable` não vê mudança de identidade e o
  // layout não é invalidado. Cresce até o tamanho da fileira (20-40 aqui) e é
  // descartado com o componente.
  const handlersRef = useRef(new Map<number, { focus: () => void; play: () => void }>());
  const handlersFor = useCallback((ci: number, c: Channel) => {
    const cache = handlersRef.current;
    let h = cache.get(ci);
    if (!h) {
      h = {
        focus: () => {
          setCol(ci);
          onRowFocusRef.current(railIndexRef.current);
          onItemFocusRef.current?.(chanRef.current[ci] ?? c);
        },
        play: () => { onPlayRef.current(chanRef.current[ci] ?? c); },
      };
      cache.set(ci, h);
    }
    return h;
  }, []);

  // Mouse-only "next/prev page" affordance (Netflix/Prime convention) — see
  // RailArrow.tsx for why this exists: without it, channels past the first
  // screenful were unreachable by mouse (nothing off-window is hoverable).
  const goto = (i: number) => {
    const next = Math.max(0, Math.min(channels.length - 1, i));
    if (next === col) return;
    setCol(next);
    void setFocus(`ch-${railIndex}-${next}`);
  };
  const page = () => Math.max(1, Math.floor(window.innerWidth / STEP) - 1);

  // Mount only: physically seat the real scrollLeft at the initial column.
  useEffect(() => {
    if (!FLUID) return;
    const el = containerRef.current;
    if (el) el.scrollLeft = Math.max(0, anchorCol - 1) * STEP;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard/remote-driven column change → the container catches up. Skipped
  // when `anchorCol` just mirrors what WE reported a moment ago from a scroll
  // settle (already there), AND whenever input is currently pointer-driven —
  // never programmatically scroll while the user might still be mid-scroll
  // themselves (belt-and-suspenders, same as ChannelList.tsx).
  useEffect(() => {
    if (!FLUID) return;   // na TV o movimento é por transform, não por scroll
    if (lastReportedCol.current === anchorCol) return;
    lastReportedCol.current = anchorCol;
    if (isPointerDriven()) return;
    const el = containerRef.current;
    if (!el) return;
    // Só no modo TOUCH. Na TV a fileira desliza por `translateX` (ver o track
    // abaixo) — compositado, e a única forma de animar sem disputar a thread
    // principal com a tecla e o re-render.
    el.scrollTo({ left: Math.max(0, anchorCol - 1) * STEP });
  }, [anchorCol]);

  useEffect(() => () => { if (settleRef.current != null) clearTimeout(settleRef.current); }, []);

  // Free native scroll (trackpad/wheel/touch — all handled by the browser
  // itself now) is reported back to `col`/focus only once it SETTLES, so a
  // fast flick-by doesn't spam focus changes for cards merely passed through.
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
        void setFocus(`ch-${railIndexRef.current}-${idx}`);
        onRowFocusRef.current(railIndexRef.current);
      }
    }, SETTLE_MS);
  };

  return (
    // AGRUPAMENTO DE FOCO — a fileira é um contêiner, não uma lista solta.
    //
    // ⚠️ SEM ISTO, CADA TECLA MEDIA A TELA INTEIRA. O binding React resolve
    // `parentFocusKey` pelo contexto, cujo default é `ROOT_FOCUS_KEY`. Sem um
    // Provider, TODO focável do app (cards de canal + pôsteres + chips + menu)
    // vira irmão de todo o resto — e o `smartNavigate` do core filtra os
    // candidatos por `parentFocusKey`, chamando `getBoundingClientRect()` em
    // cada um deles. Numa Home típica são centenas de reflows síncronos POR
    // TECLA, no Chromium ~69 de uma TV FHD de entrada.
    //
    // Com o Provider, esse filtro devolve só os cards DESTA fileira (20-40).
    //
    // ⚠️ É POR ISSO QUE OTIMIZAR O REACT NÃO RESOLVEU: os `memo` dos cards
    // estão corretos, mas o custo vive no cache de layout da NORIGIN — outro
    // mecanismo, invisível no React DevTools Profiler.
    <FocusContext.Provider value={railFocusKey}>
    <section ref={railRef} className="hq-fileira" style={FILEIRA_VISIVEL}>
      <h2 style={{ fontSize: FLUID ? fontFluid.h3 : font.h3, fontWeight: font.wSemi, margin: `0 0 ${FLUID ? space.md : space.lg + 6}px`, color: color.text }}>{title}</h2>
      {/* Outer wrapper does NOT scroll — the arrows are positioned against IT,
          so they stay pinned at the edges regardless of the inner container's
          real scroll position (an absolutely-positioned child of a scrolling
          container would otherwise scroll away with the content). */}
      <div
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        style={{ position: 'relative' }}
      >
        <RailArrow dir="left" show={hover && col > 0} onClick={() => goto(col - page())} />
        <RailArrow dir="right" show={hover && col < channels.length - 1} onClick={() => goto(col + page())} />
        <div
          ref={containerRef}
          onScroll={onScroll}
          style={{
            overflowX: 'auto', overflowY: 'hidden',
            // NO scroll-snap here (unlike ChannelList's vertical list): Chromium
            // has a known bug class where `scroll-snap-type` fights real trackpad
            // MOMENTUM — the snap engine keeps re-targeting the animation as the
            // browser tries to land on the next snap point while momentum is still
            // decelerating, and the two feedback into each other producing a scroll
            // that never decelerates until it runs out of content ("scroll sozinho,
            // acelerado, até acabar"). Horizontal rails don't need snap for framing
            // (no fixed lines like the channel list) so it's simply not worth the risk.
            // Chrome's default scroll-anchoring nudges scrollLeft a few px on its
            // own once poster art finishes loading and the row's width settles —
            // harmless in itself, but it fires a real native `scroll` event that
            // our own onScroll-settle handler then reports as a focus change
            // (spuriously landing on column 1 right after mount). We already own
            // scroll position ourselves; opt this container out of that browser
            // heuristic entirely.
            overflowAnchor: 'none',
            // Trackpad "swipe to go Back" (macOS Chrome/Safari): a horizontal
            // overscroll at THIS scroller's edge would otherwise chain up to the
            // document and fire the browser's own back/forward navigation
            // gesture — leaving the app entirely just from reaching the end of
            // a rail. `contain` stops the scroll chain (and the gesture with
            // it) right here, without blocking the rail's own momentum/bounce.
            overscrollBehaviorX: 'contain',
            // The focused card scales up + carries a ring; a tight clip cut them
            // off (the "border gets cut by the zoom"). Netflix solves this with
            // overflow:visible, but we must still clip cards scrolled off to the
            // left. So we grow the CLIP box with padding and cancel it with an
            // equal negative margin — the row's layout footprint (and RAIL_H
            // alignment) is unchanged, but the zoom + ring now have room on all
            // sides. Lives on THIS (scrolling) element, not the outer wrapper —
            // it's this element's own overflow that would otherwise clip them.
            padding: '22px 0 22px 14px',
            margin: '-22px 0 -22px -14px',
          }}
        >
          {/* O TRACK DESLIZA POR TRANSFORM NA TV — compositado, 60fps.
              ⚠️ Esta é a arquitetura ORIGINAL desta fileira, e voltar a ela é
              um conserto, não uma novidade: o primeiro Rail.tsx do repositório
              dizia "scrolls by GPU transform (not scrollIntoView, which forces a
              layout reflow on every keypress and is the main thing that made
              D-pad navigation feel laggy on the TV)". A migração para scroll
              nativo veio do ChannelList VERTICAL, cujo argumento real era contra
              um acumulador de wheel em JS (ver lib/useWheelSteps.ts) — o
              `translateX` foi junto por associação, e a lentidão voltou.
              A LiveRail (ui/LiveCard.tsx) nunca migrou e desliza suave na MESMA
              tela em que esta saltava.
              ⚠️ Uma `transition` CSS não é CANCELADA por uma tecla nova: o
              compositor re-interpola da posição atual para o novo alvo. É a
              diferença entre "persegue sem alcançar" e "acompanha".
              No celular (FLUID) o scroll nativo continua mandando — lá existe o
              dedo, e o track não pode ser deslocado por baixo dele. */}
          <div className="hq-gx" style={{
            ...gap(GAP), display: 'flex', width: 'max-content',
            ...(FLUID ? null : {
              transform: `translateX(${-Math.max(0, anchorCol - 1) * STEP}px)`,
              transition: `transform ${motion.slide}`,
              willChange: 'transform',
            }),
          }}>
            {channels.map((c, ci) => (
              <div key={`${c.tvg_id || c.name}-${ci}`} {...propsDoCartao(ci, CARD_W, CARD_H, GAP, FLUID)}>
                {/* ⚠️ NÃO JANELE ESTA LISTA POR FOCO. Uma tentativa (2026-09-01)
                    montava só os cards a ±24 de `col` — e como `col` é a mesma
                    variável que o `onFocus` abaixo atualiza, cada tecla desmontava
                    um card na borda oposta. A Norigin então dispara
                    `AUTO_RESTORE_FOCUS_DELAY` (300 ms) para o contêiner pai, que
                    resolve para o card mais à ESQUERDA, e o salto re-dispara o
                    `scrollTo` suave → `onScroll` → `setCol` → desmonta outro. O
                    fundador viu isso como "vai pra frente e volta, um flicker".

                    Além de quebrar, não era necessário: todo call site de <Rail>
                    já corta a lista (`.slice(0, 24|30|40)` em DiscoverScreen/You).
                    Os 286 cards que motivaram aquilo estão no ChannelList
                    VERTICAL, que já é virtualizado.

                    Se um dia uma fileira crescer de verdade, ancore a janela em
                    `scrollLeft` — como ui/guide/ChannelList.tsx faz com
                    `scrollTop` —, NUNCA no índice de foco. Ver
                    ui/railFocusStability.test.ts. */}
                <ChannelCard
                  channel={c}
                  focusKey={`ch-${railIndex}-${ci}`}
                  width={FLUID ? cardW : undefined}
                  edge={ci === 0}
                  dim={ci !== col}
                  favorite={isFavorite?.(c)}
                  adult={blurAdult && channelIsAdult(c)}
                  loadImg={Math.abs(ci - col) <= IMG_WINDOW}
                  onFocus={handlersFor(ci, c).focus}
                  onPlay={handlersFor(ci, c).play}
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
