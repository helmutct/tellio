/**
 * O app não sabia medir QUANTAS tentativas gasta antes de acertar.
 *
 * A PERGUNTA QUE FALTAVA
 * ======================
 * A queixa original ("sempre demora muito para tocar") não é sobre a velocidade
 * quando o app acerta — é sobre quantos palpites errados ele dá antes. E o custo
 * de UM palpite errado é brutal:
 *
 *     Tizen   (LIVE_POLICY): probe 2.000ms + prepare 13.000ms  = até 15 s/hop
 *     Android (OkHttp)     : connectTimeout 15.000ms, ou buffering até 20.000ms
 *
 * Com 3 candidatos na cadeia o pior caso passa de 40 s, e `totalBudgetMs` é
 * `null` no modo ao vivo — não há teto.
 *
 * ⚠️ E A TELEMETRIA NÃO CONSEGUIA VER ISSO. O veredito gravava só
 * `usedProxy: true|false`. Como o proxy é sempre o ÚLTIMO candidato, `false`
 * significa apenas "não chegou ao fim da cadeia" — não distingue:
 *
 *     acertou de primeira        (feedIdx=0)  ← rápido
 *     errou uma vez e acertou    (feedIdx=1)  ← pagou ~15 s
 *
 * Nos 12 canais medidos em 2026-09-01 todos deram `usedProxy: false` com TTFF
 * entre 1,25 s e 2,3 s — ou seja, todos acertaram de primeira e a escada nunca
 * rodou. Foi por isso que a varredura não reproduziu a demora relatada: mediu
 * só o caminho feliz.
 *
 * `feedIdx` responde direto: "que fração dos canais erra o primeiro palpite?".
 * É a métrica que decide se vale mexer nos timeouts — e mexer antes de ter o
 * dado seria ajustar no escuro.
 *
 * ⚠️ TELEMETRIA, NUNCA REPRODUÇÃO. Um inteiro a mais num POST que já acontece.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { qualityFromAndroidPlay } from './androidQuality';

describe('o veredito diz QUAL candidato funcionou', () => {
  it('acertou de primeira → feedIdx 0', () => {
    const q = qualityFromAndroidPlay({
      played: true, openStartAt: 0, firstFrameAt: 1500, feedIdx: 0,
    });
    assert.equal(q.feedIdx, 0);
  });

  it('errou o primeiro e acertou o segundo → feedIdx 1', () => {
    // ⚠️ ESTE É O CASO QUE INTERESSA. Sem o campo ele era indistinguível do
    // anterior: ambos gravam `usedProxy: false`, e a diferença real são ~15 s
    // de timeout que o TTFF mostra mas não explica.
    const q = qualityFromAndroidPlay({
      played: true, openStartAt: 0, firstFrameAt: 16_800, feedIdx: 1,
    });
    assert.equal(
      q.feedIdx,
      1,
      'o índice do candidato não viajou — não há como saber se o app errou o '
        + 'palpite ou se a origem é lenta, e são conclusões opostas',
    );
    assert.equal(q.ttffMs, 16_800);
  });

  it('uma FALHA também registra onde a cadeia parou', () => {
    // Numa falha total o índice diz quantos candidatos foram queimados antes de
    // desistir — é o pior caso, e o que mais dói para o usuário.
    const q = qualityFromAndroidPlay({
      played: false, openStartAt: 0, feedIdx: 2, errorClass: 'connection',
    });
    assert.equal(q.feedIdx, 2);
    assert.equal(q.played, false);
  });
});

describe('o que NÃO pode quebrar', () => {
  it('ausente continua ausente — nunca vira 0', () => {
    // ⚠️ 0 É UM VALOR SIGNIFICATIVO aqui ("acertou de primeira"), então um
    // default de 0 inventaria a melhor notícia possível para um motor que não
    // sabe informar. Ausente tem de permanecer ausente.
    const q = qualityFromAndroidPlay({ played: true, openStartAt: 0, firstFrameAt: 1200 });
    assert.equal(q.feedIdx, undefined, 'feedIdx ausente virou 0 — inventa "acertou de primeira"');
  });

  it('um índice negativo é descartado', () => {
    const q = qualityFromAndroidPlay({
      played: true, openStartAt: 0, firstFrameAt: 1200, feedIdx: -1,
    });
    assert.equal(q.feedIdx, undefined);
  });

  it('os campos que já viajavam continuam intactos', () => {
    const q = qualityFromAndroidPlay({
      played: true, openStartAt: 100, firstFrameAt: 1300,
      usedProxy: true, feedIdx: 2,
    });
    assert.equal(q.played, true);
    assert.equal(q.usedProxy, true);
    assert.equal(q.ttffMs, 1200);
    assert.equal(q.feedIdx, 2);
  });
});
