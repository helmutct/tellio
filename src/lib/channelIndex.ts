/**
 * Índice `channelKey → Channel`, para trocar busca linear por lookup.
 *
 * ⚠️ O DEFEITO QUE ISTO CONSERTA. Cinco lugares faziam
 * `channels.find((c) => channelKeyOf(c) === …)` — busca linear sobre a lista
 * INTEIRA, e a fonte do fundador tem **2.207 canais** (medido no IndexedDB de
 * produção).
 *
 * O pior deles é a fileira "Recentes" da Home (`DiscoverScreen`) e a da `You`:
 * um `find` DENTRO de um `map` sobre até 20 recentes, ou seja
 * **20 × 2.207 = ~44.000 comparações**, cada uma alocando duas strings pelo
 * `channelKeyOf` de ambos os lados. Isso roda no mount da Home e de novo a cada
 * mudança de `channels`/`showAdult` — numa CPU armv7, no caminho que o usuário
 * espera olhando a tela.
 *
 * Com o índice: 2.207 inserções uma vez, e cada busca vira O(1).
 *
 * ⚠️ A CHAVE É A MESMA de `channelKeyOf` (`tvg_id || name`), de propósito — um
 * índice com chave própria divergiria da busca que ele substitui, e a divergência
 * seria silenciosa (canais simplesmente não achados).
 *
 * ⚠️ E O PRIMEIRO VENCE, como no `find`. `Map.set` sobrescreve, então a inserção
 * pula chaves já presentes: sem isso, com dois canais de mesma chave, o índice
 * devolveria o ÚLTIMO enquanto o `find` devolvia o PRIMEIRO.
 */
import { channelKeyOf } from './favorites';
import type { Channel } from './types';

export function buildChannelIndex(channels: Channel[]): Map<string, Channel> {
  const m = new Map<string, Channel>();
  for (const c of channels) {
    const k = channelKeyOf(c);
    if (k && !m.has(k)) m.set(k, c);
  }
  return m;
}
