import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { esquerdaAbreOMenu } from './esquerdaAbreOMenu';

describe('◀ abre o menu lateral', () => {
  it('na borda esquerda do conteúdo', () => {
    assert.equal(esquerdaAbreOMenu(false, { borda: true }, false), true);
  });
  it('não no meio do conteúdo', () => {
    assert.equal(esquerdaAbreOMenu(false, { borda: false }, false), false);
  });
  it('sem nada focado, para a pessoa não ficar presa', () => {
    assert.equal(esquerdaAbreOMenu(false, null, false), true);
  });
  it('nunca com um ◀ que a tela já usou, nem no quadro em que o foco some', () => {
    assert.equal(esquerdaAbreOMenu(true, null, false), false);
    assert.equal(esquerdaAbreOMenu(true, { borda: true }, false), false);
  });
  it('nunca com uma tela cheia por cima do menu (o guia)', () => {
    assert.equal(esquerdaAbreOMenu(false, { borda: true }, true), false);
    assert.equal(esquerdaAbreOMenu(false, null, true), false);
  });
});
