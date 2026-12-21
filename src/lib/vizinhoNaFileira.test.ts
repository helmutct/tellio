import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { vizinhoNaFileira } from './vizinhoNaFileira';

const fileira = (prefixo: string, n: number) => Array.from({ length: n }, (_, i) => ({ focusKey: `${prefixo}-${i}` }));
type Irmaos = Parameters<ReturnType<typeof vizinhoNaFileira>>[2];

describe('o vizinho na fileira, sem medir', () => {
  const irmaos = fileira('cr3', 5) as unknown as Irmaos;
  const vai = vizinhoNaFileira('cr3');
  it('direita e esquerda vão ao índice ao lado', () => {
    assert.equal(vai('right', 'cr3-2', irmaos)?.focusKey, 'cr3-3');
    assert.equal(vai('left', 'cr3-2', irmaos)?.focusKey, 'cr3-1');
  });
  it('nas bordas, e para cima e para baixo, devolve null: a Norigin decide entre as fileiras', () => {
    assert.equal(vai('left', 'cr3-0', irmaos), null);
    assert.equal(vai('right', 'cr3-4', irmaos), null);
    assert.equal(vai('up', 'cr3-2', irmaos), null);
    assert.equal(vai('down', 'cr3-2', irmaos), null);
  });
  it('não confunde fileiras de prefixo parecido', () => {
    const outra = fileira('cr30', 3) as unknown as Irmaos;
    assert.equal(vai('right', 'cr30-0', outra), null);
    assert.equal(vizinhoNaFileira('ch-1')('right', 'ch-1-0', fileira('ch-1', 2) as unknown as Irmaos)?.focusKey, 'ch-1-1');
  });
});
