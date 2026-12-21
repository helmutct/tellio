/**
 * Funde uma lista de canais NOVA sobre a que já está na tela, sem mover nada.
 *
 * POR QUE ISTO EXISTE
 * ===================
 * A Home passa a renderizar com um subconjunto do cache (~48 canais, ~70 ms na
 * TV) e recebe a lista completa depois (~3.386 ms). Isso cria, pela primeira vez
 * no app, um momento em que **o servidor pode discordar do que já está na tela**
 * — e o fundador perguntou exatamente isso: *"e se algo chegar diferente?"*
 *
 * A resposta veio dos logs, não de opinião. Em 14 dias de refresh da fonte real:
 *
 *   • 18 de 19 ciclos: `iptv_channels_unchanged_skip_write` — a lista nem mudou
 *   • a contagem teve dois valores: 2284 (11×) e 2228 (7×)
 *   • ou seja: mudou UMA vez em 18 ciclos, e foram 56 canais de 2284 (2,5%)
 *
 * Daí sai o número que decide o desenho: **a chance de um canal sumido estar
 * entre os 24 visíveis é ~0,6 — menos de um card, em ~5% das aberturas.**
 *
 * ⚠️ E POR ISSO NADA É REMOVIDO DO MEIO. A `focusKey` de um card é
 * `ch-${railIndex}-${ci}` — um ÍNDICE. Remover o item 3 faz o item 4 herdar a
 * chave do 3 **com o foco em cima**, e a Norigin dispara
 * `AUTO_RESTORE_FOCUS_DELAY` (300 ms) para o card mais à esquerda. É o ciclo de
 * flicker que `ui/Rail.tsx` documenta ter custado uma reversão inteira.
 *
 * A regra, que é a invariante já escrita em `lib/cacheRegistry.ts` (*"a cache may
 * only REORDER, SKIP, or BADGE — never make content unplayable"*):
 *
 *     O QUE JÁ ESTÁ NA TELA NÃO SE MOVE.
 *     Dados novos entram nos cards existentes; canais novos vão para o fim;
 *     canais que sumiram ficam onde estão.
 */
import { buildChannelIndex } from './channelIndex';
import { channelKeyOf } from './favorites';
import type { Channel } from './types';

/**
 * @param shown o que está na tela agora (pode ser vazio)
 * @param fresh a lista completa recém-chegada
 */
export function reconcileChannels(shown: Channel[], fresh: Channel[]): Channel[] {
  // ⚠️ O CAMINHO DE HOJE, e é ele que torna esta função segura de introduzir
  // sozinha: sem nada na tela, o resultado É a lista fresca, na íntegra e na
  // ordem dela. Enquanto o cache de vitrine não existir, `shown` é sempre vazio
  // e esta função não muda absolutamente nada em produção.
  if (!shown.length) return fresh;

  const porChave = buildChannelIndex(fresh);
  const usados = new Set<string>();
  const saida: Channel[] = [];

  // 1) A ordem de `shown` manda. Cada posição recebe a versão FRESCA do canal
  //    (dados novos: `health`, `url`, `alt_urls`), mas NÃO muda de lugar. Um
  //    canal que sumiu do `fresh` fica com a cópia velha — some só quando a tela
  //    for embora, quando não há foco nem scroll para quebrar.
  for (const c of shown) {
    const k = channelKeyOf(c);
    if (!k || usados.has(k)) continue;
    usados.add(k);
    saida.push(porChave.get(k) ?? c);
  }

  // 2) Todo o resto, na ordem do servidor, DEPOIS. Um canal novo que se
  //    intercalasse na posição 3 mudaria a identidade do card sob o cursor.
  for (const c of fresh) {
    const k = channelKeyOf(c);
    if (!k || usados.has(k)) continue;
    usados.add(k);
    saida.push(c);
  }

  return saida;
}
