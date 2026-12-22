/**
 * O ◀ abre o menu lateral? Só na borda esquerda do conteúdo (`data-edge`), ou sem
 * nada focado. E nunca:
 * - um ◀ que a tela já usou (`preventDefault`): a TV ao vivo troca de categoria com
 *   ◀, e no meio da troca a linha focada some por um quadro; sem esta guarda, o
 *   "nada focado" abria o menu nesse instante;
 * - com o menu coberto por uma tela cheia (o guia, a configuração da lista): o foco
 *   ia para um menu escondido e sumia da tela (achado em 2026-12-22, no guia).
 */
export function esquerdaAbreOMenu(jaUsada: boolean, focado: { borda: boolean } | null, menuCoberto: boolean): boolean {
  return !jaUsada && !menuCoberto && (!focado || focado.borda);
}

/** Algo está por cima do menu? Pergunta ao navegador o que está no meio do 1º item. */
export function menuEstaCoberto(): boolean {
  const item = document.querySelector('[data-nav]');
  if (!item) return false;
  const r = item.getBoundingClientRect();
  if (!r.width || !r.height) return false;
  const topo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return !!topo && !topo.closest('[data-nav]');
}
