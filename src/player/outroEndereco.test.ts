import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { tentarOutroEndereco } from './outroEndereco';

const base = { aoVivo: false, jaTocou: false, indice: 0, total: 2, trocando: false };

describe('um endereço falhou: tentar o próximo?', () => {
  it('filme que ainda não tocou tenta a outra versão', () => {
    assert.equal(tentarOutroEndereco(base), true);
  });

  it('filme que já tocou não troca de versão no meio', () => {
    assert.equal(
      tentarOutroEndereco({ ...base, jaTocou: true }),
      false,
      'trocou de versão no meio do filme: outro idioma, e do ponto em que a pessoa abriu',
    );
  });

  it('canal ao vivo troca de endereço mesmo depois de tocar', () => {
    assert.equal(tentarOutroEndereco({ ...base, aoVivo: true, jaTocou: true }), true);
  });

  it('sem próximo endereço, ou já trocando, mostra o erro', () => {
    assert.equal(tentarOutroEndereco({ ...base, indice: 1 }), false);
    assert.equal(tentarOutroEndereco({ ...base, trocando: true }), false);
  });
});
