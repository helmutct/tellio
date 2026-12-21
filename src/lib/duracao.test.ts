import assert from 'node:assert/strict';
import { it } from 'node:test';
import { duracaoCurta } from './duracao';

it('a duração curta: horas e minutos, sem zero sobrando', () => {
  assert.equal(duracaoCurta(97), '1h 37m');
  assert.equal(duracaoCurta(45), '45m');
  assert.equal(duracaoCurta(120), '2h');
  assert.equal(duracaoCurta(0), null);
  assert.equal(duracaoCurta(null), null);
});
