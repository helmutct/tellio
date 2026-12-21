/**
 * O preview provava que um feed funciona — e jogava a prova fora.
 *
 * O CONTEXTO
 * ==========
 * `quality_store` (servidor) é a "lição aprendida" cross-user: quando alguém
 * prova que um canal toca por certo feed, o servidor passa a entregar ESSE feed
 * como primário para TODOS os aparelhos, já na primeira sintonia. Hoje há 18
 * vereditos gravados.
 *
 * O preview — o vídeo pequeno que abre 2 s depois de parar num canal — é o
 * caminho de abertura de stream MAIS FREQUENTE do app. Ele abre o stream de
 * verdade e já mede tudo (`ttffMs`, `usedProxy`, `played`). Mas
 * `PREVIEW_POLICY.reportsQuality` era `false`, então tudo isso era descartado.
 *
 * ⚠️ E A CORREÇÃO NÃO É SIMPLESMENTE LIGAR O FLAG. O fundador levantou o risco
 * certo: *"tenho medo dos timeouts do preview ou do usuário sair do preview
 * antes do fim estragarem métricas ao invés de contribuir"*. Investigado:
 *
 *   • **Sair antes do fim: SEGURO.** `stopPreview` chama `player.pause()`, e
 *     `pause()` não chama `reportQuality` — um preview abandonado não gera
 *     veredito nenhum.
 *
 *   • **Timeout do preview: RISCO REAL.** `PREVIEW_POLICY.totalBudgetMs` é
 *     4.200 ms, com um watchdog que chama `fail()` → `reportQuality(false)`. E
 *     medimos canais REAIS que tocam em 5,5 s e 11,0 s (os canadenses). Eles
 *     estourariam esse orçamento e seriam gravados como FALHA — envenenando a
 *     lição compartilhada com um veredito que não vale para a sintonia cheia,
 *     cujo `prepareTimeoutMs` é 13.000 ms.
 *
 * DAÍ A ASSIMETRIA: o preview reporta SUCESSO, nunca FALHA.
 *
 *   • sucesso  → prova positiva e forte: aquele feed tocou naquele aparelho, e
 *                a sintonia cheia tem orçamento MAIOR — se funcionou no aperto,
 *                funciona no confortável.
 *   • falha    → ambíguo: feed ruim OU só o orçamento apertado. Não
 *                distinguimos, e no canal de 11 s sabemos que a resposta seria
 *                ERRADA.
 *
 * ⚠️ "Na dúvida, não escreva" é a regra — uma base pequena e correta vale mais
 * que uma grande e envenenada. `proven_feeds` lê `plays > 0`; um `fails`
 * indevido não só não ajuda como desloca o veredito de canais que funcionam.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { corpo } from '../lib/testSource';

import { pickPolicy } from './playbackPolicy';

const preview = pickPolicy(true, true);
const live = pickPolicy(false, true);

describe('o preview contribui com a lição aprendida', () => {
  it('reporta qualidade', () => {
    assert.equal(
      preview.reportsQuality,
      true,
      'o preview abre o stream de verdade e mede tudo, mas descartava a prova — '
        + 'e é o caminho de abertura mais frequente do app',
    );
  });

  it('mas SÓ o sucesso — nunca a falha', () => {
    // ⚠️ O CAMPO QUE PROTEGE A BASE. Sem ele, o watchdog de 4.200 ms gravaria
    // como falha os canais de 5,5 s e 11 s que tocam perfeitamente na sintonia
    // cheia (13.000 ms de orçamento).
    assert.equal(
      preview.reportsFailureQuality,
      false,
      'o preview reportaria FALHA — e o watchdog de 4.200 ms condena canais '
        + 'lentos-mas-bons que a sintonia cheia toca sem problema',
    );
  });

  it('a sintonia cheia reporta AMBOS', () => {
    // ⚠️ A FRONTEIRA: a assimetria vale só para o preview. Numa sintonia
    // committed, uma falha é uma falha de verdade — o orçamento foi generoso e
    // a escada de heal inteira rodou antes de desistir.
    assert.equal(live.reportsQuality, true);
    assert.equal(live.reportsFailureQuality, true, 'a sintonia cheia parou de reportar falhas reais');
  });
});

describe('o que NÃO pode quebrar', () => {
  it('o orçamento apertado do preview continua apertado', () => {
    // A correção é sobre TELEMETRIA, não sobre reprodução. Se o preview passasse
    // a esperar como uma sintonia cheia, um canal lento congelaria a navegação —
    // que é justamente o que esses limites existem para evitar.
    assert.equal(preview.totalBudgetMs, 4_200);
    assert.equal(preview.prepareTimeoutMs, 3_200);
    assert.equal(live.prepareTimeoutMs, 13_000);
  });

  it('o preview continua sem a escada de heal', () => {
    assert.equal(preview.runsHealLadder, false, 'um glance virou uma sintonia cheia');
  });

  it('reportQuality respeita o novo campo', () => {
    // ⚠️ A LIGAÇÃO. Sem esta verificação, a policy poderia declarar a regra e o
    // player ignorá-la — o teste passaria e a base seria envenenada assim mesmo.
    const src = corpo('player/avplay.ts');
    assert.ok(
      src.includes('reportsFailureQuality'),
      'avplay.ts não consulta `reportsFailureQuality` — a policy declara a '
        + 'assimetria e o player não a aplica',
    );
  });
});


describe('o Android honra o modo preview', () => {
  it('aceita o 4º argumento `preview`', () => {
    // ⚠️ A LACUNA MEDIDA. `App.tsx` chama `player.play(env, 0, rect, true)` — o
    // 4º argumento diz "isto é um glance, não uma sintonia". `avplay.ts` o
    // recebe; `androidExo.ts` tinha só 3 parâmetros e o descartava
    // silenciosamente (JS ignora argumentos extras, então nada errava).
    //
    // O custo era maior do que parecia à primeira vista. Não é o valor do
    // timeout — é a AUSÊNCIA de orçamento total:
    //
    //   Tizen  : totalBudgetMs 4.200 → desiste em 4,2 s e oferece "aperte OK"
    //   Android: 3 candidatos × connectTimeout de 15 s, ou 20 s de buffering
    //            watchdog cada → até 45-60 s tentando
    //
    // E o usuário nem pediu para assistir: o preview dispara por PARAR 2 s num
    // canal enquanto navega.
    const src = corpo('player/androidExo.ts');
    assert.ok(
      /play\([^)]*preview/.test(src),
      'androidExo ignora o modo preview — um glance num canal morto tenta a '
        + 'cadeia inteira por até 45-60 s, contra os 4,2 s do Tizen',
    );
  });

  it('consulta reportsFailureQuality', () => {
    // Sem isto, o Android envenena a lição cross-user justamente no caso que a
    // assimetria existe para evitar.
    const src = corpo('player/androidExo.ts');
    assert.ok(
      src.includes('reportsFailureQuality'),
      'androidExo reporta falha de preview — o veredito é cross-user e '
        + 'condenaria canais que a sintonia cheia toca sem problema',
    );
  });

  it('o preview no Android não escala até o relay pago', () => {
    // ⚠️ CUSTO REAL, não só latência. O Tizen limita o preview a UM hop de proxy
    // (`previewProxyTried`, cap = 1). No Android a cadeia inteira era percorrida,
    // então um glance podia terminar no relay bunny.net — que se paga por
    // banda, para um vídeo que o usuário só passou por cima.
    const src = corpo('player/androidExo.ts');
    assert.ok(
      /if \(preview && this\.sources\.length/.test(src),
      'androidExo monta a cadeia inteira no preview — um glance pode terminar '
        + 'no relay pago, que se cobra por banda',
    );
  });
});
