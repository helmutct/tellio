/**
 * A troca de LINHA era um corte seco.
 *
 * O PEDIDO
 * ========
 * *"agora ficou ótimo, quando eu mudo de linha, coloco pra cima e pra baixo tem
 * como adicionar uma animação pra suavizar a transição?"*
 *
 * `useRowWindowing` movia a página entre fileiras com
 * `scrollIntoView({ block: 'start', behavior: 'auto' })` — instantâneo. Depois
 * que a rolagem HORIZONTAL passou a deslizar (ui/Rail.tsx, por transform), o
 * corte seco da vertical ficou evidente por contraste.
 *
 * ⚠️ POR QUE AQUI `behavior: 'smooth'` É SEGURO, E NA HORIZONTAL NÃO ERA.
 * A objeção contra o smooth (ver ui/railScroll.test.ts) é que ele interpola na
 * THREAD PRINCIPAL, e que uma tecla nova CANCELA a animação anterior — então
 * segurando a direita a fileira perseguia o foco sem alcançar. Três diferenças
 * tornam a vertical um caso distinto:
 *
 *   1. **O ritmo é outro.** O usuário desce FILEIRA a fileira, não card a card;
 *      não há auto-repeat de 10 teclas/s empilhando animações canceladas.
 *   2. **Já é o padrão do app, e nunca incomodou.** `ui/guide/ChannelList.tsx`
 *      usa `scrollTo({ behavior: 'smooth' })` vertical desde sempre, na aba TV,
 *      e nunca foi relatado como lento — enquanto a horizontal foi.
 *   3. **`scrollIntoView` é a ÚNICA opção que honra `scroll-padding-top`.** Um
 *      `translateY` (a solução da horizontal) perderia isso, e o
 *      `scrollPaddingTop: 28` existe para um bug real: sem ele a fileira focada
 *      encosta no topo e seu título fica CLIPADO sob o billboard.
 *
 * Ou seja: a horizontal precisou de transform porque o transform é o único
 * caminho compositado; a vertical pode usar smooth porque o custo dele só
 * aparece sob repetição rápida, que aqui não existe.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { corpo } from './testSource';

/** Toda tela que troca de FILEIRA com o D-pad. ⚠️ `ui/FocusButton.tsx` fica
 *  FORA de propósito: ele rola por CARD (chips), o caminho que sofre
 *  auto-repeat rápido — exatamente onde o smooth é nocivo. A distinção é
 *  linha (lenta, uma por tecla) vs item (rápida, repetida). */
const TELAS_DE_LINHA = [
  'lib/useRowWindowing.ts',
  'screens/VodScreen.tsx',
  'screens/TitleScreen.tsx',
  'screens/ActorScreen.tsx',
];

describe('a troca de linha é suavizada', () => {
  for (const arquivo of TELAS_DE_LINHA) {
    it(`${arquivo} anima o scroll entre fileiras`, () => {
      const src = corpo(arquivo);
      // Cada `scrollIntoView` que reposiciona uma FILEIRA precisa de behavior:
      // sem ele o default é 'auto' — corte seco. Foi assim que quatro telas
      // ficaram inconsistentes entre si sem ninguém notar.
      // ⚠️ SÓ AS CHAMADAS DIRIGIDAS PELO FOCO. `TitleScreen.tsx:214` faz um
      // `scrollIntoView` dentro de um `setTimeout(160)` que NÃO é troca de
      // linha: é uma correção de layout que reafirma a posição depois que a
      // página assenta (as fileiras relacionadas ainda estão calculando o
      // offset quando o foco chega). Animar aquilo produziria um deslize
      // fantasma 160 ms DEPOIS da tecla — pior que o corte seco.
      const linhas = src.split('\n').filter((l) => l.includes('scrollIntoView({'));
      const doFoco = linhas.filter((l) => !l.includes('setTimeout('));
      assert.ok(doFoco.length > 0, `${arquivo} não reposiciona fileira nenhuma`);
      const secas = doFoco.filter((c) => !c.includes('behavior'));
      assert.deepEqual(
        secas, [],
        `${arquivo} tem troca de fileira sem animação — corte seco, e o `
          + 'contraste com a rolagem horizontal (que desliza) fica evidente',
      );
    });
  }

  it('a troca de linha é smooth — não instantânea', () => {
    // ⚠️ ESTA ASSERÇÃO ERA CEGA. Ela dizia `!includes("behavior: 'auto'")`, e
    // eu troquei a chamada por um ternário
    // (`behavior: motivo === 'foco' ? 'smooth' : 'auto'`) — a string literal
    // deixou de existir, o teste passou, e ele NÃO estava verificando nada
    // sobre a troca de fileira. Um teste que proíbe um TEXTO morre no dia em
    // que o texto muda de forma sem mudar de sentido.
    //
    // O certo é afirmar o que a troca de fileira PRECISA ser (smooth), não o
    // que ela não pode conter. `'auto'` é legítimo no arquivo — é o que a
    // re-âncora de layout usa, deliberadamente (ver o comentário do hook).
    for (const arquivo of TELAS_DE_LINHA) {
      const doFoco = corpo(arquivo).split('\n')
        .filter((l) => l.includes('scrollIntoView({') && !l.includes('setTimeout('));
      const semSuave = doFoco.filter((l) => !l.includes("'smooth'"));
      assert.deepEqual(semSuave, [], `${arquivo} tem troca de fileira sem 'smooth'`);
    }
  });
});

describe('o scroll segue o ELEMENTO, não um índice', () => {
  /**
   * ⚠️ O DEFEITO: *"a tela mostra em um lugar, mas o cursor em outro, fica
   * completamente confuso quando abre"*.
   *
   * O efeito dependia só de `[focusedRow]` — um ÍNDICE. A posição em pixels da
   * fileira focada muda o tempo todo durante a carga SEM o índice mudar (uma
   * seção acima monta, um esqueleto vira conteúdo de outra altura, uma fileira
   * vazia some). Nada re-disparava o scroll: o `scrollTop` congelava enquanto o
   * conteúdo deslizava por baixo.
   *
   * Medido na Home de produção: a página vai a 7.278px, e só a seção de filmes
   * insere +4.437px ACIMA de tudo que vem depois.
   */
  const HOOK = 'lib/useRowWindowing.ts';

  it('re-ancora quando o layout se move', () => {
    const src = corpo(HOOK);
    assert.ok(/new ResizeObserver/.test(src), 'nada observa a mudança de layout — o scroll fica congelado');
    assert.ok(/ro\.observe\(el\)/.test(src), 'não observa a própria fileira focada (esqueleto → conteúdo real)');
    assert.ok(/ro\.observe\(pai\)/.test(src), 'não observa o contêiner — uma seção acima que monta desloca tudo');
  });

  it('os três gatilhos usam a MESMA função', () => {
    // ⚠️ Duas cópias divergem — e a guarda `isPointerDriven()` vive DENTRO dela
    // justamente para não poder ser esquecida num dos caminhos.
    const src = corpo(HOOK);
    assert.ok(/const scrollToFocused = useCallback/.test(src), 'a chamada não foi extraída');
    assert.ok(
      /scrollToFocused = useCallback\([\s\S]{0,120}isPointerDriven\(\)/.test(src),
      'a guarda de ponteiro saiu de dentro da função compartilhada',
    );
    assert.ok(/scrollToFocused\('foco'\)/.test(src) && /scrollToFocused\('layout'\)/.test(src),
      'um dos dois motivos sumiu');
  });

  it('não vira loop', () => {
    // `scrollIntoView` dispara `scroll`, que pode disparar o ResizeObserver, que
    // chamaria `scrollIntoView` de novo. Duas defesas: coalescer num frame, e
    // não rolar se já estamos na posição.
    const src = corpo(HOOK);
    assert.ok(/requestAnimationFrame\(\(\) => scrollToFocused\('layout'\)\)/.test(src),
      'a re-âncora não é coalescida — o ResizeObserver dispara em rajada na carga');
    assert.ok(/Math\.abs\(alvo\) <= TOLERANCIA_PX/.test(src),
      'rola mesmo já estando na posição — realimenta o próprio observer');
  });

  it('a re-âncora NÃO é animada', () => {
    // ⚠️ A DIFERENÇA É DELIBERADA: o usuário não pediu esse movimento. Animar
    // uma correção que ele não pediu é o "deslize fantasma" que este mesmo
    // arquivo já rejeita para o setTimeout do TitleScreen.
    const src = corpo(HOOK);
    assert.ok(
      /motivo === 'foco' \? 'smooth' : 'auto'/.test(src),
      'a correção de layout ficou animada (ou o foco deixou de ser suave)',
    );
  });
});

describe('o que NÃO pode quebrar', () => {
  it("continua usando block:'start'", () => {
    // ⚠️ TRÊS ALTERNATIVAS JÁ FORAM DESCARTADAS AQUI, cada uma por um bug real
    // documentado no arquivo: 'nearest' NO-OPA no Chromium ~69 dentro de um
    // container absoluto; 'center' IGNORA `scroll-padding-top` e clipa o título
    // da fileira sob o billboard ("o topo dos filmes está cortado"). Só 'start'
    // rola de forma confiável E respeita o padding.
    const src = corpo('lib/useRowWindowing.ts');
    assert.ok(src.includes("block: 'start'"), "block:'start' foi trocado — ver os bugs no comentário do arquivo");
  });

  it('continua ignorando foco vindo do mouse', () => {
    // Passar o cursor sobre uma fileira já visível não pode arrancar a página —
    // e agora que o movimento é ANIMADO, um yank acidental é ainda mais visível.
    //
    // ⚠️ A ASSERÇÃO É SOBRE A GUARDA EXECUTÁVEL, não sobre a menção. Uma versão
    // anterior buscava a string `isPointerDriven` no arquivo inteiro e SOBREVIVEU
    // à mutação que deletou a linha `if (isPointerDriven()) return;` — porque o
    // comentário logo acima cita o mesmo nome. Mesma armadilha que este
    // repositório já registra em vários testes.
    const src = corpo('lib/useRowWindowing.ts');
    assert.ok(
      src.includes('if (isPointerDriven()) return;'),
      'a guarda contra foco vindo do mouse sumiu — passar o cursor sobre uma '
        + 'fileira visível passa a arrancar a página, agora com animação',
    );
  });

  it('o scroll-padding que evita o clipe continua existindo', () => {
    // A razão de `scrollIntoView` (e não transform) ser a ferramenta certa aqui.
    const src = corpo('screens/DiscoverScreen.tsx');
    assert.ok(
      src.includes('scrollPaddingTop'),
      'sem scroll-padding-top a fileira focada encosta no topo e seu título fica '
        + 'clipado sob o billboard',
    );
  });
});
