/**
 * 70% do bundle da TV era código que ela nunca executa.
 *
 * O RELATO: *"a página home ainda demora uns 5 segundos ou mais pra carregar,
 * pelo que você falou não é a api"*. Certo — a API já estava em 383 ms.
 *
 * MEDIDO construindo o bundle do Tizen nos dois sentidos:
 *
 *     COM `browserVideo` ... 2.030 KB  (gzip 620 KB)
 *     SEM `browserVideo` ....  619 KB  (gzip 194 KB)
 *
 * `browserVideo.ts` importa `hls.js` (530 KB) e `dashjs` (340 KB)
 * ESTATICAMENTE. E `createPlayer` verifica `hasTizenAvplay()` PRIMEIRO: num
 * painel Samsung o motor de browser nunca é construído. São 1.412 KB que a TV
 * baixa, parseia e compila para nada.
 *
 * ⚠️ E NO TIZEN ISSO CUSTA A CADA ABERTURA. `viteSingleFile` inlina tudo num
 * único `index.html` — obrigatório, porque um `<script src>` externo é buscado
 * com CORS e falha na origem opaca do widget. Sem arquivos separados não há
 * cache de módulo entre execuções: o Chromium ~69 recompila tudo toda vez.
 *
 * ⚠️ POR QUE NÃO UM `import()` DINÂMICO: `inlineDynamicImports: true` (que o
 * Tizen exige pelo mesmo motivo de CORS) dobra o import de volta no mesmo
 * arquivo. Adiaria a EXECUÇÃO, nunca a compilação. Só a substituição em tempo de
 * build tira o código do bundle.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { corpo } from '../lib/testSource';

describe('o bundle do Tizen não carrega o player de browser', () => {
  it('o config do Tizen substitui `browserVideo` pelo stub', () => {
    const cfg = corpo('../vite.config.ts');
    assert.ok(
      /'\.\/browserVideo':/.test(cfg),
      'o alias sumiu — `hls.js` + `dashjs` voltam ao bundle da TV (1.412 KB '
        + 'que ela parseia e compila a cada abertura, e nunca executa)',
    );
    assert.ok(/browserVideo\.tizen/.test(cfg), 'o alias não aponta para o stub');
  });

  it('USAR o stub lança, mas CONSTRUIR não', () => {
    // ⚠️ ESTA ASSERÇÃO JÁ ESTEVE INVERTIDA, e a versão anterior teria sido pior
    // que o bug: eu exigia um throw no CONSTRUTOR.
    //
    // `createPlayer()` roda em `App.tsx` num inicializador de `useState`, no
    // primeiro render — e o `PlayerErrorBoundary` cobre só a subárvore do
    // player, bem abaixo. Um throw ali acontece FORA do boundary, e o
    // comentário dele descreve o resultado: "React desmontaria a árvore INTEIRA
    // para uma tela em branco". O app não abriria.
    //
    // O caminho que chega aqui é `webapis.js` não ter carregado. Antes do stub
    // isso degradava para o motor de browser: a reprodução falharia, mas o app
    // abria. Lançar na construção trocaria uma falha de REPRODUÇÃO por uma de
    // INICIALIZAÇÃO.
    const stub = corpo('player/browserVideo.tizen.ts');
    assert.ok(/throw new Error\(_MSG\)/.test(stub), 'usar o stub falha em silêncio');
    assert.ok(
      !/constructor\([^)]*\) \{[^}]*throw/.test(stub),
      'o construtor voltou a lançar — `createPlayer` roda fora do '
        + 'PlayerErrorBoundary, então isso é tela preta na abertura',
    );
  });

  it('o stub NÃO importa hls.js nem dashjs', () => {
    // A asserção que dá sentido a todas as outras.
    const stub = corpo('player/browserVideo.tizen.ts');
    assert.ok(!/hls\.js|dashjs/.test(stub), 'o stub reintroduziu o peso que existe para evitar');
  });
});

describe('o que NÃO pode quebrar', () => {
  it('a web e o Android continuam com o player de browser', () => {
    // ⚠️ A FRONTEIRA. Só o Tizen tem AVPlay; no navegador e no Android TV sem
    // plugin nativo, `BrowserVideoPlayer` é o único motor. O alias vive APENAS
    // no `vite.config.ts` (Tizen) — nunca no `vite.web.config.ts`.
    const web = corpo('../vite.web.config.ts');
    assert.ok(
      !/browserVideo\.tizen/.test(web),
      'o build web caiu no stub — nenhum vídeo tocaria no navegador nem no Android',
    );
  });

  it('`createPlayer` ainda checa o Tizen ANTES', () => {
    // É o que torna o stub inalcançável na TV. Se a ordem inverter, o stub
    // passa a ser construído e a reprodução morre.
    // ⚠️ ANCORAR NA CHAMADA, NÃO NA MENÇÃO. A 1ª versão usava
    // `indexOf('hasTizenAvplay()')`, que casa com a DECLARAÇÃO da função lá em
    // cima — e sobreviveu à mutação que apagou o ramo inteiro. É a mesma
    // armadilha que este repositório já registra em vários testes.
    const src = corpo('player/createPlayer.ts');
    const iTizen = src.indexOf('if (hasTizenAvplay()) return new AvplayPlayer');
    const iBrowser = src.indexOf('new BrowserVideoPlayer');
    assert.ok(iTizen > 0 && iBrowser > 0, 'as âncoras deste teste sumiram');
    assert.ok(iTizen < iBrowser, 'o ramo do browser passou à frente do AVPlay — o stub seria construído na TV');
  });
});
