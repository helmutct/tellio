/**
 * O que cada tecla faz enquanto um vídeo está na tela.
 *
 * Segue a página do Google "Playback controls on TV", que pede o mesmo
 * comportamento em todo app de Android TV: OK pausa e mostra a barra, ◀▶ andam
 * alguns segundos, segurar ◀▶ percorre, ▲▼ mostram a barra sem pausar.
 */
import { KEY } from './remote';
import type { Cursor } from './playerControls';

export type AcaoDaTecla =
  | 'sair' | 'esconder' | 'mostrar' | 'nada'
  | 'alternar' | 'tocar' | 'pausar' | 'avancar' | 'recuar' | 'proximo' | 'anterior'
  | 'canal+' | 'canal-'
  | 'entrarNaBarra' | 'sairDaBarra' | 'botaoAnterior' | 'botaoSeguinte' | 'ativar';

export interface Situacao {
  /** A barra está na tela. */
  barra: boolean;
  /** Botão focado; `null` = linha do tempo (filme) ou só assistindo (ao vivo). */
  cursor: Cursor;
  aoVivo: boolean;
  /** A tecla está sendo segurada, não é um toque novo. */
  segurada: boolean;
}

export function acaoDaTecla(code: number, s: Situacao): AcaoDaTecla {
  const ok = code === KEY.ENTER || code === KEY.SPACE;
  // Com o foco em ⏪ ou ⏩, o OK é a própria tecla de andar, inclusive segurado.
  if (s.barra && ok && s.cursor === 'rewind') return 'recuar';
  if (s.barra && ok && s.cursor === 'forward') return 'avancar';

  // Só andar se repete. Segurar OK pausava e tocava vinte vezes por segundo.
  const anda = code === KEY.LEFT || code === KEY.RIGHT || code === KEY.FF || code === KEY.RW;
  if (s.segurada && !anda) return 'nada';

  // Voltar esconde o que estiver na tela, de uma vez; com a tela limpa, sai.
  if (code === KEY.BACK) return s.barra ? 'esconder' : 'sair';
  if (code === KEY.STOP) return 'sair';

  // Teclas dedicadas: um significado só, com ou sem barra.
  if (code === KEY.PLAY) return 'tocar';
  if (code === KEY.PAUSE) return 'pausar';
  if (code === KEY.PLAYPAUSE) return 'alternar';
  if (code === KEY.FF) return s.aoVivo ? 'mostrar' : 'avancar';
  if (code === KEY.RW) return s.aoVivo ? 'mostrar' : 'recuar';
  if (code === KEY.NEXT) return 'proximo';
  if (code === KEY.PREV) return 'anterior';
  if (code === KEY.CH_UP) return s.aoVivo ? 'canal+' : 'mostrar';
  if (code === KEY.CH_DOWN) return s.aoVivo ? 'canal-' : 'mostrar';

  // Num botão da barra.
  if (s.barra && s.cursor !== null) {
    if (code === KEY.LEFT) return 'botaoAnterior';
    if (code === KEY.RIGHT) return 'botaoSeguinte';
    if (code === KEY.UP || code === KEY.DOWN) return 'sairDaBarra';
    return ok ? 'ativar' : 'mostrar';
  }

  if (ok) return 'alternar';
  if (code === KEY.LEFT) return s.aoVivo ? 'mostrar' : 'recuar';
  if (code === KEY.RIGHT) return s.aoVivo ? 'mostrar' : 'avancar';
  // Ao vivo e sem barra, ▲▼ trocam de canal: nem todo controle tem CH±.
  if (code === KEY.UP) return s.aoVivo && !s.barra ? 'canal+' : 'mostrar';
  if (code === KEY.DOWN) return s.barra ? 'entrarNaBarra' : s.aoVivo ? 'canal-' : 'mostrar';
  return 'mostrar';
}

export const PASSO_MS = 10_000;

/**
 * Quanto andar a cada evento da tecla. Um toque vale sempre 10 s. Segurando, a
 * velocidade cresce com o tempo até atravessar o título em uns 25 s; depende do
 * relógio, não de quantas repetições o aparelho manda.
 */
export function passoDoSalto(seguradaMs: number, desdeAnteriorMs: number, duracaoMs: number): number {
  if (seguradaMs <= 0) return PASSO_MS;
  const maxima = Math.max(60, duracaoMs / 25_000);
  const velocidade = Math.min(maxima, 30 + (seguradaMs / 4000) * (maxima - 30));
  return Math.round(velocidade * Math.min(desdeAnteriorMs, 200));
}
