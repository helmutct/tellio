import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CORES_CLASSIND, descritoresLegiveis, idadeMinima, lerClassificacao } from './classificacao';

const cor = (rotulo: string, regiao: string) => lerClassificacao(rotulo, regiao)?.cor ?? null;

describe('a classificação etária', () => {
  it('no Brasil, as cores oficiais da ClassInd, faixa a faixa', () => {
    assert.equal(cor('L', 'BR'), CORES_CLASSIND.livre);
    assert.equal(cor('6', 'BR'), CORES_CLASSIND[6]);
    assert.equal(cor('10', 'BR'), CORES_CLASSIND[10]);
    assert.equal(cor('12', 'BR'), CORES_CLASSIND[12]);
    assert.equal(cor('14', 'BR'), CORES_CLASSIND[14]);
    assert.equal(cor('16', 'BR'), CORES_CLASSIND[16]);
    assert.equal(cor('18', 'BR'), CORES_CLASSIND[18]);
    assert.deepEqual(CORES_CLASSIND, {
      livre: '#00A651', 6: '#E43493', 10: '#0095DA', 12: '#FBC115', 14: '#F58220', 16: '#EC1D25', 18: '#000000',
    }, 'as cores são fixas pelo guia: não podem variar de tom');
  });

  it('a autoclassificação brasileira ("A16") é a mesma faixa', () => {
    assert.equal(idadeMinima('A16', 'BR'), 16);
    assert.equal(idadeMinima('AL', 'BR'), 0);
  });

  it('"A" muda de sentido com o país: livre na Espanha, adulto na Índia', () => {
    assert.equal(idadeMinima('A', 'ES'), 0);
    assert.equal(idadeMinima('A', 'IN'), 18);
    assert.equal(idadeMinima('TP', 'ES'), 0);
    assert.equal(idadeMinima('TP', 'FR'), 0);
  });

  it('cada país do app lê os rótulos que o TMDB manda', () => {
    const casos: Array<[string, string, number | null]> = [
      ['G', 'US', 0], ['PG', 'US', 10], ['PG-13', 'US', 13], ['R', 'US', 17], ['NC-17', 'US', 18],
      ['TV-Y', 'US', 0], ['TV-Y7', 'US', 7], ['TV-PG', 'US', 10], ['TV-14', 'US', 14], ['TV-MA', 'US', 17],
      ['7', 'ES', 7], ['7i', 'ES', 7], ['Ai', 'ES', 0], ['12', 'ES', 12], ['16', 'ES', 16], ['18', 'ES', 18], ['X', 'ES', 18], ['ERI', 'ES', 0],
      ['0', 'DE', 0], ['6', 'DE', 6], ['16', 'DE', 16],
      ['U/A 7+', 'IN', 7], ['UA', 'IN', 12], ['U/A 13+', 'IN', 13], ['U/A 16+', 'IN', 16], ['U', 'IN', 0], ['S', 'IN', 18],
      ['G', 'JP', 0], ['PG12', 'JP', 12], ['R15+', 'JP', 15], ['R18+', 'JP', 18],
      ['ALL', 'KR', 0], ['15', 'KR', 15], ['19', 'KR', 19], ['Restricted Screening', 'KR', 19],
    ];
    for (const [r, p, n] of casos) assert.equal(idadeMinima(r, p), n, `${r} em ${p}`);
  });

  it('sem classificação, ou letra que o país não define, fica neutro em vez de chutado', () => {
    assert.equal(lerClassificacao('NR', 'US')?.cor, null);
    assert.equal(lerClassificacao('Exempt', 'KR')?.cor, null);
    assert.equal(lerClassificacao('A', 'BR')?.cor, null);
    assert.equal(lerClassificacao('', 'BR'), null);
    assert.equal(lerClassificacao(null, 'BR'), null);
  });

  it('um número explícito vale em qualquer país', () => {
    assert.equal(idadeMinima('+16', 'AR'), 16);
    assert.equal(idadeMinima('M/12', 'PT'), 12);
    assert.equal(idadeMinima('SAM 13', 'AR'), 13);
  });

  it('a escala de cor segue a idade, como a da ClassInd', () => {
    assert.equal(cor('PG-13', 'US'), CORES_CLASSIND[12]);
    assert.equal(cor('R', 'US'), CORES_CLASSIND[16]);
    assert.equal(cor('TV-MA', 'US'), CORES_CLASSIND[16]);
    assert.equal(cor('NC-17', 'US'), CORES_CLASSIND[18]);
    assert.equal(cor('7', 'ES'), CORES_CLASSIND[6]);
    assert.equal(cor('15', 'KR'), CORES_CLASSIND[14]);
  });

  it('o rótulo mostrado é o do país, sem tradução', () => {
    assert.equal(lerClassificacao(' PG-13 ', 'US')?.rotulo, 'PG-13');
    assert.equal(lerClassificacao('U/A 13+', 'IN')?.rotulo, 'U/A 13+');
  });

  it('os descritores no termo oficial do país, sem repetir, no máximo quatro', () => {
    assert.deepEqual(descritoresLegiveis(['Violence', 'Legal Drugs', 'Inappropriate Language'], 'BR', 'BR'),
      ['Violência', 'Drogas lícitas', 'Linguagem imprópria']);
    assert.deepEqual(descritoresLegiveis(['Shocking Content', 'Violence'], 'BR', 'BR'), ['Violência'],
      'o guia manda trocar o termo antigo pelo atual: os dois viram um');
    assert.deepEqual(descritoresLegiveis(['Violence', 'Threat', 'Injury'], 'DE', 'DE'), ['Gewalt', 'Bedrohung', 'Verletzung']);
    assert.deepEqual(descritoresLegiveis(['D', 'L', 'S', 'V', 'FV'], 'US', 'US').length, 4);
  });

  it('descritor de outro país não aparece: a classificação reserva americana não fala inglês numa tela em espanhol', () => {
    assert.deepEqual(descritoresLegiveis(['V'], 'US', 'ES'), []);
    assert.deepEqual(descritoresLegiveis([], 'BR', 'BR'), []);
    assert.deepEqual(descritoresLegiveis(null, 'BR', 'BR'), []);
  });

  it('um descritor que a tabela não conhece aparece como veio, em vez de sumir', () => {
    assert.deepEqual(descritoresLegiveis(['Something New'], 'BR', 'BR'), ['Something New']);
  });
});
