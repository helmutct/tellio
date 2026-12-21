/**
 * O cursor da barra do player, por identidade.
 *
 * ⚠️ OS CASOS AQUI NÃO SÃO INVENTADOS — são as quatro transições que a barra
 * real sofre, derivadas do `useMemo` de `PlayerScreen.tsx`. Medi cada uma antes
 * de escrever o módulo, e o resultado foi pior do que o plano supunha: na
 * chegada do EPG, o cursor em `play` (índice 0) passava a apontar `startover`,
 * que é DESTRUTIVO e é acionado sem o usuário ter feito nada.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type CtrlKey, defaultKey, enterBar, moveFocus, reconcileFocus } from './playerControls';

/** Reproduz o `useMemo` de PlayerScreen para o ramo AO VIVO. */
function live(o: { paused?: boolean; startover?: boolean; tracks?: boolean } = {}): CtrlKey[] {
  const c: CtrlKey[] = [];
  if (o.startover) c.push('startover');
  c.push('play');
  if (o.paused) c.push('live');
  c.push('channels', 'prev', 'favorite');
  if (o.tracks) c.push('tracks');
  c.push('aspect');
  return c;
}

const VOD: CtrlKey[] = ['rewind', 'play', 'forward', 'aspect', 'restart'];

describe('o foco sobrevive às mudanças da barra', () => {
  it('pausar não move o cursor — o caso do plano', () => {
    // O teste central: com o cursor em `play`, pausar INSERE `live` logo depois.
    // Por índice o cursor continuaria em 0, que ainda é `play` — este caso passa
    // por acidente. Os de baixo são os que quebram.
    assert.equal(reconcileFocus('play', live({ paused: true })), 'play');
  });

  it('pausar não move um cursor que está DEPOIS do ponto de inserção', () => {
    // ⚠️ AQUI o índice quebra. `favorite` está no idx 3 antes e no idx 4 depois.
    // Um cursor de índice preso em 3 passaria a apontar `prev`.
    const antes = live();
    const depois = live({ paused: true });
    assert.equal(antes.indexOf('favorite'), 3, 'a premissa do teste mudou');
    assert.equal(depois.indexOf('favorite'), 4, 'a premissa do teste mudou');
    assert.equal(reconcileFocus('favorite', depois), 'favorite');
  });

  it('a chegada do EPG não transforma `play` em `startover`', () => {
    // ⚠️ O PIOR CASO, E É SILENCIOSO. `canStartOver` depende de `nowNext.now`,
    // que chega sozinho. Por índice, o cursor em `play` (idx 0) passaria a
    // apontar `startover` (idx 0 depois) — o usuário aperta OK esperando pausar
    // e REINICIA o programa. Ele não fez nada para provocar isso.
    const depois = live({ startover: true });
    assert.equal(depois[0], 'startover', 'a premissa do teste mudou');
    assert.equal(reconcileFocus('play', depois), 'play');
  });

  it('as faixas aparecendo não movem o cursor', () => {
    assert.equal(reconcileFocus('aspect', live({ tracks: true })), 'aspect');
  });
});

describe('quando a chave focada some', () => {
  it('cai em `play`, não no vizinho posicional', () => {
    // Voltar ao vivo REMOVE `live`. O vizinho de índice seria `channels`.
    const depois = live({ startover: true });
    assert.ok(!depois.includes('live'));
    assert.equal(reconcileFocus('live', depois), 'play');
  });

  it('NUNCA cai numa ação destrutiva', () => {
    // ⚠️ A INVARIANTE MAIS IMPORTANTE. Um fallback que pouse em `startover` ou
    // `restart` transforma o próximo OK numa perda de posição do vídeo.
    for (const keys of [live({ startover: true }), VOD, ['startover', 'restart'] as CtrlKey[]]) {
      for (const sumida of ['live', 'tracks', 'prev'] as CtrlKey[]) {
        const r = reconcileFocus(sumida, keys);
        assert.ok(
          r === null || !['startover', 'restart'].includes(r),
          `reconcileFocus caiu em ${r} — o próximo OK reinicia o conteúdo`,
        );
      }
    }
  });

  it('volta ao primário se a barra esvaziar', () => {
    assert.equal(reconcileFocus('play', []), null);
  });

  it('o primário nunca é puxado para a barra', () => {
    // ⚠️ A FRONTEIRA. `reconcileFocus` roda a cada mudança da lista; se ela
    // "consertasse" o `null`, o usuário que está só assistindo seria jogado
    // para dentro dos controles sozinho.
    assert.equal(reconcileFocus(null, live({ paused: true })), null);
  });
});

describe('mover o cursor', () => {
  it('anda um passo por vez', () => {
    assert.equal(moveFocus('play', VOD, 1), 'forward');
    assert.equal(moveFocus('play', VOD, -1), 'rewind');
  });

  it('PARA nas pontas — não circula', () => {
    // ⚠️ É O TESTE DIRIGIDO DA TV. O plano pede: *segurar `▶` e confirmar que o
    // cursor anda um passo por vez e para na última posição*. Se circulasse, o
    // fundador não conseguiria distinguir "andou certo" de "a Norigin ainda
    // está disputando o foco".
    assert.equal(moveFocus('restart', VOD, 1), 'restart');
    assert.equal(moveFocus('rewind', VOD, -1), 'rewind');
  });

  it('não faz nada no primário', () => {
    // No VOD, `◀▶` no primário fazem SEEK — quem trata isso é a tela, não este
    // módulo. Ele precisa devolver o cursor intacto para não engolir a tecla.
    assert.equal(moveFocus(null, VOD, 1), null);
  });

  it('uma chave órfã é recuperada, não perdida', () => {
    assert.equal(moveFocus('live', VOD, 1), 'play');
  });
});

describe('entrar na barra', () => {
  it('`▼` pousa em `play`', () => {
    assert.equal(enterBar(live()), 'play');
    assert.equal(enterBar(VOD), 'play');
  });

  it('pousa em `play` mesmo quando ele NÃO é o primeiro', () => {
    // ⚠️ Com o EPG carregado, o 1º botão é `startover`. Pousar "no primeiro"
    // colocaria o foco numa ação destrutiva assim que o usuário aperta `▼`.
    const keys = live({ startover: true });
    assert.equal(keys[0], 'startover');
    assert.equal(enterBar(keys), 'play');
  });

  it('sem `play`, evita as destrutivas', () => {
    assert.equal(defaultKey(['startover', 'aspect']), 'aspect');
  });

  it('uma barra SÓ de destrutivas devolve null, não a primeira', () => {
    // ⚠️ ESTE CASO ACHOU UM BURACO REAL. Escrevi `?? keys[0]` como último
    // recurso e ele contradizia a única regra do módulo. O estado não ocorre no
    // app hoje (`play` está em todos os ramos), mas a garantia não pode depender
    // de um invariante que vive noutro arquivo.
    assert.equal(defaultKey(['startover', 'restart']), null);
  });

  it('barra vazia devolve null', () => {
    assert.equal(enterBar([]), null);
  });
});
