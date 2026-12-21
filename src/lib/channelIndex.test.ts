/**
 * Busca linear sobre 2.207 canais, dentro de um laço.
 *
 * MEDIDO no IndexedDB de produção: a fonte do fundador tem **2.207 canais**. A
 * fileira "Recentes" da Home e da You faziam um `channels.find(...)` DENTRO de
 * um `map` sobre até 20 recentes — **~44.000 comparações**, cada uma alocando
 * duas strings pelo `channelKeyOf` dos dois lados. No mount da Home, e de novo a
 * cada mudança de `channels`/`showAdult`, numa CPU armv7.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildChannelIndex } from './channelIndex';
import { corpo } from './testSource';
import type { Channel } from './types';

const ch = (o: Partial<Channel>): Channel => ({ name: '', url: '', ...o } as Channel);

describe('o índice responde igual ao `find` que substitui', () => {
  it('acha por tvg_id e por nome', () => {
    // `channelKeyOf` é `tvg_id || name` — o índice PRECISA usar a mesma regra,
    // senão diverge em silêncio (canais que simplesmente não aparecem).
    const i = buildChannelIndex([ch({ tvg_id: 'a', name: 'Canal A' }), ch({ name: 'Só Nome' })]);
    assert.equal(i.get('a')?.name, 'Canal A', 'não achou por tvg_id');
    assert.equal(i.get('Só Nome')?.name, 'Só Nome', 'não achou por nome quando falta tvg_id');
  });

  it('o PRIMEIRO vence, como no `find`', () => {
    // ⚠️ `Map.set` sobrescreve. Sem a guarda, dois canais de mesma chave fariam
    // o índice devolver o ÚLTIMO enquanto o `find` devolvia o PRIMEIRO — uma
    // troca de comportamento invisível.
    const i = buildChannelIndex([ch({ tvg_id: 'x', name: 'primeiro' }), ch({ tvg_id: 'x', name: 'segundo' })]);
    assert.equal(i.get('x')?.name, 'primeiro', 'o índice passou a devolver o último, não o primeiro');
  });

  it('ignora chave vazia', () => {
    // Um canal sem tvg_id E sem nome não é buscável — indexá-lo sob '' faria
    // qualquer lookup malformado devolver esse canal.
    assert.equal(buildChannelIndex([ch({})]).size, 0);
  });

  it('devolve o mesmo objeto, não uma cópia', () => {
    // Os chamadores comparam identidade e leem `url`/`source_id` para tocar.
    const c = ch({ tvg_id: 'a', name: 'A' });
    assert.equal(buildChannelIndex([c]).get('a'), c);
  });
});

describe('nenhuma tela voltou à busca linear', () => {
  for (const arquivo of ['screens/DiscoverScreen.tsx', 'screens/You.tsx']) {
    it(`${arquivo} usa o índice nas fileiras`, () => {
      // ⚠️ ASSERÇÃO SOBRE O PADRÃO CARO, não sobre o nome do helper: o que não
      // pode voltar é `channels.find` com `channelKeyOf` — a forma quadrática.
      const src = corpo(arquivo);
      assert.ok(
        !/channels\.find\(\(c\) => channelKeyOf\(c\)/.test(src),
        `${arquivo} voltou à busca linear com channelKeyOf — ~44.000 comparações `
          + 'no mount, com 2.207 canais',
      );
      assert.ok(/buildChannelIndex\(channels\)/.test(src), `${arquivo} não constrói o índice`);
      assert.ok(/\[channels\]\)/.test(src), 'o índice não é memoizado por `channels` — reconstrói a cada render');
    });
  }
});
