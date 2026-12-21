/**
 * FASE 1 — a vitrine em localStorage é um CANDIDATO sendo medido, não a decisão.
 *
 * O IndexedDB custou 2001 ms na TV para ler 48 canais (601 abrir + 1400 ler), e
 * o custo é da transação, não do volume — 2207 objetos custam 590-3873 ms na
 * MESMA máquina. `localStorage` é leitura síncrona de string e custou 0,4 ms no
 * laptop, mas extrapolar do laptop já falhou por 28× nesta sessão. Estes testes
 * prendem as GUARDAS que tornam a medição segura de rodar em produção.
 */

import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { corpo } from './testSource';
import type { Channel } from './types';

function memoriaLocalStorage(): void {
  const m = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  };
}

function canal(i: number, extra: Partial<Channel> = {}): Channel {
  return { tvg_id: `c${i}`, name: `Canal ${i}`, ...extra } as Channel;
}

describe('a vitrine em localStorage', () => {
  beforeEach(() => memoriaLocalStorage());

  it('devolve o que gravou quando o stamp bate', async () => {
    const { gravarHeadLocal, lerHeadLocal } = await import('./headStore');
    gravarHeadLocal('src1', 'v1', [canal(1), canal(2)]);
    const lido = lerHeadLocal('src1', 'v1');
    assert.equal(lido?.length, 2);
    assert.equal(lido?.[0].tvg_id, 'c1');
  });

  it('devolve null com stamp diferente — nunca serve uma lista velha', async () => {
    const { gravarHeadLocal, lerHeadLocal } = await import('./headStore');
    gravarHeadLocal('src1', 'v1', [canal(1)]);
    assert.equal(lerHeadLocal('src1', 'v2'), null);
  });

  it('duas fontes não colidem', async () => {
    // A chave é por fonte. Uma chave única faria a segunda fonte sobrescrever a
    // primeira, e a Home abriria com os canais da fonte errada.
    const { gravarHeadLocal, lerHeadLocal } = await import('./headStore');
    gravarHeadLocal('src1', 'v1', [canal(1)]);
    gravarHeadLocal('src2', 'v1', [canal(9)]);
    assert.equal(lerHeadLocal('src1', 'v1')?.[0].tvg_id, 'c1');
    assert.equal(lerHeadLocal('src2', 'v1')?.[0].tvg_id, 'c9');
  });

  it('corta pelo TAMANHO SERIALIZADO, não por contagem', async () => {
    // ⚠️ O peso de um canal varia com `alt_urls`/`logo` — a fonte real tem
    // canais com URLs longas. Um teto por contagem passaria numa fonte de
    // canais magros e estouraria a quota noutra, que é overfitting da mesma
    // classe que o plano existe para evitar.
    const { gravarHeadLocal, lerHeadLocal } = await import('./headStore');
    const gordos = Array.from({ length: 48 }, (_, i) =>
      canal(i, { reservas: Array.from({ length: 40 }, (_, j) => `http://muito/longa/url/${i}/${j}/${'x'.repeat(200)}`) }));
    // 48 destes serializam a 437 KB, contra um teto de 120 KB.
    gravarHeadLocal('src1', 'v1', gordos);
    const lido = lerHeadLocal('src1', 'v1');
    // ⚠️ SEM `if (lido)`. A primeira versão deste teste envolvia as asserções
    // nesse guarda e SOBREVIVEU à mutação que desligava o corte: sem cortar,
    // nada é gravado, `lido` vira null, e o guarda pulava tudo. Um teste com
    // saída de escape aceita os dois desfechos e não mede nada.
    //
    // E o desfecho CERTO é gravar cortado, não descartar: uma vitrine com 12
    // canais ainda pinta a Home; nenhuma vitrine devolve a fonte ao caminho
    // lento de hoje, que é justamente o que a fase quer evitar.
    assert.ok(lido, 'canais gordos foram descartados em vez de cortados');
    assert.ok(lido.length < 48, 'a lista foi gravada inteira, acima do teto');
    assert.ok(JSON.stringify({ stamp: 'v1', canais: lido }).length <= 120 * 1024);
  });

  it('quota cheia NÃO quebra a abertura', async () => {
    // Toda escrita de cache neste app engole erro por desenho: quota cheia
    // degrada para o caminho de hoje (IndexedDB → rede), nunca derruba o boot.
    const { gravarHeadLocal } = await import('./headStore');
    (globalThis as { localStorage: { setItem: unknown } }).localStorage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    assert.doesNotThrow(() => gravarHeadLocal('src1', 'v1', [canal(1)]));
  });

  it('JSON corrompido devolve null em vez de estourar', async () => {
    const { lerHeadLocal } = await import('./headStore');
    globalThis.localStorage.setItem('tellio-head-v1:src1', '{isto não é json');
    assert.equal(lerHeadLocal('src1', 'v1'), null);
  });
});

describe('as guardas da Fase 1 na fonte', () => {
  it('o localStorage é lido antes do IndexedDB', () => {
    assert.ok(/lerHeadLocal\([^)]*\) \?\? await getCachedHead/.test(corpo('lib/sources.ts')));
  });

  it('toda lista carregada grava a vitrine', () => {
    assert.ok(/gravarHeadLocal\(s\.source_id, stamp, vitrine\)/.test(corpo('lib/sources.ts')));
  });





  it('a chave da vitrine está no registro, não é um literal', () => {
    // `cacheRegistry.ts` é a fonte da verdade; quatro lojas já usam literais e
    // essa dívida não cresce aqui.
    const store = corpo('lib/headStore.ts');
    assert.ok(/CACHE_KEYS\.headStore/.test(store), 'a chave é um literal solto');
    const reg = corpo('lib/cacheRegistry.ts');
    assert.ok(/headStore: 'tellio-head-v1'/.test(reg), 'a chave não está registrada');
  });

  it('clearAllCaches varre a vitrine POR PREFIXO', () => {
    // A vitrine é por fonte (`…head-v1:<id>`), então uma remoção por igualdade
    // não a alcança: sobreviveria a um "reset app data", e o registro de uma
    // fonte REMOVIDA consumiria quota para sempre.
    const reg = corpo('lib/cacheRegistry.ts');
    assert.ok(/SAFE_TO_CLEAR_PREFIXES/.test(reg), 'não há varredura por prefixo');
    assert.ok(/startsWith\(p\)/.test(reg), 'o prefixo não é comparado');
  });
});
