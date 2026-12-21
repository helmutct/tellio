import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { posterNoTamanho } from './tamanhoDoPoster';

describe('posterNoTamanho', () => {
  it('reduz o 600×900 do provedor ao tamanho do card', () => {
    assert.equal(
      posterNoTamanho('https://image.tmdb.org/t/p/w600_and_h900_bestv2/abc.jpg', 240),
      'https://image.tmdb.org/t/p/w342/abc.jpg',
    );
  });
  it('reduz original e w500', () => {
    assert.equal(posterNoTamanho('https://image.tmdb.org/t/p/original/a.jpg', 240), 'https://image.tmdb.org/t/p/w342/a.jpg');
    assert.equal(posterNoTamanho('http://image.tmdb.org/t/p/w500/a.jpg', 240), 'http://image.tmdb.org/t/p/w342/a.jpg');
  });
  it('nunca aumenta o que já é pequeno', () => {
    assert.equal(posterNoTamanho('https://image.tmdb.org/t/p/w185/a.jpg', 240), 'https://image.tmdb.org/t/p/w185/a.jpg');
  });
  it('no celular pede o tamanho maior', () => {
    assert.equal(posterNoTamanho('https://image.tmdb.org/t/p/original/a.jpg', 500), 'https://image.tmdb.org/t/p/w500/a.jpg');
  });
  it('outro servidor fica como veio', () => {
    const u = 'https://static.exemplo.test/capas/w600_and_h900_bestv2/a.jpg';
    assert.equal(posterNoTamanho(u, 240), u);
  });
});
