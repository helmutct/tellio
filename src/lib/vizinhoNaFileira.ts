/**
 * Dentro de uma fileira, o vizinho da direita é o card de índice +1. Não há o
 * que medir.
 *
 * A Norigin decide o próximo foco pela GEOMETRIA: mede o card atual e todos os
 * irmãos dele e escolhe o mais próximo na direção da tecla. Numa fileira isso é
 * um jeito caro de calcular `i + 1` — medido na TV Xiaomi, eram ~2.500 leituras
 * de layout por tecla numa fileira de 28 pôsteres (ver lib/medidaDeFoco.ts).
 *
 * Com este resolvedor no contêiner (`nextFocusResolver`) e
 * `measureChildrenLayout: false`, andar para os lados não lê layout nenhum.
 * Para cima e para baixo ele devolve `null`, e a Norigin sobe para o nível das
 * fileiras e decide pela geometria entre ELAS — que são poucas — como sempre fez.
 *
 * O mesmo vale nas bordas: na primeira casa, Esquerda devolve `null` e o foco
 * sobe, exatamente como antes (não havia irmão à esquerda para a geometria
 * achar). Quem leva ao menu lateral é o `data-edge` do card, não isto.
 */
import type { NextFocusResolver } from '@noriginmedia/norigin-spatial-navigation';

/** `prefixo` é o que vem antes de `-<índice>` na focusKey dos cards. */
export function vizinhoNaFileira(prefixo: string): NextFocusResolver {
  const inicio = `${prefixo}-`;
  return (direcao, focusKey, irmaos) => {
    if (direcao !== 'left' && direcao !== 'right') return null;
    if (!focusKey.startsWith(inicio)) return null;
    const i = Number(focusKey.slice(inicio.length));
    if (!Number.isInteger(i)) return null;
    const alvo = `${inicio}${direcao === 'right' ? i + 1 : i - 1}`;
    return irmaos.find((c) => c.focusKey === alvo) ?? null;
  };
}
