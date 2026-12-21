import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatarData, horaCurta } from './formatoData';

describe('formatoData', () => {
  const t = 1766347200; // 2025-12-21T20:00:00Z
  it('a hora curta é a mesma de toLocaleTimeString', () => {
    assert.equal(horaCurta(t), new Date(t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
  });
  it('a data com idioma é a mesma de toLocaleDateString', () => {
    for (const idioma of ['pt-BR', 'es', 'en']) {
      assert.equal(
        formatarData(t, idioma, { day: 'numeric', month: 'long' }),
        new Date(t * 1000).toLocaleDateString(idioma, { day: 'numeric', month: 'long' }),
      );
    }
  });
});
