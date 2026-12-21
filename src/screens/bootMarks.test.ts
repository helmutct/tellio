/**
 * O badge de boot media metade do caminho.
 *
 * A TV é `secure_protocol:enabled` — sem shell, sem inspector, sem portas de
 * depuração (testado: `sdb debug` → "not supported", 9998/7011/26099 fechadas,
 * `sdb pull` negado apesar do `filesync_support:pushpull`). O badge do
 * `index.html` é o ÚNICO canal de observação, e por isso ele precisa medir o
 * que o usuário sente.
 *
 * ⚠️ ELE FECHAVA EM `app mounted`, que é o React montar — e a Home ainda não
 * tem conteúdo nesse instante: faltam `listSources`, `loadAllChannels` e os
 * rails. Medido na TV do fundador: **1776 ms até montar**, contra uma queixa de
 * ~5 s. O badge escondia exatamente a metade cara.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { corpo } from '../lib/testSource';

describe('o badge mede até a Home ter conteúdo', () => {
  it('fecha em `pronto`, não em `app mounted`', () => {
    const html = corpo('../index.html');
    assert.ok(
      /if \(m === 'pronto' \|\| window\.__tellioBootDone\)/.test(html),
      'o badge voltou a fechar no `app mounted` — mede o React montar, não a '
        + 'Home carregar, e some antes da metade cara',
    );
  });

  it('`__tellioAppReady` continua sendo marcado no mount', () => {
    // ⚠️ A FRONTEIRA. Essa flag decide se o BACK sai do app (o handler de tecla
    // no topo do index.html). Ela NÃO pode esperar a rede: um usuário que aperta
    // BACK enquanto os canais carregam tem de conseguir sair.
    const html = corpo('../index.html');
    assert.ok(
      /if \(m === 'app mounted'\) \{ window\.__tellioAppReady = true; \}/.test(html),
      'a flag de "app pronto para o BACK" passou a esperar a rede — o usuário '
        + 'fica preso no app durante a carga',
    );
  });


});

describe('o badge', () => {
  it('sem lista, com vitrine ou com erro, ele sempre fecha', () => {
    const src = corpo('App.tsx');
    assert.ok(/if \(!fonte\) \{ setMode\('lista'\); mark\('pronto'\); return; \}/.test(src));
    assert.ok(/finally \{[^}]*mark\('pronto'\)/.test(src));
  });

  it('o badge não fica na frente do usuário', () => {
    // Já foi 20s e atrapalhou. Ele tem `pointer-events:none` e não captura
    // tecla, mas ocupa o canto enquanto se tenta usar o app.
    const html = corpo('../index.html');
    const m = html.match(/\}, (\d+)\);/);
    assert.ok(m, 'o timer de remoção do badge sumiu');
    assert.ok(Number(m[1]) <= 6000, `o badge fica ${m[1]}ms na tela — atrapalha o uso`);
  });
});

describe('a lista completa não reordena o que está na tela', () => {
  const APP = '../src/App.tsx';

  it('o estágio final usa a forma FUNCIONAL de setChannels', () => {
    // ⚠️ `setChannels(merged)` DESCARTA o que está na tela. A forma funcional é
    // o que dá acesso ao `shown` — sem ela, `reconcileChannels` receberia sempre
    // vazio e a preservação de posições nunca aconteceria.
    const src = corpo(APP);
    assert.ok(
      /setChannels\(\(shown\) => reconcileChannels\(shown, cs\)\)/.test(src),
      'a lista completa substitui a tela em vez de se fundir nela — os cards '
        + 'sob o cursor podem trocar de identidade',
    );
  });

  it('a chamada existe, não só a menção', () => {
    // ⚠️ Asserção sobre a CHAMADA. Este repositório já registra três vezes o
    // caso de um teste que passou porque o import continha o nome procurado.
    const src = corpo(APP);
    assert.ok(/reconcileChannels\(shown, cs\)/.test(src), 'a reconciliação não é chamada');
  });

  it('o marco distingue head de full', () => {
    // Sem isso a telemetria perde exatamente a métrica que estamos tentando
    // derrubar: o custo do estágio completo.
    const src = corpo(APP);
    assert.ok(/canais: full \$\{todos\.length\}/.test(src), 'o marco não diz qual estágio terminou');
  });
});
