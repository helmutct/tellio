/**
 * useRowWindowing — the shared vertical-rail bookkeeping used by every browse
 * screen (Home / Live / Movies / Series). It tracks which row holds focus and
 * keeps that row scrolled into view — once per row change (cheap, never per
 * card) AND whenever the layout moves underneath it.
 *
 * Before this hook each screen hand-rolled the same focusedRow state + a refs
 * Map + a scrollIntoView effect — three copies that drifted. One hook, one
 * behaviour.
 *
 * ⚠️ O DEFEITO QUE A RE-ÂNCORA CONSERTA
 * =====================================
 * Relato do fundador sobre a Home numa TV real: *"a tela mostra em um lugar,
 * mas o cursor em outro, fica completamente confuso quando abre"*.
 *
 * O efeito de scroll dependia SÓ de `[focusedRow]` — um ÍNDICE. Mas a posição
 * em pixels da fileira focada muda o tempo todo durante a carga, sem o índice
 * mudar: uma seção acima monta, um esqueleto vira conteúdo de outra altura,
 * uma fileira vazia desaparece. Nada disso re-disparava o scroll, então o
 * `scrollTop` ficava congelado enquanto o conteúdo deslizava por baixo dele.
 *
 * Medido na Home de produção: a página vai de ~2.000px a 7.278px durante a
 * carga, e só a seção de filmes insere +4.437px ACIMA de tudo que vem depois.
 *
 * ⚠️ E ISTO NÃO É "ancorar a montagem no foco", que é o ciclo de flicker que
 * `ui/railFocusStability.test.ts` documenta e proíbe. Aqui nada monta ou
 * desmonta: só se corrige a POSIÇÃO de scroll de algo que já está na tela.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { isPointerDriven } from './inputMode';

/** Diferença abaixo da qual não vale a pena rolar — e sem a qual isto vira loop. */
const TOLERANCIA_PX = 2;

export function useRowWindowing() {
  const [focusedRow, setFocusedRow] = useState(0);
  const rowRefs = useRef<Map<number, HTMLElement>>(new Map());
  // Lido dentro de `scrollToFocused`, que precisa ser ESTÁVEL (ela é registrada
  // em observers de longa vida). Sem a ref, a função capturaria um `focusedRow`
  // velho e re-ancoraria na fileira errada.
  const focusedRef = useRef(focusedRow); focusedRef.current = focusedRow;
  const rafRef = useRef(0);

  // Vertical scroll. `block:'start'` — NOT 'center' and NOT 'nearest':
  //  • 'nearest' frequently no-ops on the TV's Chromium ~69 inside an absolute overflow
  //    container, leaving the focused row stuck half-under the pinned billboard.
  //  • 'center' scrolls reliably BUT ignores `scroll-padding-top`, so when the scroll
  //    region is barely taller than one rail (hero eats most of the panel) it centers the
  //    rail and shoves its heading + top card-edge ABOVE the region's top → clipped under
  //    the billboard (the "top of the movies is cut" bug).
  //  • 'start' scrolls reliably AND honors `scroll-padding-top` (the reserve under the
  //    hero), so the focused rail's heading always lands just below the billboard, never
  //    clipped, at any panel height. This is the SINGLE scroll authority (cards must not
  //    also self-scroll).
  // Skipped when the row change was mouse-hover-driven (see lib/inputMode.ts) — hovering
  // a rail that's already fully visible must not yank the page to reposition it; only
  // deliberate keyboard/remote/wheel/click-driven focus changes should scroll.
  //
  // ⚠️ UMA FUNÇÃO SÓ para os três gatilhos. Duas cópias divergem — e a guarda
  // `isPointerDriven()` vive DENTRO dela justamente para não poder ser esquecida
  // num dos caminhos.
  const scrollToFocused = useCallback((motivo: 'foco' | 'layout') => {
    if (isPointerDriven()) return;
    const el = rowRefs.current.get(focusedRef.current);
    if (!el) return;

    // ⚠️ SEM ESTA GUARDA ISTO VIRA LOOP: `scrollIntoView` dispara `scroll`, que
    // pode disparar o ResizeObserver, que chamaria `scrollIntoView` de novo.
    // Se já estamos na posição, não há o que corrigir.
    if (motivo === 'layout') {
      const pai = el.offsetParent as HTMLElement | null;
      const alvo = pai ? el.offsetTop - pai.scrollTop : null;
      if (alvo !== null && Math.abs(alvo) <= TOLERANCIA_PX) return;
    }

    // `behavior: 'smooth'` na troca de fileira — ela DESLIZA, não corta.
    //
    // ⚠️ E SIM, ISTO CONTRADIZ A DECISÃO TOMADA NA HORIZONTAL (ver
    // ui/railScroll.test.ts), de propósito. Lá o smooth era nocivo porque uma
    // tecla nova CANCELA a animação anterior, e com auto-repeat de ~10 teclas/s
    // a fileira perseguia o foco sem alcançar. Aqui o usuário desce FILEIRA a
    // fileira: não há repetição rápida empilhando animações canceladas.
    //
    // A evidência de que é seguro já estava no app: `ui/guide/ChannelList.tsx`
    // usa `scrollTo({ behavior: 'smooth' })` vertical desde sempre, na aba TV, e
    // nunca foi relatado como lento — enquanto a horizontal foi.
    //
    // ⚠️ MAS A CORREÇÃO DE LAYOUT É INSTANTÂNEA, e a diferença é deliberada: o
    // usuário NÃO PEDIU esse movimento. Animar uma correção que ele não pediu é
    // o "deslize fantasma" que `rowScroll.test.ts` já rejeita no `setTimeout`
    // do TitleScreen — mesmo caso, mesma decisão.
    //
    // ⚠️ E NÃO DÁ PARA USAR TRANSFORM AQUI (a solução da horizontal):
    // `scrollIntoView` é o único caminho que honra `scroll-padding-top`, e esse
    // padding existe para um bug real — sem ele o título da fileira focada fica
    // clipado sob o billboard.
    el.scrollIntoView({ block: 'start', behavior: motivo === 'foco' ? 'smooth' : 'auto' });
  }, []);

  /** Coalesce em um frame — o ResizeObserver dispara em rajada durante a carga. */
  const reancorar = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => scrollToFocused('layout'));
  }, [scrollToFocused]);

  // GATILHO 1 — o usuário trocou de fileira.
  useEffect(() => { scrollToFocused('foco'); }, [focusedRow, scrollToFocused]);

  // GATILHOS 2 e 3 — o layout se moveu debaixo do foco.
  //
  // Observa o CONTÊINER de scroll (uma seção acima montou/sumiu → tudo desloca)
  // e a PRÓPRIA fileira focada (o esqueleto virou conteúdo de outra altura).
  //
  // `ResizeObserver` já é usado neste app (`screens/VodScreen.tsx`) e existe no
  // Chromium 64+, portanto seguro no ~69 da TV.
  useEffect(() => {
    const el = rowRefs.current.get(focusedRow);
    if (!el || typeof ResizeObserver === 'undefined') return;
    const pai = el.offsetParent as HTMLElement | null;
    const ro = new ResizeObserver(reancorar);
    ro.observe(el);
    if (pai) ro.observe(pai);
    return () => { ro.disconnect(); cancelAnimationFrame(rafRef.current); };
  }, [focusedRow, reancorar]);

  /** ref callback for the row wrapper at `index`.
   *
   *  ⚠️ A MESMA FUNÇÃO para o mesmo índice, sempre. Uma closure nova a cada
   *  chamada fazia o React desligar e religar a ref de TODAS as fileiras a cada
   *  render da tela — e a da fileira focada re-ancorava, lendo `offsetTop` num
   *  layout sujo. Na Home isso era duas leituras forçadas de layout por tecla
   *  (medido na TV Xiaomi, 2026-12-21), porque a Home re-renderiza a cada card
   *  focado. Com a função estável, o React só chama a ref quando o NÓ muda. */
  const refsFeitas = useRef(new Map<number, (el: HTMLElement | null) => void>());
  const rowRef = useCallback((index: number) => {
    let feita = refsFeitas.current.get(index);
    if (!feita) {
      feita = (el: HTMLElement | null) => {
        if (el) rowRefs.current.set(index, el); else rowRefs.current.delete(index);
        // ⚠️ O ELEMENTO DA FILEIRA FOCADA PODE SER SUBSTITUÍDO (esqueleto → real) sem
        // `focusedRow` mudar. Quando isso acontece, o observer acima ainda aponta
        // para o nó velho — re-ancorar aqui cobre essa troca.
        if (el && index === focusedRef.current) reancorar();
      };
      refsFeitas.current.set(index, feita);
    }
    return feita;
  }, [reancorar]);

  return { focusedRow, setFocusedRow, rowRef };
}
