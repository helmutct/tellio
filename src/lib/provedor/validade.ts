/**
 * Quando reler a lista e o que avisar sobre a assinatura. Só contas, sem rede.
 *
 * O app não renova nada: quem renova é a pessoa, com o provedor. Aqui se decide
 * quando perguntar de novo, para a renovação aparecer sozinha.
 */
import type { Lista } from './fonte';

const H = 3600;
export const CANAIS_VELHOS_S = 6 * H;
const CONTA_VELHA_S = 6 * H;
const CONTA_COM_AVISO_S = H / 2;
const AVISA_ANTES_S = 7 * 24 * H;

type Conta = Pick<Lista, 'vence' | 'situacao' | 'contaEm' | 'atualizadaEm'>;
export type Aviso = 'vencendo' | 'vencida' | 'inativa' | 'recusada';

export function avisoDaConta(l: Conta | null, agora: number): Aviso | null {
  if (!l) return null;
  // Relógio adiantado ou dias de tolerância: se o provedor disse que vale depois da data, vale.
  const valeu = (l.situacao ?? 'ok') === 'ok' && !!l.vence && (l.contaEm ?? 0) > l.vence;
  if (l.vence && l.vence <= agora) return valeu ? null : 'vencida';
  if (l.situacao === 'inativa' || l.situacao === 'recusada') return l.situacao;
  return l.vence && l.vence - agora <= AVISA_ANTES_S ? 'vencendo' : null;
}

/** Com aviso na tela a conta é relida mais vezes: a pessoa pode ter acabado de renovar. */
export function oQueReler(l: Conta, agora: number): { conta: boolean; canais: boolean } {
  return {
    conta: agora - (l.contaEm ?? 0) > (avisoDaConta(l, agora) ? CONTA_COM_AVISO_S : CONTA_VELHA_S),
    canais: agora - (l.atualizadaEm ?? 0) > CANAIS_VELHOS_S,
  };
}
