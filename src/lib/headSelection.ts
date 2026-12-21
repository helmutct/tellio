/**
 * Quem entra na vitrine do cache — separado de `sources.ts` de propósito.
 *
 * ⚠️ `sources.ts` importa `./api`, que puxa a cadeia inteira do player até o
 * `dashjs` — que toca em `window` no escopo de módulo e explode fora de um
 * navegador. Esta regra é pura e merece um teste de COMPORTAMENTO, não um que
 * afirme sobre o texto do arquivo: a primeira versão buscava `listFavorites()`
 * no fonte e SOBREVIVEU à mutação que tirava os favoritos da vitrine, porque a
 * chamada continuava existindo em código morto.
 */
import { channelKeyOf, listFavorites } from './favorites';
import type { Channel } from './types';

/** Quantos canais a vitrine guarda. */
const HEAD_MAX = 48;

/**
 * A vitrine: o que a Home precisa para pintar, e nada além.
 *
 * ⚠️ NÃO SÃO "OS 24 PRIMEIROS". A Home mostra três fileiras de canais — Ao vivo,
 * Favoritos e Recentes — e as duas últimas são DERIVADAS de `channels` por
 * filtro. Com só os primeiros elas nasceriam vazias e **apareceriam depois**,
 * empurrando a página: exatamente o salto que as alturas medidas de
 * `RailSkeleton` existem para evitar.
 *
 * Então: os favoritos ∪ os 24 primeiros, montado no `put`, quando a lista
 * completa já está em memória de qualquer forma.
 *
 * Os recentes não precisam entrar — `lib/recentChannels.ts` guarda o `Channel`
 * INTEIRO no localStorage, então aquela fileira se pinta sozinha.
 */
export function montarHead(todos: Channel[], sourceId: string): Channel[] {
  const favs = new Set(listFavorites().filter((f) => f.source_id === sourceId).map((f) => f.channel_id));
  const escolhidos: Channel[] = [];
  const vistos = new Set<string>();
  const guardar = (c: Channel) => {
    const k = channelKeyOf(c);
    if (!k || vistos.has(k) || escolhidos.length >= HEAD_MAX) return;
    vistos.add(k);
    escolhidos.push(c);
  };
  // ⚠️ OS FAVORITOS PRIMEIRO, e a ordem importa: com o teto de 48, uma fonte com
  // muitos favoritos precisa que eles caibam — a fileira só aparece com 4 ou
  // mais, e nascer com 3 é o pop-in que estamos evitando.
  for (const c of todos) if (favs.has(channelKeyOf(c))) guardar(c);
  for (const c of todos) guardar(c);
  return escolhidos;
}

