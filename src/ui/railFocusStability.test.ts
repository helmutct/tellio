/**
 * Uma fileira NÃO pode desmontar itens em resposta a uma mudança de FOCO.
 *
 * O DEFEITO QUE ISTO PRENDE (introduzido e revertido em 2026-09-01)
 * =================================================================
 * Adicionei uma "janela de montagem" em `Rail.tsx` ancorada em `col` — a mesma
 * variável que o `onFocus` de cada card atualiza. Isso criou um ciclo:
 *
 *   1. `onFocus` do card 31   → `setCol(31)`
 *   2. re-render               → o card 6 sai da janela e DESMONTA
 *   3. `removeFocusable`       → se ele era `lastFocusedChildKey` do pai,
 *                                dispara `setFocusDebounced(parent)` com
 *                                `AUTO_RESTORE_FOCUS_DELAY` = 300 ms
 *   4. o pai resolve para      → `getChildClosestToOrigin` = o card mais à
 *                                ESQUERDA montado
 *   5. o salto de `col`        → `scrollTo({behavior:'smooth'})` → `onScroll`
 *                                → `setCol` + `setFocus` → volta ao passo 2
 *
 * Sintoma relatado pelo fundador: *"às vezes estou movendo para o lado e indo
 * pra frente e volta, é como um flicker e começa a dar erro"*.
 *
 * ⚠️ O PRECEDENTE CORRETO JÁ EXISTIA NO APP e eu não o segui.
 * `ui/guide/ChannelList.tsx` ancora sua janela em **`scrollTop`** — posição de
 * scroll real, rAF-throttled — e não no foco. Por isso nunca teve esse bug: a
 * montagem/desmontagem fica DESACOPLADA do evento de foco.
 *
 * ⚠️ E A JANELA NEM ERA NECESSÁRIA. Todos os call sites de `<Rail>` já cortam a
 * lista na origem (`.slice(0, 24)` / `(0, 40)` / `(0, 20)` em DiscoverScreen e
 * You). Os "286 cards" que motivaram a janela estão no ChannelList VERTICAL,
 * que já era virtualizado. Janelei o componente errado.
 *
 * A REGRA, então: se uma fileira um dia precisar de janela, ela tem de ser
 * ancorada em `scrollLeft` — nunca no índice de foco.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { corpo } from '../lib/testSource';

describe('as fileiras não desmontam itens ao mover o foco', () => {
  for (const arquivo of ['ui/Rail.tsx', 'ui/PosterRail.tsx']) {
    it(`${arquivo} renderiza todos os itens que recebe`, () => {
      const src = corpo(arquivo);
      assert.ok(
        !src.includes('inRailWindow'),
        `${arquivo} voltou a janelar por FOCO — cada tecla desmonta um item na `
          + 'borda, o auto-restore de 300 ms da Norigin joga o foco para o '
          + 'primeiro card montado, e o scroll suave realimenta o ciclo. É o '
          + 'flicker relatado. Se precisar de janela, ancore em `scrollLeft` '
          + '(ver ui/guide/ChannelList.tsx), nunca no índice de foco.',
      );
    });
  }

  it('ChannelList continua ancorando a janela no SCROLL, não no foco', () => {
    // ⚠️ A FRONTEIRA. Este teste não pode ser lido como "janelar é proibido":
    // o ChannelList janela CERTO e precisa continuar — é ele que segura os
    // 2.207 canais da lista vertical. O que se proíbe é a âncora no foco.
    const src = corpo('ui/guide/ChannelList.tsx');
    assert.ok(
      src.includes('scrollTop'),
      'ChannelList deixou de derivar sua janela do scroll — se ela passar a '
        + 'seguir o foco, herda exatamente o ciclo de flicker do Rail',
    );
    assert.ok(src.includes('slice('), 'ChannelList deixou de virtualizar — 2.207 canais montados');
  });
});
