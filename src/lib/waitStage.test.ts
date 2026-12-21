/**
 * A espera de 1 a 11 segundos era uma tela ESTÁTICA.
 *
 * O QUE FOI MEDIDO (2026-09-01, aparelho real)
 * ===========================================
 * Quatro canais canadenses, TODOS acertando o primeiro candidato (`feedIdx=0`):
 *
 *     3.306 ms · 4.351 ms · 5.513 ms · 10.982 ms
 *
 * Ou seja: o app NÃO erra o formato — o candidato certo é que demora. E durante
 * esses até 11 segundos a tela mostrava exatamente a MESMA coisa no segundo 1 e
 * no segundo 11: pôster, título, spinner e "Sintonizando…".
 *
 * ⚠️ POR QUE ISSO É RUIM, e não é questão de gosto. Um spinner que não muda
 * deixa de ser informação e vira ruído: passados ~4 s o usuário não consegue
 * distinguir "está quase" de "travou". A resposta natural é sair e tentar de
 * novo — e no ao vivo isso REINICIA a conexão, jogando fora os segundos que já
 * tinham sido pagos. O app fica mais lento por causa da própria tela de espera.
 *
 * As práticas que este módulo aplica:
 *
 *  - **Até ~1 s**: nada além do que já está (feedback imediato basta).
 *  - **1-4 s**: spinner + rótulo — é o que já existia e está correto.
 *  - **4-8 s**: o rótulo MUDA. Reconhecer a demora ("Este canal está
 *    demorando…") preserva a confiança; repetir "Sintonizando…" a destrói.
 *  - **8 s+**: reconhecer E dar saída ("Ainda tentando — pode trocar de canal
 *    a qualquer momento"). Devolve controle sem sugerir que está quebrado.
 *
 * ⚠️ NUNCA DIZER "QUASE LÁ" SEM SABER. `player.buffering` já é "Almost
 * there…" — honesto quando o buffer está enchendo (o motor sinalizou
 * STATE_BUFFERING), desonesto como texto genérico de espera. Este módulo só
 * escala rótulos de TEMPO; não inventa progresso.
 *
 * ⚠️ E NÃO É UMA BARRA DE PROGRESSO FALSA. Não há como saber a fração
 * concluída de um `open()` — uma barra que anda sozinha mente, e o usuário
 * aprende a desconfiar dela.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { labelFor, waitStage } from './waitStage';

describe('a espera escala com o tempo', () => {
  it('começa sem rótulo extra — o normal não precisa de desculpa', () => {
    assert.equal(waitStage(0), 'normal');
    assert.equal(waitStage(1200), 'normal');
    assert.equal(waitStage(3999), 'normal');
  });

  it('aos 4 s reconhece a demora', () => {
    // ⚠️ O LIMIAR VEM DOS DADOS, não de gosto: 3 dos 4 canais medidos ficaram
    // ENTRE 3,3 s e 5,5 s. Um limiar de 2 s dispararia no caso normal (a
    // mediana geral é 1,6 s) e ensinaria o usuário a ignorar o aviso.
    assert.equal(waitStage(4000), 'slow');
    assert.equal(waitStage(6000), 'slow');
    assert.equal(waitStage(7999), 'slow');
  });

  it('aos 8 s oferece saída', () => {
    // O canal de 10,9 s cai aqui. Sem saída explícita o usuário sai sozinho —
    // e sair REINICIA a conexão, desperdiçando o tempo já pago.
    assert.equal(waitStage(8000), 'verySlow');
    assert.equal(waitStage(11000), 'verySlow');
    assert.equal(waitStage(60000), 'verySlow');
  });
});

describe('o que NÃO pode quebrar', () => {
  it('nunca REGRIDE de estágio', () => {
    // ⚠️ Um rótulo que volta de "está demorando" para "sintonizando" faz o
    // usuário achar que a espera recomeçou do zero — pior que não avisar.
    const ordem = ['normal', 'slow', 'verySlow'];
    let ult = -1;
    for (let ms = 0; ms <= 20000; ms += 250) {
      const i = ordem.indexOf(waitStage(ms));
      assert.ok(i >= ult, `regrediu em ${ms}ms: ${waitStage(ms)}`);
      ult = i;
    }
  });

  it('tempo negativo ou inválido é tratado como início', () => {
    // `Date.now()` pode andar para trás (NTP). Um NaN aqui viraria um rótulo
    // alarmante numa sintonia que acabou de começar.
    assert.equal(waitStage(-1), 'normal');
    assert.equal(waitStage(Number.NaN), 'normal');
  });
});


describe('"Quase lá" não pode mentir', () => {
  it('o estágio de tempo VENCE o rótulo de buffering quando a espera passa do limiar', () => {
    // ⚠️ O DEFEITO VISTO NO APARELHO (2026-09-01). O ExoPlayer entra em
    // STATE_BUFFERING no instante em que abre, então `phase === 'buffering'` é
    // verdadeiro desde o segundo 1 — e, tendo prioridade sobre o estágio de
    // tempo, o usuário lia "Quase lá…" do segundo 1 ao segundo 11.
    //
    // É a pior mensagem possível numa espera longa: promete conclusão iminente
    // e não cumpre. Depois de duas vezes o usuário deixa de acreditar em
    // qualquer texto da tela — e "Quase lá" é justamente o que deveria ser
    // reservado para quando é VERDADE.
    assert.equal(labelFor({ phase: 'buffering', elapsedMs: 800 }), 'player.buffering');
    assert.equal(labelFor({ phase: 'buffering', elapsedMs: 5000 }), 'player.slow');
    assert.equal(labelFor({ phase: 'buffering', elapsedMs: 9000 }), 'player.verySlow');
  });

  it('a escada de heal continua tendo prioridade sobre tudo', () => {
    // Quando o motor está de fato trocando de stream, o rótulo específico
    // informa mais que qualquer genérico de tempo.
    assert.equal(
      labelFor({ phase: 'reconnecting', healStage: 'mirror', elapsedMs: 9000 }),
      'player.heal.mirror',
    );
  });

  it('conectando sem buffering escala normalmente', () => {
    assert.equal(labelFor({ phase: 'connecting', elapsedMs: 500 }), 'player.connecting');
    assert.equal(labelFor({ phase: 'connecting', elapsedMs: 5000 }), 'player.slow');
  });
});
