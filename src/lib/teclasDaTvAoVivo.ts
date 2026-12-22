/**
 * O que ▲▼◀▶ fazem na TV ao vivo, antes da navegação espacial.
 *
 * A tela tem, em cima, os botões Favorito e Guia e as categorias; embaixo, a lista
 * de canais, uma coluna só. Na lista, ◀▶ não têm para onde ir dentro dela, então
 * andam pelas categorias sem tirar o foco da lista — o mesmo ◀▶ da fileira de cima.
 *
 * ⚠️ Antes, ◀ na lista ia aos botões Favorito/Guia, no rodapé, e o ◀ seguinte abria
 * o menu lateral: quem estava numa categoria da direita e queria a da esquerda via
 * o menu abrir (relatado em 2026-12-22).
 */
import { KEY } from './remote';

export type AcaoNaTvAoVivo =
  | { tipo: 'entrarNaLista' }
  | { tipo: 'irParaACategoria' }
  | { tipo: 'trocarDeCategoria'; indice: number }
  | { tipo: 'irParaOGuia' }
  | { tipo: 'nada' };

export const BOTAO_FAVORITO = 'tv-fav-btn';
export const BOTAO_GUIA = 'tv-guide-btn';

/** `null`: a tecla não é desta regra; a navegação espacial decide. */
export function teclaNaTvAoVivo(tecla: number, foco: string, s: {
  /** Linha focada na lista. */
  linha: number;
  /** Posição da categoria escolhida e quantas há. */
  categoria: number;
  categorias: number;
}): AcaoNaTvAoVivo | null {
  const naLista = foco.startsWith('tv-ch-');
  const naCategoria = foco.startsWith('tv-grp-');
  const nosBotoes = foco === BOTAO_FAVORITO || foco === BOTAO_GUIA;
  if (tecla === KEY.DOWN && (naCategoria || nosBotoes)) return { tipo: 'entrarNaLista' };
  if (tecla === KEY.UP && nosBotoes) return { tipo: 'nada' };
  if (!naLista) return null; // ◀▶ entre categorias e botões: espacial
  if (tecla === KEY.UP) return s.linha <= 0 ? { tipo: 'irParaACategoria' } : null;
  if (tecla === KEY.LEFT) {
    // Antes da primeira categoria vêm os botões, como na fileira de cima.
    return s.categoria > 0 ? { tipo: 'trocarDeCategoria', indice: s.categoria - 1 } : { tipo: 'irParaOGuia' };
  }
  if (tecla === KEY.RIGHT) {
    return s.categoria < s.categorias - 1 ? { tipo: 'trocarDeCategoria', indice: s.categoria + 1 } : { tipo: 'nada' };
  }
  return null;
}
