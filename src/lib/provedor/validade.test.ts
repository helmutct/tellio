import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { avisoDaConta, CANAIS_VELHOS_S, oQueReler } from './validade';

const T = 1_800_000_000, DIA = 86_400;
const conta = (d: object) => ({ vence: T + 90 * DIA, situacao: 'ok' as const, contaEm: T, atualizadaEm: T, ...d });

describe('o aviso da assinatura', () => {
  it('cala quando está longe, quando não vence e sem lista', () => {
    assert.equal(avisoDaConta(conta({}), T), null);
    assert.equal(avisoDaConta(conta({ vence: null }), T), null);
    assert.equal(avisoDaConta(null, T), null);
  });
  it('avisa na última semana e depois de vencer', () => {
    assert.equal(avisoDaConta(conta({ vence: T + 8 * DIA }), T), null);
    assert.equal(avisoDaConta(conta({ vence: T + 4 * DIA }), T), 'vencendo');
    assert.equal(avisoDaConta(conta({ vence: T - 1, contaEm: T - DIA }), T), 'vencida');
  });
  it('acredita no provedor quando ele diz que vale depois da data', () => {
    assert.equal(avisoDaConta(conta({ vence: T - DIA, contaEm: T }), T), null);
    assert.equal(avisoDaConta(conta({ vence: T - DIA, contaEm: T, situacao: 'inativa' }), T), 'vencida');
  });
  it('avisa conta bloqueada antes da data', () => {
    assert.equal(avisoDaConta(conta({ situacao: 'recusada' }), T), 'recusada');
    assert.equal(avisoDaConta(conta({ situacao: 'inativa', vence: null }), T), 'inativa');
  });
});

describe('quando reler', () => {
  it('nada enquanto está fresco; tudo quando nunca leu', () => {
    assert.deepEqual(oQueReler(conta({}), T + 60), { conta: false, canais: false });
    assert.deepEqual(oQueReler(conta({ contaEm: undefined, atualizadaEm: null }), T), { conta: true, canais: true });
  });
  it('canais de 6 em 6 horas, como o servidor fazia', () => {
    assert.equal(oQueReler(conta({}), T + CANAIS_VELHOS_S).canais, false);
    assert.equal(oQueReler(conta({}), T + CANAIS_VELHOS_S + 1).canais, true);
  });
  it('com aviso, pergunta pela conta de meia em meia hora', () => {
    assert.equal(oQueReler(conta({}), T + 2000).conta, false);
    assert.equal(oQueReler(conta({ vence: T + 4 * DIA }), T + 2000).conta, true);
  });
});
