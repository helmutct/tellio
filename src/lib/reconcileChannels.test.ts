/**
 * "E se algo chegar diferente?" — a pergunta do fundador, respondida por teste.
 *
 * A Home vai renderizar com um subconjunto do cache e receber a lista completa
 * depois. Estes testes prendem o que acontece quando as duas discordam.
 *
 * Os números que decidiram o desenho, dos logs de 14 dias da fonte real:
 * a lista mudou UMA vez em 18 ciclos de refresh, e foram 56 canais de 2284 —
 * **~0,6 canal entre os 24 visíveis, em ~5% das aberturas**.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { reconcileChannels } from './reconcileChannels';
import type { Channel } from './types';

const ch = (tvg: string, extra: Partial<Channel> = {}): Channel =>
  ({ tvg_id: tvg, name: `Canal ${tvg}`, ...extra } as Channel);

describe('o que já está na tela não se move', () => {
  it('o card sob `ch-0-0` não muda de identidade', () => {
    // ⚠️ ESTA É A PROPRIEDADE DE QUE O FOCO DEPENDE, e é por isso que ela está
    // escrita nestes termos e não como "preserva ordem". O foco inicial pousa em
    // `ch-0-0` quando não há esportes/filmes; se o índice 0 trocar de canal
    // entre o cache e o servidor, o cursor fica sobre outra coisa sem que
    // ninguém tenha apertado nada.
    const shown = [ch('a'), ch('b')];
    const fresh = [ch('z'), ch('y'), ch('a'), ch('b')];   // servidor reordenou
    const out = reconcileChannels(shown, fresh);
    assert.equal(out[0].tvg_id, 'a', 'o card do índice 0 trocou de canal');
    assert.equal(out[1].tvg_id, 'b');
  });

  it('um canal presente nos dois mantém seu índice E ganha os dados novos', () => {
    // A posição é da tela; o CONTEÚDO é do servidor. É isso que faz a lista
    // ficar correta sem se mexer: um canal que morreu (`health`) ou mudou de URL
    // é atualizado no lugar.
    const shown = [ch('a', { logo: 'velho' }), ch('b')];
    const fresh = [ch('b'), ch('a', { logo: 'novo', group: 'g' })];
    const out = reconcileChannels(shown, fresh);
    assert.equal(out[0].tvg_id, 'a', 'a posição veio do servidor, não da tela');
    assert.equal(out[0].logo, 'novo', 'os dados NÃO foram atualizados');
    assert.equal(out[0].group, 'g');
  });

  it('um canal novo entra no FIM, nunca no meio', () => {
    // ⚠️ Intercalar na posição 3 mudaria a identidade de todos os cards
    // seguintes — e a `focusKey` é `ch-${row}-${índice}`.
    const out = reconcileChannels([ch('a'), ch('b')], [ch('a'), ch('novo'), ch('b')]);
    assert.deepEqual(out.map((c) => c.tvg_id), ['a', 'b', 'novo']);
  });

  it('um canal que sumiu do servidor FICA, e não desloca ninguém', () => {
    // ⚠️ Removê-lo faz o card seguinte herdar sua `focusKey` com o foco em cima,
    // e a Norigin dispara AUTO_RESTORE_FOCUS_DELAY (300ms) para o card mais à
    // esquerda. É o ciclo de flicker que `ui/Rail.tsx` documenta.
    // Medido: isso aconteceria com ~0,6 card em ~5% das aberturas.
    const out = reconcileChannels([ch('a'), ch('sumiu'), ch('b')], [ch('a'), ch('b')]);
    assert.deepEqual(out.map((c) => c.tvg_id), ['a', 'sumiu', 'b'],
      'um canal removido deslocou os índices dos vizinhos');
  });
});

describe('a fase 1 não muda nada em produção', () => {
  it('sem nada na tela, devolve a lista fresca INTACTA', () => {
    // ⚠️ ESTE TESTE É O PONTO DA FASE 1. Enquanto o cache de vitrine não
    // existir, `shown` é sempre vazio — então esta função é um no-op observável,
    // e isso é provado, não presumido. É o que permite introduzi-la sozinha.
    const fresh = [ch('a'), ch('b'), ch('c')];
    assert.equal(reconcileChannels([], fresh), fresh, 'devolveu uma cópia, não o próprio array');
  });
});

describe('o que NÃO pode quebrar', () => {
  it('é idempotente', () => {
    // O estágio 2 pode, em teoria, rodar duas vezes (um retry). A segunda
    // passada não pode reordenar o que a primeira estabeleceu.
    const shown = [ch('a'), ch('b')];
    const fresh = [ch('c'), ch('a'), ch('b')];
    const uma = reconcileChannels(shown, fresh);
    const duas = reconcileChannels(uma, fresh);
    assert.deepEqual(duas.map((c) => c.tvg_id), uma.map((c) => c.tvg_id));
  });

  it('não duplica um canal que aparece nos dois', () => {
    const out = reconcileChannels([ch('a')], [ch('a'), ch('b')]);
    assert.equal(out.filter((c) => c.tvg_id === 'a').length, 1);
  });

  it('sobrevive a canais sem chave', () => {
    // `channelKeyOf` é `tvg_id || name`. Um canal sem os dois não é endereçável
    // — indexá-lo sob '' faria qualquer lookup malformado achá-lo.
    const semChave = { name: '' } as Channel;
    const out = reconcileChannels([semChave], [ch('a')]);
    assert.deepEqual(out.map((c) => c.tvg_id), ['a'], 'um canal sem chave entrou na saída');
  });

  it('a lista fresca vazia não apaga a tela', () => {
    // ⚠️ Uma resposta vazia do servidor (falha silenciosa, fonte em manutenção)
    // não pode esvaziar uma Home que já tem conteúdo. `cacheRegistry.ts` já
    // declara a invariante: um cache pode REORDENAR, PULAR ou MARCAR — nunca
    // tornar o conteúdo indisponível.
    const shown = [ch('a'), ch('b')];
    assert.deepEqual(reconcileChannels(shown, []).map((c) => c.tvg_id), ['a', 'b']);
  });
});
