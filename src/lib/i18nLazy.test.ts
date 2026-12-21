/**
 * 7 dicionários construídos em toda abertura, para nada.
 *
 * MEDIDO: os 8 dicionários pesam 77,6 KB do bundle (12,5%), construindo com e
 * sem. E construí-los como literais JS custa **32,9 ms** contra **6,0 ms** via
 * `JSON.parse` — o V8 parseia JSON muito mais rápido que a mesma estrutura como
 * código. Numa TV armv7 (5-10× mais lenta) são ~165-330 ms em TODA abertura,
 * para montar 7 dicionários que aquela sessão nunca usa.
 *
 * ⚠️ CORTAR LOCALES NÃO ERA OPÇÃO, e eu quase descartei o problema por isso: o
 * seletor de idioma está em Settings, na TV, sem gate de plataforma, e a conta
 * também define o locale remotamente (`fetchAccountLocale`). Adiar o parse
 * preserva a feature inteira.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { LOCALES, setLocaleManual, t } from './i18n';
import { corpo } from './testSource';

describe('todo locale ainda traduz', () => {
  // ⚠️ A ASSERÇÃO QUE IMPORTA: se o parse preguiçoso falhar, `t()` cai em
  // inglês — silenciosamente. O app não quebra, só fica todo em EN. Sem este
  // teste, a regressão seria invisível para qualquer coisa que não seja um
  // humano olhando a tela num idioma que não fala.
  const amostra = ['home.liveNow', 'set.back', 'home.retry', 'player.play', 'live.favorites'];

  for (const loc of LOCALES) {
    it(`${loc} devolve texto traduzido`, () => {
      setLocaleManual(loc);
      for (const k of amostra) {
        const v = t(k);
        assert.ok(v && v !== k, `${loc}/${k} não traduziu (devolveu "${v}")`);
      }
    });
  }

  it('locales diferentes dão textos diferentes', () => {
    // ⚠️ Sem isto, um parse quebrado em TODOS os 7 passaria: cada `t()` cairia
    // em EN, que é "texto traduzido" pela asserção acima. O que prova que o
    // dicionário certo foi carregado é a DIFERENÇA entre eles.
    const vistos = new Set<string>();
    for (const loc of LOCALES) { setLocaleManual(loc); vistos.add(t('home.liveNow')); }
    assert.ok(
      vistos.size >= 6,
      `só ${vistos.size} textos distintos em ${LOCALES.length} locales — os `
        + 'dicionários preguiçosos não estão sendo carregados, tudo caiu em EN',
    );
  });

  it('um idioma sobrevive à troca de ida e volta', () => {
    setLocaleManual('pt');
    const pt1 = t('home.liveNow');
    setLocaleManual('ja');
    setLocaleManual('pt');
    assert.equal(t('home.liveNow'), pt1, 'o cache de parse corrompeu na segunda visita');
  });
});

describe('o parse é mesmo preguiçoso', () => {
  it('só o inglês é um objeto literal', () => {
    const src = corpo('lib/i18n.ts');
    assert.ok(/const EN: Dict = \{/.test(src), 'EN deixou de ser literal — ele é o fallback de `t()`');
    for (const loc of ['PT', 'ES', 'HI', 'JA', 'KO', 'FR', 'DE']) {
      assert.ok(
        new RegExp(`const ${loc}_JSON = '`).test(src),
        `${loc} voltou a ser um literal JS — +~5 ms por locale em toda abertura`,
      );
    }
  });

  it('um JSON malformado cai em EN, não derruba o app', () => {
    // ⚠️ `t()` é chamado em todo render. Uma exceção aqui seria tela branca.
    const src = corpo('lib/i18n.ts');
    assert.ok(/try \{ d = JSON\.parse\(raw\) as Dict; \} catch \{ d = \{\}; \}/.test(src),
      'o parse não está protegido — um JSON quebrado derruba toda chamada de t()');
  });

  it('o resultado é cacheado', () => {
    // Sem cache, `t()` parsearia o dicionário inteiro a CADA chamada — muito
    // pior que o problema original.
    const src = corpo('lib/i18n.ts');
    assert.ok(/PARSED\[loc\] = d;/.test(src), 'o dicionário parseado não é guardado');
  });
});
