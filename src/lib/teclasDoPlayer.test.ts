import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, Segurando } from './remote';
import { acaoDaTecla, passoDoSalto, type Situacao } from './teclasDoPlayer';

const filme: Situacao = { barra: false, cursor: null, aoVivo: false, segurada: false };
const faz = (code: number, s: Partial<Situacao> = {}) => acaoDaTecla(code, { ...filme, ...s });

describe('filme, tela limpa', () => {
  it('OK pausa na primeira', () => assert.equal(faz(KEY.ENTER), 'alternar'));
  it('◀▶ e ⏪⏩ andam na primeira', () => {
    assert.deepEqual([KEY.LEFT, KEY.RIGHT, KEY.RW, KEY.FF].map((k) => faz(k)), ['recuar', 'avancar', 'recuar', 'avancar']);
  });
  it('▲▼ só mostram a barra', () => assert.deepEqual([faz(KEY.UP), faz(KEY.DOWN)], ['mostrar', 'mostrar']));
  it('Voltar sai', () => assert.equal(faz(KEY.BACK), 'sair'));
});

describe('Voltar', () => {
  it('esconde tudo de uma vez, com ou sem botão focado', () => {
    assert.equal(faz(KEY.BACK, { barra: true }), 'esconder');
    assert.equal(faz(KEY.BACK, { barra: true, cursor: 'aspect' }), 'esconder');
  });
});

describe('na barra', () => {
  const b = { barra: true, cursor: 'play' as const };
  it('▼ entra, ◀▶ andam, ▲ e ▼ saem, OK ativa', () => {
    assert.equal(faz(KEY.DOWN, { barra: true }), 'entrarNaBarra');
    assert.deepEqual([KEY.LEFT, KEY.RIGHT, KEY.UP, KEY.DOWN, KEY.ENTER].map((k) => faz(k, b)),
      ['botaoAnterior', 'botaoSeguinte', 'sairDaBarra', 'sairDaBarra', 'ativar']);
  });
  it('⏯ pausa, seja qual for o botão focado', () => {
    assert.equal(faz(KEY.PLAYPAUSE, { barra: true, cursor: 'restart' }), 'alternar');
  });
  it('segurar OK em ⏩ continua andando; em outro botão não repete', () => {
    assert.equal(faz(KEY.ENTER, { barra: true, cursor: 'forward', segurada: true }), 'avancar');
    assert.equal(faz(KEY.ENTER, { barra: true, cursor: 'restart', segurada: true }), 'nada');
  });
});

describe('segurar a tecla', () => {
  it('só ◀▶ ⏪⏩ repetem', () => {
    for (const k of [KEY.ENTER, KEY.BACK, KEY.PLAYPAUSE, KEY.CH_UP]) assert.equal(faz(k, { segurada: true }), 'nada');
    assert.equal(faz(KEY.RIGHT, { segurada: true }), 'avancar');
  });
  it('reconhece a repetição que o Android não marca', () => {
    const s = new Segurando();
    s.desceu(39, 1000); assert.equal(s.ms, 0);
    s.desceu(39, 1500); assert.equal(s.ms, 500);
    s.desceu(39, 1550); assert.deepEqual([s.ms, s.desdeAnterior], [550, 50]);
  });
  it('toques rápidos não são segurar', () => {
    const s = new Segurando();
    for (const t of [0, 90, 180]) { s.desceu(39, t); assert.equal(s.ms, 0); s.subiu(); }
  });
  it('um keyup perdido não prende a tecla', () => {
    const s = new Segurando();
    s.desceu(13, 0); s.desceu(13, 900);
    assert.equal(s.ms, 0);
  });
});

describe('ao vivo', () => {
  const v = { aoVivo: true };
  it('▲▼ trocam de canal só com a tela limpa; CH± sempre', () => {
    assert.deepEqual([faz(KEY.UP, v), faz(KEY.DOWN, v)], ['canal+', 'canal-']);
    assert.equal(faz(KEY.DOWN, { ...v, barra: true }), 'entrarNaBarra');
    assert.equal(faz(KEY.CH_UP, v), 'canal+');
    assert.equal(faz(KEY.CH_DOWN, { ...v, barra: true, cursor: 'play' }), 'canal-');
  });
  it('◀▶ nunca trocam de canal', () => {
    for (const barra of [true, false]) assert.deepEqual([faz(KEY.LEFT, { ...v, barra }), faz(KEY.RIGHT, { ...v, barra })], ['mostrar', 'mostrar']);
  });
});

describe('quanto anda', () => {
  const DUAS_HORAS = 7_200_000;
  const segurar = (ms: number, cada: number, dur: number) => {
    let total = passoDoSalto(0, 0, dur);
    for (let t = 500; t <= ms; t += cada) total += passoDoSalto(t, t === 500 ? 500 : cada, dur);
    return total / 60_000;
  };
  it('um toque são 10 segundos', () => assert.equal(passoDoSalto(0, 0, DUAS_HORAS), 10_000));
  it('segurar 3 s num filme anda alguns minutos, não 47', () => {
    const min = segurar(3000, 50, DUAS_HORAS);
    assert.ok(min > 3 && min < 10, `${min} min`);
  });
  it('não depende de quantas repetições o aparelho manda', () => {
    assert.ok(Math.abs(segurar(3000, 50, DUAS_HORAS) - segurar(3000, 110, DUAS_HORAS)) < 1);
  });
  it('atravessa o filme inteiro em menos de 40 s', () => assert.ok(segurar(40_000, 50, DUAS_HORAS) > 120));
});

describe('episódio anterior e próximo', () => {
  it('as teclas de faixa pedem o episódio, com ou sem a barra', () => {
    for (const barra of [true, false]) {
      const s = { barra, cursor: null, aoVivo: false, segurada: false };
      assert.equal(acaoDaTecla(KEY.PREV, s), 'anterior');
      assert.equal(acaoDaTecla(KEY.NEXT, s), 'proximo');
    }
  });
});
