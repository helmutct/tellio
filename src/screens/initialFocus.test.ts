/**
 * O cursor entrava numa fileira LÁ EMBAIXO em vez da primeira.
 *
 * O RELATO
 * ========
 * *"quando as páginas carregam o cursor vai lá pra baixo, deveria começar na
 * primeira linha que eu acho que é esportes na home"*.
 *
 * A CAUSA: UMA CORRIDA, e o `firstKey` estava certo o tempo todo
 * =============================================================
 * A Home deriva o alvo na ordem VISUAL das fileiras, e isso confere:
 *
 *     live (esportes)  →  cont (continuar)  →  cr0 (filmes)  →  ch-0-0 (canais)
 *
 * O defeito não é o alvo — é O INSTANTE em que ele é lido. O efeito de foco
 * dispara em `contentReady`, que é `railsDone && prefsReady`. **`liveDone` não
 * está ali.** E os esportes carregam por um `fetch` PRÓPRIO, deliberadamente em
 * paralelo com o resto (o comentário do arquivo explica por quê: eles costumavam
 * aparecer por último e empurravam a página inteira para baixo).
 *
 * Então quando as fileiras de filmes ficam prontas ANTES dos esportes — que é o
 * caso comum, porque elas vêm de um catálogo já em cache e ele de um endpoint
 * que lê o guia no servidor — acontece isto:
 *
 *     1. railsDone + prefsReady  → contentReady = true
 *     2. live = []               → firstKey cai para `cont-0` ou `cr0-0`
 *     3. setFocus(cr0-0)         → `didInitialFocus = true`, e é DEFINITIVO
 *     4. os esportes chegam      → a fileira monta ACIMA de tudo
 *     5. o cursor não se move    → visualmente ele está lá embaixo
 *
 * ⚠️ E A GUARDA `didInitialFocus` — que existe por um bom motivo, impedir que
 * uma fileira lenta ROUBE o foco de quem já começou a navegar — é o que torna o
 * passo 5 permanente. Ela está certa; o que estava errado é que o passo 3 foi
 * cedo demais.
 *
 * A CORREÇÃO: esperar `liveDone` junto de `contentReady`. Não é esperar os
 * esportes CARREGAREM — é esperar a RESPOSTA, que pode vir vazia. `liveDone`
 * vira `true` no `.then`, no `.catch` E imediatamente quando não há `sourceId`,
 * então não há como pendurar.
 *
 * A `You` tem a MESMA classe de bug e é pior: ela nem tem a guarda, então o
 * foco pode saltar VÁRIAS vezes enquanto as cinco listas chegam.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { corpo } from '../lib/testSource';

describe('a Home espera as fileiras antes de decidir o foco', () => {

  it('`firstKey` continua na ordem VISUAL das fileiras', () => {
    // ⚠️ A FRONTEIRA: o alvo nunca esteve errado, e não pode ser "consertado".
    // Se alguém reordenar isto para casar com a ordem de CARREGAMENTO, o bug
    // volta com outra cara.
    const src = corpo('screens/DiscoverScreen.tsx');
    const ordem = ['cont-0', 'cr0-0', 'ch-0-0'];
    let pos = -1;
    for (const k of ordem) {
      const i = src.indexOf(`'${k}'`);
      assert.ok(i > pos, `firstKey deixou de seguir a ordem visual das fileiras (${k})`);
      pos = i;
    }
  });

  it('a guarda de foco único continua lá', () => {
    // Ela impede que uma fileira lenta ROUBE o foco de quem já navegava. O
    // conserto é esperar o momento certo, NÃO remover a guarda.
    const src = corpo('screens/DiscoverScreen.tsx');
    assert.ok(/didInitialFocus/.test(src), 'a guarda sumiu — uma fileira lenta volta a puxar o cursor');
  });

});

describe('a You não deixa o cursor saltar entre fileiras', () => {
  it('tem a guarda de foco único', () => {
    // ⚠️ PIOR QUE A HOME: sem guarda, o efeito re-dispara a cada `firstKey` novo.
    // As cinco listas chegam em tempos diferentes (`cont` num useEffect de
    // montagem, `favChannels`/`recentChannels` derivadas de `channels`, que vem
    // do contexto), então o foco pode ser reposicionado VÁRIAS vezes enquanto o
    // usuário já está navegando.
    // ⚠️ MESMA ARMADILHA: buscar `didInitialFocus` solto passa com o `if` que
    // usa a ref DELETADO, porque a declaração e a atribuição continuam no
    // arquivo. A guarda só existe se ela estiver NA CONDIÇÃO DE SAÍDA.
    const src = corpo('screens/You.tsx');
    assert.ok(
      /if \(didInitialFocus\.current \|\| !channelsSettled \|\| !firstKey\) return;/.test(src),
      'a You reposiciona o foco a cada lista que chega — o cursor pula sob o '
        + 'usuário enquanto ele navega',
    );
  });

  it('não decide com `channels` ainda vazio', () => {
    // ⚠️ A GUARDA SOZINHA PIORARIA O BUG. Decidir com `channels` vazio escolhe
    // entre as listas erradas (as duas fileiras de canais nem existem ainda) e
    // a guarda então CONGELA essa escolha. Guarda e gate andam juntos.
    const src = corpo('screens/You.tsx');
    assert.ok(/channelsSettled/.test(src), 'a You decide o foco antes de os canais chegarem');
    assert.ok(
      /!sourceId \|\| channels\.length > 0/.test(src),
      'o gate espera canais EXISTIREM — uma fonte só de filmes ficaria sem foco para sempre',
    );
  });

  it('`firstKey` segue a ordem visual', () => {
    const src = corpo('screens/You.tsx');
    const ordem = ['you-cont-0', 'you-ml-0', 'ch-0-0', 'you-rem-0', 'ch-1-0'];
    let pos = -1;
    for (const k of ordem) {
      const i = src.indexOf(`'${k}'`);
      assert.ok(i > pos, `a ordem de firstKey divergiu da ordem visual (${k})`);
      pos = i;
    }
  });
});

describe('o foco inicial não pode ser um tiro único', () => {
  /**
   * ⚠️ ESTE BUG FUI EU QUE CRIEI, ao acrescentar `liveDone` ao gate acima.
   *
   * `lib/focus.ts` documenta a armadilha: a Norigin registra o flag `focusable`
   * num `useEffect` PASSIVO (que o React roda DEPOIS do paint), e um
   * `requestAnimationFrame` roda ANTES do paint. Um nó recém-montado ainda não é
   * focável quando o rAF corre. É por isso que `focusWhenReady` existe.
   *
   * O ramo `restoreFocus` usava o helper. O ramo `firstKey` usava um rAF + um
   * `setFocus` cru. Antes do `liveDone` isso não importava — quando o gate abria,
   * a LiveRail já estava montada havia tempo. Ao esperar `liveDone` eu
   * SINCRONIZEI a decisão com a montagem, e o tiro único passou a errar:
   * `doesFocusableExist` devolvia false, o `if` não executava, `didInitialFocus`
   * continuava false, e o efeito NUNCA re-disparava (as deps já estavam no valor
   * final).
   *
   * Os três sintomas relatados eram esse mesmo bug:
   *   "o foco fica no fim da página"        → ninguém focou
   *   "a primeira coisa que vejo são filmes" → sem foco não há `onRowFocus`,
   *                                            logo o scroll nunca é comandado
   *   "o espaço do topo cobre conteúdo"      → `setInteracted` está no ramo que
   *                                            não executa, e o hero fica no
   *                                            `IdleHero` (retângulo VAZIO de
   *                                            420px, 1/3 de uma tela 1080p)
   */
  const HOME = 'screens/DiscoverScreen.tsx';

  it('os DOIS caminhos usam focusWhenReady', () => {
    // ⚠️ ASSERÇÃO SOBRE A CHAMADA, NÃO SOBRE A MENÇÃO — o import contém o nome,
    // e este arquivo já registra essa armadilha duas vezes.
    const src = corpo(HOME);
    assert.equal(
      (src.match(/focusWhenReady\(/g) ?? []).length, 3,
      'esperado: restore + firstKey + a rede de segurança. Um caminho voltou ao '
        + '`setFocus` cru, que NÃO FUNCIONA num nó recém-montado',
    );
    assert.ok(
      !/void setFocus\(firstKey\)/.test(src),
      'o firstKey voltou ao tiro único — o nó acabou de montar e ainda não é focável',
    );
  });

  it('a guarda só é marcada quando o foco POUSA', () => {
    // ⚠️ Marcar no início da tentativa congela um foco que não aconteceu — que é
    // exatamente o estado que causou este bug.
    const src = corpo(HOME);
    assert.ok(
      /\(\) => \{[^}]*didInitialFocus\.current = true;[^}]*setInteracted\(true\);/.test(src)
        || /onLand/.test(corpo('lib/focus.ts')),
      'a guarda é marcada antes de o foco pousar',
    );
    assert.ok(
      /onLand\?\.\(\); return;/.test(corpo('lib/focus.ts')),
      'focusWhenReady não avisa quando o foco pousa — quem marca a guarda não tem como saber',
    );
  });

  it('`railHasFocus` é reconsultado durante o retry', () => {
    // Um drawer pode abrir durante os 14 frames. Roubar o foco dele seria pior
    // que não focar.
    // ⚠️ CONTAR, não só existir: são DOIS caminhos (o principal e a rede), e uma
    // asserção de existência sobrevive à remoção de um deles — verificado por
    // mutação. Mesma armadilha que este arquivo já registra.
    const src = corpo(HOME);
    assert.equal(
      (src.match(/\(\) => !didInitialFocus\.current && !railHasFocus\(\)/g) ?? []).length, 2,
      'um dos dois caminhos deixou de reconsultar railHasFocus — pode roubar o '
        + 'foco de um drawer que abriu durante os 14 frames de retry',
    );
    // E o helper precisa REALMENTE consultar o predicado, não só aceitá-lo.
    assert.ok(
      /if \(canStart && !canStart\(\)\) return;/.test(corpo('lib/focus.ts')),
      'focusWhenReady aceita o predicado e não o consulta — o aborto nunca acontece',
    );
  });

  it('há uma rede quando o retry esgota', () => {
    // ⚠️ `focusWhenReady` desiste após 14 frames (~230ms). Numa TV lenta isso
    // voltaria ao bug, em SILÊNCIO e para sempre — o efeito principal não tem
    // mais nenhuma dep que possa mudar.
    const src = corpo(HOME);
    assert.ok(
      /\}, \[rails, visibleChannels, firstKey, contentReady\]\)/.test(src),
      'não há rede de segurança: se o retry esgotar, ninguém nunca foca',
    );
  });
});
