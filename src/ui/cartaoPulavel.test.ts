import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { FOLGA_ALTO, FOLGA_LADO, propsDoCartao } from './cartaoPulavel';

describe('o cartão fora da tela pula layout e pintura', () => {
  it('no celular nada muda', () => {
    assert.deepEqual(propsDoCartao(5, 240, 420, 24, true), {});
  });
  it('reserva a largura do cartão, que o trilho usa como passo', () => {
    const p = propsDoCartao(10, 240, 360, 24, false);
    assert.equal(p.className, 'hq-cartao');
    assert.equal((p.style as Record<string, string>)['--cw'], '240px');
    assert.equal((p.style as Record<string, string>)['--ch'], '360px');
  });
  it('a folga cabe o zoom (1,09) e o anel (3 px) do cartão focado', () => {
    for (const [w, h] of [[240, 420], [224, 177]]) {
      assert.ok(FOLGA_LADO >= (w * 0.09) / 2 + 3, `lado ${w}`);
      assert.ok(FOLGA_ALTO >= (h * 0.09) / 2 + 3, `alto ${h}`);
    }
  });
  it('a folga não muda o layout: o padding é anulado pela margem, e o vão fica', () => {
    const px = (s: string) => s.split(' ').map((x) => Number(x.replace('px', '')));
    for (const vao of [20, 24]) {
      const [pt, pl] = px(propsDoCartao(3, 240, 420, vao, false).style!.padding as string);
      const [mt, mr, mb, ml] = px(propsDoCartao(3, 240, 420, vao, false).style!.margin as string);
      assert.equal(pt + mt, 0); assert.equal(pt + mb, 0); assert.equal(pl + mr, 0);
      assert.equal(pl + ml, vao, 'o vão entre cartões continua o mesmo');
      assert.ok(vao >= FOLGA_LADO, 'a folga cabe no vão: o cartão seguinte não pinta sobre o anel');
      const [, , , ml0] = px(propsDoCartao(0, 240, 420, vao, false).style!.margin as string);
      assert.equal(pl + ml0, 0, 'o primeiro cartão não ganha vão');
    }
  });
  it('a regra CSS existe e usa as duas medidas', () => {
    const css = readFileSync(new URL('../global.css', import.meta.url), 'utf8');
    const regra = css.slice(css.indexOf('.hq-cartao {'));
    assert.ok(regra.startsWith('.hq-cartao {'), 'a regra .hq-cartao sumiu do global.css');
    assert.match(regra.slice(0, regra.indexOf('}')), /content-visibility:\s*auto;[\s\S]*auto var\(--cw\) auto var\(--ch\)/);
  });
});
