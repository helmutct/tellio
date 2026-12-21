import type { PlayQuality } from './TvPlayer';

/** Monta o veredito de qualidade de UMA sintonia do Android.
 *
 * Pura e exportada para teste: o POST em si depende de token + rede, e o que
 * precisa de garantia é a FORMA — em especial o TTFF, que é a métrica da
 * queixa "demora muito para tocar", e `usedProxy`, que é o campo com que o
 * servidor promove o feed provado para TODOS os dispositivos.
 *
 * ⚠️ O TTFF É OMITIDO (nunca 0) quando não houve primeiro quadro, quando o
 * motor não registrou, ou quando a conta dá negativo — `Date.now()` pode andar
 * para trás (NTP, usuário mudando a hora), e o servidor rejeita negativo com
 * 422, o que derrubaria o veredito INTEIRO junto com o `usedProxy`. */
export function qualityFromAndroidPlay(o: {
  played: boolean;
  openStartAt: number;
  firstFrameAt?: number;
  usedProxy?: boolean;
  errorClass?: string;
  feedIdx?: number;
}): PlayQuality {
  // ⚠️ TESTE DE TIPO, NÃO DE TRUTHINESS. `openStartAt` truthy descartava o
  // instante 0 — legítimo se o relógio da base for o boot do processo. O
  // resultado só é aceito se for POSITIVO (ver abaixo), então um 0 espúrio já
  // é filtrado lá; aqui não se pode perder um começo legítimo.
  const dt = o.played && typeof o.firstFrameAt === 'number' && typeof o.openStartAt === 'number'
    ? o.firstFrameAt - o.openStartAt
    : undefined;
  return {
    played: o.played,
    usedProxy: o.usedProxy,
    errorClass: o.played ? undefined : o.errorClass,
    ttffMs: typeof dt === 'number' && dt > 0 ? dt : undefined,
    // ⚠️ 0 é significativo ("acertou de primeira"), então um default de 0
    // inventaria a melhor notícia possível para um motor que não informa.
    feedIdx: typeof o.feedIdx === 'number' && o.feedIdx >= 0 ? o.feedIdx : undefined,
  };
}
