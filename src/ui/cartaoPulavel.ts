/**
 * Um cartão de fileira fora da tela pula layout e pintura (`content-visibility`).
 *
 * Medido na TV Xiaomi (2026-12-21): cada fileira que entrava na tela ao descer
 * fazia o layout e a pintura dos seus 24 cartões, quando só ~7 aparecem — ~75 ms
 * de layout mais ~40 ms de pintura por fileira. Pulando os de fora, a descida foi
 * de ~220 ms para ~130 ms por tecla, e o lado de ~150 ms para ~110 ms.
 *
 * ⚠️ TODOS OS CARTÕES, INCLUSIVE O DO FOCO, COM FOLGA. `content-visibility`
 * contém a pintura: recorta o que sai da caixa, e o cartão focado cresce (zoom
 * 1,09) e ganha um anel de 3 px, que saem 14 px para os lados e 22 px para cima e
 * para baixo. A folga é um padding desse tamanho, anulado por margem negativa:
 * o recorte fica fora do zoom e o layout não muda. A primeira tentativa deixava
 * sem contenção o cartão do foco e os vizinhos, e foi ~90 ms mais lenta por
 * tecla: o cartão ampliado transbordava sobre os vizinhos, e trocar a classe a
 * cada tecla refazia os cartões.
 *
 * A folga cabe no vão entre cartões (24 px nos pôsteres, 20 nos canais), então
 * o cartão seguinte não pinta por cima do anel.
 *
 * ⚠️ A LARGURA RESERVADA TEM DE SER A DO CARTÃO. O trilho desliza por
 * `translateX(passo × coluna)`, supondo cada cartão do mesmo tamanho: um cartão
 * pulado à esquerda com largura errada desalinharia todos os que se veem.
 *
 * Só na TV: no celular a fileira rola com o dedo, e isto não foi medido lá.
 */
import type { CSSProperties } from 'react';

/** A folga para o zoom e o anel do foco: a mesma da fileira (ver `FILEIRA_VISIVEL`). */
export const FOLGA_LADO = 14;
export const FOLGA_ALTO = 22;

/** As props do `<div>` em volta de cada cartão do trilho. `fluid`: o celular. */
export function propsDoCartao(ci: number, largura: number, altura: number, vao: number, fluid: boolean):
  { className?: string; style?: CSSProperties } {
  if (fluid) return {};
  return {
    className: 'hq-cartao',
    style: {
      '--cw': `${largura}px`, '--ch': `${altura}px`,
      padding: `${FOLGA_ALTO}px ${FOLGA_LADO}px`,
      // A margem esquerda também faz o vão (o `.hq-gx` a punha; o inline vence).
      margin: `${-FOLGA_ALTO}px ${-FOLGA_LADO}px ${-FOLGA_ALTO}px ${(ci === 0 ? 0 : vao) - FOLGA_LADO}px`,
    } as CSSProperties,
  };
}
