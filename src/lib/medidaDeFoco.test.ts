/**
 * `medidaDeFoco` tem de dar EXATAMENTE o número que a Norigin daria, com muito
 * menos leituras de layout — e não pode guardar nada de uma rajada para outra.
 *
 * A referência abaixo é cópia literal de `getRect`/`measureLayout` de
 * norigin-spatial-navigation-core 3.3.0 (não exportadas). Se a biblioteca
 * mudar a conta, esta cópia tem de mudar junto.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { medidaAdiada, medidaDeFoco, medir, type NoMedivel } from './medidaDeFoco';

let leituras = 0;

class No implements NoMedivel {
  parentElement: No | null = null;
  constructor(
    private _op: No | null,
    private _l: number, private _t: number, private _w: number, private _h: number,
    private _sl = 0, private _st = 0,
  ) {}
  get offsetParent() { leituras++; return this._op; }
  get offsetLeft() { leituras++; return this._l; }
  get offsetTop() { leituras++; return this._t; }
  get offsetWidth() { leituras++; return this._w; }
  get offsetHeight() { leituras++; return this._h; }
  get scrollLeft() { leituras++; return this._sl; }
  get scrollTop() { leituras++; return this._st; }
  rolar(top: number) { this._st = top; }
}

// ── cópia da Norigin 3.3.0 ──────────────────────────────────────────────────
function getRect(node: NoMedivel) {
  let offsetParent = node.offsetParent as NoMedivel | null;
  const height = node.offsetHeight;
  const width = node.offsetWidth;
  let left = node.offsetLeft;
  let top = node.offsetTop;
  while (offsetParent) {
    left += offsetParent.offsetLeft - offsetParent.scrollLeft;
    top += offsetParent.offsetTop - offsetParent.scrollTop;
    offsetParent = offsetParent.offsetParent as NoMedivel | null;
  }
  return { height, left, top, width };
}
function measureLayout(node: NoMedivel) {
  const relativeNode = node && (node.parentElement as NoMedivel | null);
  if (node && relativeNode) {
    const relativeRect = getRect(relativeNode);
    const { height, left, top, width } = getRect(node);
    return { x: left - relativeRect.left, y: top - relativeRect.top, width, height, left, top, right: left + width, bottom: top + height };
  }
  return { x: 0, y: 0, width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 };
}
// ─────────────────────────────────────────────────────────────────────────────

/** Uma Home: canvas → rota (rola) → seção → fileira → N cards, cada um num wrapper. */
function montarFileira(n: number, rolagem = 0) {
  const canvas = new No(null, 0, 0, 1920, 1080);
  const rota = new No(canvas, 120, 540, 1800, 540, 0, rolagem);
  const secao = new No(rota, 0, 800, 1800, 500);
  const trilho = new No(secao, 0, 60, 12000, 420);
  trilho.parentElement = secao;
  const cards = Array.from({ length: n }, (_, i) => {
    const wrapper = new No(trilho, i * 264, 0, 240, 400);
    wrapper.parentElement = trilho;
    const card = new No(trilho, i * 264, 0, 240, 400);
    card.parentElement = wrapper;
    return card;
  });
  return { rota, cards };
}

describe('medidaDeFoco', () => {
  it('dá o mesmo resultado que a Norigin, campo a campo', () => {
    const { cards } = montarFileira(12, 333);
    for (const c of cards) assert.deepEqual(medir(c), measureLayout(c));
  });

  it('nó sem pai, ou nulo, mede zero como na Norigin', () => {
    const solto = new No(null, 5, 5, 10, 10);
    assert.deepEqual(medir(solto), measureLayout(solto));
    assert.deepEqual(medir(null), { x: 0, y: 0, width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 });
  });

  it('medir uma fileira de 28 cards lê o layout uma fração das vezes', () => {
    const { cards } = montarFileira(28);
    leituras = 0;
    for (const c of cards) measureLayout(c);
    const antes = leituras;
    leituras = 0;
    for (const c of cards) medir(c);
    const depois = leituras;
    assert.ok(depois * 3 < antes, `esperava ao menos 3× menos leituras: Norigin ${antes}, aqui ${depois}`);
  });

  it('não guarda nada de uma rajada para a outra', async () => {
    const { rota, cards } = montarFileira(3, 0);
    const antes = medir(cards[1]).top;
    rota.rolar(200);
    await Promise.resolve();
    await Promise.resolve();
    const depois = medir(cards[1]).top;
    assert.equal(depois, antes - 200, 'a rolagem da rota tem de aparecer na medida seguinte');
    assert.deepEqual(medir(cards[1]), measureLayout(cards[1]));
  });

  it('a medida do registro não lê o layout até alguém ler um campo', async () => {
    const { cards } = montarFileira(28, 0);
    await Promise.resolve();
    leituras = 0;
    const medidas = await Promise.all(cards.map((node) => medidaDeFoco.measureLayout({ node } as never)));
    assert.equal(leituras, 0, 'registrar 28 cards não pode tocar no layout');
    assert.equal(medidas[3].node, cards[3], 'o nó vai junto, como na Norigin');
    const { node: _n, ...campos } = { ...medidas[3] };
    assert.deepEqual(campos, measureLayout(cards[3]), 'lida, é a mesma medida da Norigin');
  });

  it('adiada, mede o momento da leitura e depois não muda', async () => {
    const { rota, cards } = montarFileira(3, 0);
    const m = medidaAdiada(cards[1]);
    rota.rolar(120);
    await Promise.resolve();
    const lida = m.top;
    assert.equal(lida, measureLayout(cards[1]).top, 'lê o layout de agora, não o do registro');
    rota.rolar(400);
    await Promise.resolve();
    assert.equal(m.top, lida, 'uma vez lida, a medida fica');
    assert.equal(m.bottom, lida + m.height);
  });
});
