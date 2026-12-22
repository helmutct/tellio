/** O Voltar devolve a pessoa ao item que ela abriu, e o controle alcança tudo. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { corpo } from '../lib/testSource';

describe('voltar ao lugar', () => {
  const app = corpo('App.tsx');
  it('toda tela que abre algo recebe o item a restaurar', () => {
    assert.equal(app.match(/restoreFocus=\{restaurar\}/g)?.length, 7, 'ficha, ator, início, filmes, séries, busca e Tú');
  });
  it('a busca não escreve por cima do endereço da página seguinte', () => {
    assert.match(app, /startsWith\('\/search'\)\) navHistory\.replace/);
  });
  it('o foco é guardado na página que se deixa', () => {
    const h = corpo('lib/nav/history.ts');
    assert.ok(h.indexOf('replaceState({ foco }') > 0 && h.indexOf('replaceState({ foco }') < h.indexOf('pushState(null'));
  });
  it('filmes e séries voltam na mesma categoria; a série, na mesma temporada', () => {
    assert.match(corpo('screens/VodScreen.tsx'), /x\.category_id === voltando\?\.cat/);
    assert.match(corpo('screens/TitleScreen.tsx'), /voltou\.current \? temporadaAberta\.get/);
  });
});

describe('tudo se alcança pelo controle', () => {
  it('a tela Tú só foca chaves que existem', () => {
    for (const f of ['App.tsx', 'screens/You.tsx']) assert.doesNotMatch(corpo(f), /you-(fav|rec)-0/, 'nenhum item tem essa chave: a tela abre sem foco');
  });
  it('na TV ao vivo, as setas seguem lib/teclasDaTvAoVivo (testada lá)', () => {
    assert.match(corpo('screens/Tv.tsx'), /teclaNaTvAoVivo\(e\.keyCode/);
  });
  it('em filmes e séries, ▲ da primeira fileira volta à categoria escolhida', () => {
    assert.match(corpo('screens/VodScreen.tsx'), /naPrimeiraFileira\(getCurrentFocusKey\(\)/);
  });
});
