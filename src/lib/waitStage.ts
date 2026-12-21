/** O estágio da espera, derivado só do tempo decorrido.
 *
 * Existe porque a tela de espera era ESTÁTICA de 1 a 11 segundos: pôster,
 * spinner e "Sintonizando…" idênticos no segundo 1 e no segundo 11. Medido em
 * aparelho real (2026-09-01): 3,3 s · 4,4 s · 5,5 s · 11,0 s, todos com
 * `feedIdx=0` — o candidato CERTO demorando, não o app errando o palpite.
 *
 * Um spinner que não muda deixa de informar e vira ruído: o usuário não
 * distingue "está quase" de "travou", sai, e sair REINICIA a conexão — jogando
 * fora os segundos já pagos. A tela de espera acaba deixando o app mais lento.
 *
 * ⚠️ SÓ ESCALA RÓTULOS DE TEMPO — nunca inventa progresso. Não há como saber a
 * fração concluída de um `open()`, então uma barra que anda sozinha mentiria, e
 * o usuário aprende a desconfiar. "Almost there…" continua reservado ao
 * `buffering` real, sinalizado pelo motor.
 */
export type WaitStage = 'normal' | 'slow' | 'verySlow';

/** Limiares em ms. ⚠️ DERIVADOS DOS DADOS, não de gosto: a mediana geral
 *  medida é 1,6 s, e 3 dos 4 canais lentos ficaram entre 3,3 s e 5,5 s. Um
 *  limiar de 2 s dispararia no caso NORMAL e ensinaria a ignorar o aviso —
 *  exatamente o efeito que este módulo existe para evitar. */
const SLOW_MS = 4_000;
const VERY_SLOW_MS = 8_000;

export function waitStage(elapsedMs: number): WaitStage {
  // NaN/negativo (relógio andando para trás via NTP) conta como início: um
  // rótulo alarmante numa sintonia recém-começada seria pior que nenhum.
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return 'normal';
  if (elapsedMs >= VERY_SLOW_MS) return 'verySlow';
  if (elapsedMs >= SLOW_MS) return 'slow';
  return 'normal';
}

/** A chave de tradução do rótulo de espera. Extraída do JSX para ser testável —
 *  a ordem das prioridades é a regra, e ela já estava errada uma vez.
 *
 * ⚠️ O DEFEITO QUE ISTO CONSERTA, visto no aparelho: o ExoPlayer entra em
 * `STATE_BUFFERING` no instante em que abre, então `phase === 'buffering'` é
 * verdadeiro desde o segundo 1. Com o buffering tendo prioridade sobre o tempo,
 * o usuário lia **"Quase lá…" do segundo 1 ao segundo 11** — a pior mensagem
 * possível numa espera longa: promete conclusão iminente e não cumpre. Duas
 * vezes assim e ele deixa de acreditar em qualquer texto da tela.
 *
 * A ordem correta:
 *  1. `reconnecting` — o motor está DE FATO trocando de stream; o rótulo
 *     específico ("Tentando outro stream…") informa mais que qualquer genérico.
 *  2. o estágio de TEMPO, quando já passou do limiar — a espera longa é o fato
 *     dominante, venha de conexão ou de buffer.
 *  3. `buffering` cedo — honesto nos primeiros segundos: o buffer está mesmo
 *     enchendo e "quase lá" é verdade.
 *  4. `connecting`.
 */
export function labelFor(o: {
  phase: string;
  elapsedMs: number;
  healStage?: string | null;
}): string {
  if (o.phase === 'reconnecting') return `player.heal.${o.healStage ?? 'retry'}`;
  const stage = waitStage(o.elapsedMs);
  if (stage === 'verySlow') return 'player.verySlow';
  if (stage === 'slow') return 'player.slow';
  if (o.phase === 'buffering') return 'player.buffering';
  return 'player.connecting';
}
