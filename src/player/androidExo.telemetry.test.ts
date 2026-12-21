/**
 * O Android não contava NADA — nem quanto demorou, nem se tocou.
 *
 * O DEFEITO, encontrado tentando medir num aparelho real
 * ======================================================
 * `avplay.ts` (Tizen) e `browserVideo.ts` (web) chamam `reportQuality()` e
 * emitem eventos `perf`. `androidExo.ts` **não tem nenhum dos dois** — zero
 * ocorrências de `reportQuality`, zero de `perf(`.
 *
 * Consequência medida em 2026-09-01: um Galaxy S23 FE tocou
 * `[24H] 101 DALMATAS` com imagem perfeita e o servidor registrou **0
 * vereditos**. A sintonia funcionou e foi invisível.
 *
 * ⚠️ ISSO QUEBRA DUAS COISAS DE UMA VEZ, e a segunda é pior:
 *
 *  1. Não dá para MEDIR o Android (a queixa "demora muito para tocar" fica sem
 *     número nesse aparelho).
 *  2. O Android **não alimenta a lição aprendida cross-user**. O
 *     `quality_store` é o que promove o feed provado para TODOS os
 *     dispositivos — e este app roda em celular, Android TV e Tizen contra as
 *     MESMAS fontes. Um usuário só de Android nunca contribui, e ainda colhe
 *     de graça o que os outros descobriram.
 *
 * ⚠️ TELEMETRIA, NUNCA REPRODUÇÃO. Nada aqui pode mudar o que toca, a ordem da
 * cadeia, ou a escada de fallback — é observação de um caminho que já existe.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { qualityFromAndroidPlay } from './androidQuality';

describe('o Android reporta o que aconteceu', () => {
  it('uma sintonia que tocou vira um veredito com TTFF', () => {
    const q = qualityFromAndroidPlay({ played: true, openStartAt: 1000, firstFrameAt: 3400 });
    assert.equal(q.played, true);
    assert.equal(
      q.ttffMs,
      2400,
      'o Android tocou e não reportou o tempo — a queixa "demora muito" fica '
        + 'sem número justamente no aparelho mais comum',
    );
  });

  it('marca quando usou o proxy — é o que promove o feed provado', () => {
    // ⚠️ O CAMPO MAIS IMPORTANTE para a lição cross-user: `usedProxy` é o que o
    // servidor lê para entregar o relay como primário a todo mundo já na
    // PRIMEIRA sintonia (`proven_feeds`). Sem ele o Android é um passageiro.
    const q = qualityFromAndroidPlay({
      played: true, openStartAt: 0, firstFrameAt: 1200, usedProxy: true,
    });
    assert.equal(q.usedProxy, true);
  });

  it('uma FALHA também é reportada, e sem TTFF', () => {
    // Sem primeiro quadro não há tempo-até-o-primeiro-quadro. Um 0 aqui entraria
    // nas médias como "instantâneo" justamente nos casos mais lentos.
    const q = qualityFromAndroidPlay({ played: false, openStartAt: 1000, errorClass: 'codec' });
    assert.equal(q.played, false);
    assert.equal(q.ttffMs, undefined, 'uma falha reportou TTFF — mente a favor na média');
    assert.equal(q.errorClass, 'codec');
  });
});

describe('o que NÃO pode quebrar', () => {
  it('sem primeiro quadro registrado, o TTFF fica ausente (nunca 0)', () => {
    const q = qualityFromAndroidPlay({ played: true, openStartAt: 1000 });
    assert.equal(q.ttffMs, undefined, 'TTFF ausente virou número — inventa dado que ninguém mediu');
  });

  it('um relógio que anda para trás não vira TTFF negativo', () => {
    // ⚠️ `Date.now()` pode retroceder (NTP, usuário mudando a hora). O servidor
    // rejeita negativo (422) e o POST inteiro se perderia — junto com o
    // `usedProxy` que alimenta a lição aprendida. Falhe para "não sei".
    const q = qualityFromAndroidPlay({ played: true, openStartAt: 5000, firstFrameAt: 4000 });
    assert.equal(q.ttffMs, undefined, 'TTFF negativo — o servidor rejeita e leva o veredito junto');
  });
});
