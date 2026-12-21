/**
 * O scroll que reposiciona a fileira era ANIMADO — lento e com flicker.
 *
 * O RELATO
 * ========
 * *"quando eu clico a direita o conteúdo arreda pra esquerda pra manter a
 * posição, isso está lento e com flickering."*
 *
 * Ou seja: não é a mudança de foco em si — é o REPOSICIONAMENTO da fileira que
 * vem logo depois.
 *
 * O DEFEITO
 * =========
 * `Rail.tsx` reposicionava com `el.scrollTo({ left, behavior: 'smooth' })`.
 * Três consequências, todas ruins numa TV FHD de entrada com Chromium ~69:
 *
 *  1. **A animação roda na THREAD PRINCIPAL.** O smooth scroll programático do
 *     Chromium não é compositado — ele interpola em JS/main. É a mesma thread
 *     que está processando a tecla, o re-render do React e a medição de layout
 *     da Norigin. Todos competem, e o resultado é o arrastar lento.
 *
 *  2. **Cada frame da animação dispara `onScroll`.** Uma animação de ~300-500 ms
 *     emite dezenas de eventos, e cada um faz `clearTimeout` + `setTimeout` do
 *     settle de 120 ms — trabalho puro por frame, para um resultado que só
 *     interessa quando o usuário rola com o dedo/trackpad.
 *
 *  3. **Teclas seguidas INTERROMPEM a animação anterior.** Segurando a direita a
 *     ~10 teclas/s, um novo `scrollTo` começa a cada 100 ms e cancela o
 *     anterior no meio. A fileira nunca chega ao destino: ela "persegue" o foco
 *     sempre atrasada — exatamente o flicker relatado.
 *
 * ⚠️ POR QUE `'auto'` (INSTANTÂNEO) É MELHOR, E NÃO PIOR: o card focado já
 * cresce com `transform: scale` no compositor, e ESSE é o feedback de movimento
 * que o olho lê. O reposicionamento instantâneo da fileira acompanha a tecla em
 * vez de correr atrás dela. É o que apps de TV nativos fazem — a percepção de
 * fluidez vem de responder na hora, não de animar.
 *
 * ⚠️ ISTO NÃO AFETA O SCROLL COM O DEDO/TRACKPAD, que continua sendo nativo e
 * compositado (`overflow-x: auto`). O que muda é só o reposicionamento
 * PROGRAMÁTICO disparado por foco de teclado/controle.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { corpo } from '../lib/testSource';

const FILEIRAS = ['ui/Rail.tsx', 'ui/PosterRail.tsx'];

describe('o reposicionamento por controle é instantâneo', () => {
  for (const arquivo of FILEIRAS) {
    it(`${arquivo} não anima o scroll dirigido por foco`, () => {
      const src = corpo(arquivo);
      assert.ok(
        !src.includes("behavior: 'smooth'"),
        `${arquivo} anima o reposicionamento. No Chromium ~69 essa animação roda `
          + 'na thread principal (competindo com a tecla e o re-render), emite '
          + 'onScroll por frame, e é CANCELADA pela tecla seguinte — a fileira '
          + 'persegue o foco sem alcançar. É o "lento e com flickering".',
      );
    });
  }
});

describe('o que NÃO pode quebrar', () => {
  it('a fileira ainda acompanha o foco', () => {
    // ⚠️ A INTENÇÃO, NÃO A IMPLEMENTAÇÃO. Uma versão anterior deste teste exigia
    // literalmente as strings `scrollTo(` e `overflowX: 'auto'` — cristalizou o
    // COMO em vez do QUÊ, e passou a barrar a correção certa. O que precisa ser
    // verdade é só isto: um card focado fora da área visível tem de ser trazido
    // para a tela, por scroll ou por transform.
    for (const arquivo of FILEIRAS) {
      const src = corpo(arquivo);
      const acompanha = src.includes('scrollTo(') || src.includes('translateX(');
      assert.ok(acompanha, `${arquivo} deixou de acompanhar o foco`);
    }
  });

  it('o movimento da fileira é compositado', () => {
    // ⚠️ A REGRA DE VERDADE, e ela vem da política do próprio app
    // (global.css: "Every animation here uses ONLY transform + opacity
    // (compositor thread)"). Numa TV Tizen 5.5 / Chromium ~69 essa é a única
    // forma de animar sem disputar a thread principal com a tecla, o re-render
    // e a medição de layout.
    //
    // `translateX` + `transition: transform` satisfaz; `scrollTo(smooth)` não —
    // o smooth programático interpola na main thread. E é por isso que a
    // LiveRail (ui/LiveCard.tsx), que sempre usou transform, desliza suave na
    // MESMA tela em que as outras fileiras saltavam.
    for (const arquivo of FILEIRAS) {
      const src = corpo(arquivo);
      assert.ok(
        src.includes('translateX(') && src.includes('transform'),
        `${arquivo} não move por transform — sem isso, ou a fileira salta `
          + '(robótico) ou anima na thread principal (lento e com flicker). '
          + 'Não há terceira opção no Chromium ~69.',
      );
      assert.ok(
        src.includes("willChange: 'transform'"),
        `${arquivo} não promove a camada — sem willChange o compositor pode `
          + 'não separar a fileira e a animação volta a repintar',
      );
    }
  });

  it('as fileiras continuam agrupando o foco', () => {
    for (const arquivo of FILEIRAS) {
      assert.ok(corpo(arquivo).includes('FocusContext.Provider'), `${arquivo} perdeu o agrupamento`);
    }
  });
});
