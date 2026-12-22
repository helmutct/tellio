import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { KEY } from './remote';
import { teclaNaTvAoVivo } from './teclasDaTvAoVivo';

const lista = (categoria: number, linha = 4) => ({ linha, categoria, categorias: 9 });

describe('teclas da TV ao vivo', () => {
  it('◀ na lista de uma categoria da direita vai à categoria anterior, não ao menu', () => {
    assert.deepEqual(teclaNaTvAoVivo(KEY.LEFT, 'tv-ch-4', lista(6)), { tipo: 'trocarDeCategoria', indice: 5 });
  });
  it('▶ na lista vai à próxima categoria; na última, fica', () => {
    assert.deepEqual(teclaNaTvAoVivo(KEY.RIGHT, 'tv-ch-0', lista(2)), { tipo: 'trocarDeCategoria', indice: 3 });
    assert.deepEqual(teclaNaTvAoVivo(KEY.RIGHT, 'tv-ch-0', lista(8)), { tipo: 'nada' });
  });
  it('◀ na lista da primeira categoria chega aos botões, como na fileira de cima', () => {
    assert.deepEqual(teclaNaTvAoVivo(KEY.LEFT, 'tv-ch-0', lista(0)), { tipo: 'irParaOGuia' });
  });
  it('▲ só sai da lista na primeira linha, e para a categoria escolhida', () => {
    assert.deepEqual(teclaNaTvAoVivo(KEY.UP, 'tv-ch-0', lista(3, 0)), { tipo: 'irParaACategoria' });
    assert.equal(teclaNaTvAoVivo(KEY.UP, 'tv-ch-5', lista(3, 5)), null);
  });
  it('▼ das categorias e dos botões entra na lista', () => {
    assert.deepEqual(teclaNaTvAoVivo(KEY.DOWN, 'tv-grp-all', lista(1)), { tipo: 'entrarNaLista' });
    assert.deepEqual(teclaNaTvAoVivo(KEY.DOWN, 'tv-guide-btn', lista(1)), { tipo: 'entrarNaLista' });
  });
  it('◀▶ na fileira de cima ficam com a navegação espacial', () => {
    assert.equal(teclaNaTvAoVivo(KEY.LEFT, 'tv-grp-news', lista(4)), null);
    assert.equal(teclaNaTvAoVivo(KEY.RIGHT, 'tv-fav-btn', lista(4)), null);
  });
  it('fora da tela de TV, nada', () => {
    assert.equal(teclaNaTvAoVivo(KEY.LEFT, 'gc-0-0', lista(4)), null);
  });
});
