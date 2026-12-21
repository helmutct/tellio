/**
 * Cada tecla media a geometria de TODOS os focáveis da tela.
 *
 * O DEFEITO
 * =========
 * O app nunca usou `FocusContext.Provider` — zero ocorrências no `src/` inteiro.
 * Sem ele, o binding React resolve `parentFocusKey` para o default do contexto,
 * que é `ROOT_FOCUS_KEY` (`norigin-spatial-navigation-react`:
 * `createContext(ROOT_FOCUS_KEY)`). **Todo card, chip e botão do app vira irmão
 * de todo o resto.**
 *
 * E o `smartNavigate` do core mede os candidatos assim:
 *
 *     Object.values(this.focusableComponents)
 *       .filter(c => c.parentFocusKey === parentFocusKey   // ← TODOS, pois todos são ROOT
 *                 && c.focusable
 *                 && c.layoutUpdatedAt <= threshold)       // threshold = agora - 16 ms
 *       .map(c => this.updateLayout(c.focusKey))           // ← getBoundingClientRect() em CADA um
 *
 * Numa Home típica são centenas de focáveis (3 fileiras de canais + 10+ de
 * pôsteres + menu + chips). Cada `getBoundingClientRect()` força reflow
 * síncrono, e no Chromium ~69 de uma TV FHD de entrada isso é a assinatura do
 * "não está fluido" relatado.
 *
 * ⚠️ E O CACHE DE 16 ms NUNCA PROTEGE. `updateFocusable` faz
 * `component.layoutUpdatedAt = 0` ("Reset layout updated at to force a layout
 * update"), e ele roda sempre que a identidade dos handlers muda — o que é a
 * cada render, porque as fileiras passam lambdas inline em `onFocus`/`onEnter`.
 * Ver `focusHandlerStability.test.ts`.
 *
 * ⚠️ POR QUE A "JANELA DE MONTAGEM" NÃO RESOLVEU: os `memo` do React estão
 * corretos e evitam re-render dos cards — mas o custo vive no cache de layout
 * do NORIGIN, que é um mecanismo diferente e invisível no React DevTools
 * Profiler. Otimizar o React não toca nele.
 *
 * A CORREÇÃO é a que a própria biblioteca prescreve: agrupar cada fileira num
 * contêiner focável e embrulhar os filhos em `<FocusContext.Provider>`. Aí o
 * filtro acima passa a devolver só os irmãos DAQUELA fileira.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { corpo } from '../lib/testSource';

/** As fileiras que agrupam muitos focáveis — as que causam o custo. */
const CONTEINERES = ['ui/Rail.tsx', 'ui/PosterRail.tsx'];

describe('cada fileira é um contêiner de foco', () => {
  for (const arquivo of CONTEINERES) {
    it(`${arquivo} embrulha seus cards num FocusContext.Provider`, () => {
      const src = corpo(arquivo);
      assert.ok(
        src.includes('FocusContext.Provider'),
        `${arquivo} não agrupa seus focáveis — todos ficam irmãos sob `
          + 'ROOT_FOCUS_KEY e CADA TECLA mede getBoundingClientRect() de todos '
          + 'os focáveis da tela (centenas), não só dos vizinhos desta fileira',
      );
    });

    it(`${arquivo} registra o contêiner com useFocusable`, () => {
      // O Provider sozinho não basta: o valor que ele fornece precisa ser a
      // `focusKey` de um focável REGISTRADO, senão `getNextFocusKey` sobe para
      // um pai que não existe no registro e a navegação entre fileiras quebra.
      const src = corpo(arquivo);
      assert.ok(
        src.includes('useFocusable'),
        `${arquivo} tem Provider mas não registra o contêiner — o pai citado `
          + 'pelos filhos não existiria no registro da Norigin',
      );
    });
  }
});

describe('o que NÃO pode quebrar', () => {
  it('o menu lateral continua alcançável por data-edge', () => {
    // ⚠️ O RISCO PRINCIPAL de agrupar: sair de uma fileira passa a subir ao
    // pai. Verificado antes de implementar — `useNavDrawer` lê `data-edge` do
    // elemento focado NO DOM (document.activeElement), um caminho independente
    // da árvore da Norigin. Este teste prende essa independência.
    const src = corpo('lib/useNavDrawer.ts');
    assert.ok(
      src.includes('data-edge'),
      'useNavDrawer deixou de usar data-edge — se ele passar a depender da '
        + 'árvore de foco, agrupar as fileiras torna o menu inalcançável',
    );
  });

  it('as fileiras continuam sem janelar por foco', () => {
    // A correção anterior (revertida) não pode voltar junto com esta.
    for (const arquivo of CONTEINERES) {
      assert.ok(!corpo(arquivo).includes('inRailWindow'), `${arquivo} voltou a janelar por foco`);
    }
  });
});
