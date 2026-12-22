import assert from 'node:assert/strict';
import { it } from 'node:test';
import { nomeDaLingua, nomeDoPais } from './nomesDeLugar';

it('país e língua no idioma do app, e o que veio quando não dá para traduzir', () => {
  assert.equal(nomeDoPais('US', 'es'), 'Estados Unidos');
  assert.equal(nomeDoPais('de', 'pt'), 'Alemanha');
  assert.equal(nomeDaLingua('en', 'es'), 'Inglés');
  assert.equal(nomeDaLingua('ko', 'pt'), 'Coreano');
  assert.equal(nomeDoPais('??', 'es', 'Somewhere'), 'Somewhere');
  assert.equal(nomeDaLingua('xx-zz-invalid!', 'es'), 'XX-ZZ-INVALID!');
});
