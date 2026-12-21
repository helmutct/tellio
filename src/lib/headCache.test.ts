/**
 * A Home esperava 2207 canais para mostrar 24.
 *
 * MEDIDO NA TV, com o cache ACERTANDO: ler os 2207 custou 3386 ms, 2049 ms e
 * 590 ms em três aberturas. É structured clone síncrono, e o custo é o NÚMERO DE
 * OBJETOS — 24 canais custam ~36 ms na mesma máquina.
 *
 * ⚠️ E GUARDAR SÓ OS CAMPOS DO CARD NÃO RESOLVE: medido nos dados reais, reduz
 * 1826 KB → 348 KB (5× menos bytes) e o tempo só 1,5×. A alavanca é quantos
 * objetos são desserializados no caminho crítico, não quão grandes.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { corpo } from './testSource';
import type { Channel } from './types';

describe('a vitrine é lida antes da lista inteira', () => {
  it('o cache tem duas entradas independentes', () => {
    const src = corpo('lib/channelCache.ts');
    assert.ok(/export async function getCachedHead/.test(src), 'não há leitura de vitrine');
    assert.ok(/export async function putCachedHead/.test(src), 'a vitrine nunca é gravada');
    assert.ok(/const HEAD_PREFIX = 'head:'/.test(src), 'as duas entradas colidiriam na mesma chave');
  });

  it('SEM bumpar a versão do banco', () => {
    // ⚠️ Um `onupgradeneeded` no único armazenamento que segura os 2207 canais
    // é a classe de risco que o `withTimeout` deste arquivo existe para conter.
    // Prefixo é aditivo: uma base existente não tem `head:*`, o get devolve
    // undefined, e tudo degrada para o comportamento de antes.
    const src = corpo('lib/channelCache.ts');
    assert.ok(/const DB_VERSION = 1;/.test(src), 'a versão do IndexedDB subiu — upgrade arriscado');
  });

  it('a vitrine inclui os favoritos, não só os primeiros', async () => {
    // ⚠️ TESTE DE COMPORTAMENTO, e a versão anterior — que buscava
    // `listFavorites()` no texto — SOBREVIVEU à mutação que tirava os favoritos
    // da vitrine, porque a chamada continuava existindo em código morto.
    //
    // A Home tem TRÊS fileiras de canais, e favoritos/recentes são DERIVADAS por
    // filtro. Com só os primeiros elas nasceriam vazias e apareceriam depois,
    // empurrando a página — o salto que as alturas medidas de `RailSkeleton`
    // existem para evitar.
    // ⚠️ O `localStorage` é semeado ANTES do import: `lib/favorites.ts` carrega
    // a lista em escopo de módulo, então escrever depois não teria efeito.
    const store: Record<string, string> = {
      'tellio-favorites-v1': JSON.stringify(
        [{ source_id: 's1', channel_id: 'c90', name: 'Canal 90', logo: null }],
      ),
    };
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => { store[k] = v; },
      removeItem: (k: string) => { delete store[k]; },
    };
    const { montarHead } = await import('./headSelection');

    const todos: Channel[] = Array.from({ length: 100 }, (_, i) =>
      ({ tvg_id: `c${i}`, name: `Canal ${i}`, group: '' } as unknown as Channel));
    const head = montarHead(todos, 's1');
    assert.ok(head.length <= 48, `a vitrine tem ${head.length} canais — o teto sumiu`);
    assert.ok(
      head.some((c) => c.tvg_id === 'c90'),
      'um favorito fora dos 48 primeiros ficou de fora — sua fileira nasceria '
        + 'vazia e apareceria depois, empurrando a página',
    );
    assert.equal(head[0].tvg_id, 'c90', 'os favoritos não vêm primeiro — com o teto, podem não caber');
  });

});

describe('quem varre a lista inteira não é enganado', () => {
  it('`partial` existe como estado', () => {
    const src = corpo('../src/App.tsx');
    assert.ok(/'loading' \| 'partial' \| 'ready'/.test(src), 'não há vocabulário para "incompleta"');
  });

  it('a Home NÃO espera — ela mostra 24 por fileira', () => {
    // ⚠️ A FRONTEIRA. A Home é a única tela para quem a vitrine basta; é para
    // ela que a vitrine existe. Se ela passar a tratar `partial` como loading,
    // o ganho inteiro desaparece.
    // ⚠️ ÂNCORA POR CONTEÚDO, NÃO POR FATIA. A primeira versão cortava de
    // `<DiscoverScreen` até `<Tv` — e `<Tv` aparece ANTES no arquivo, num
    // import (`import { Tv } from './screens/Tv'`). A fatia saía vazia e o
    // teste ficava vermelho com o código certo. Este repositório já registra a
    // mesma armadilha de âncora ambígua três vezes.
    const src = corpo('../src/App.tsx');
    assert.ok(
      /sourceLoading=\{loadStatus === 'loading'\}\n\s+sourceId=/.test(src),
      'a Home passou a esperar a lista completa — a vitrine deixa de servir para algo',
    );
  });

  it('Tv, Search e You esperam', () => {
    // Uma lista de 48 os engana em SILÊNCIO: a Tv mostraria ~4 gêneros em vez
    // de ~12, e a Search diria "Nenhum resultado" e pararia lá. Pior que lento.
    const src = corpo('../src/App.tsx');
    const n = (src.match(/loadStatus === 'loading' \|\| loadStatus === 'partial'/g) ?? []).length;
    assert.ok(n >= 3, `só ${n} tela(s) esperam a lista completa — esperadas Tv, Search e You`);
  });

  it('o "Nenhum resultado" da Search não mente', () => {
    const src = corpo('screens/SearchScreen.tsx');
    assert.ok(
      /const searching = vodLoading \|\| programsLoading \|\| channelsPending;/.test(src),
      'a Search reporta vazio antes de ter a lista — o comentário do arquivo já '
        + 'dizia que "channels are synchronous", e deixou de ser verdade',
    );
  });

  it('o foco da You não congela numa lista que vai crescer', () => {
    // ⚠️ Este gate decide ONDE o foco pousa, e `didInitialFocus` CONGELA a
    // escolha. Com a vitrine, `channels.length > 0` fica true cedo e as fileiras
    // podem ainda não ter os 4 itens que as fazem aparecer.
    const src = corpo('screens/You.tsx');
    assert.ok(
      /const channelsSettled = \(!sourceId \|\| channels\.length > 0\) && !channelsPending;/.test(src),
      'o gate de foco da You dispara com a lista parcial',
    );
  });
});

describe('o que NÃO pode quebrar', () => {
  it('uma base antiga, sem vitrine, continua funcionando', () => {
    // ⚠️ O `head:*` não existe numa base já instalada. O get devolve undefined,
    // `loadAllHeads` devolve vazio, e o App pula o estágio 1 — exatamente o
    // comportamento de antes.
    const src = corpo('../src/App.tsx');
    assert.ok(/if \(head\.length\) \{/.test(src), 'uma vitrine vazia não é tratada — a Home pintaria em branco');
  });

  it('a lista completa continua chegando e reconciliando', () => {
    const src = corpo('../src/App.tsx');
    assert.ok(/const todos = await loadChannels\(fonte\);/.test(src), 'o estágio 2 sumiu');
    assert.ok(/setChannels\(\(shown\) => reconcileChannels\(shown, cs\)\)/.test(src),
      'a lista completa voltou a substituir a tela em vez de se fundir nela');
  });
});
