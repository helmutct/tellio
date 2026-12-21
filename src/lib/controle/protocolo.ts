/** O que o celular pede e o que a TV responde. */
export const TECLAS = ['cima', 'baixo', 'esquerda', 'direita', 'ok', 'voltar'] as const;
export const ACOES = ['tocar', 'avancar', 'recuar', 'canal+', 'canal-', 'volume+', 'volume-', 'mudo'] as const;
export type Tecla = typeof TECLAS[number];
export type Acao = typeof ACOES[number];

export type Comando =
  | { op: 'parear'; nome: string }
  | { op: 'estado' }
  | { op: 'tecla'; tecla: Tecla }
  | { op: 'acao'; acao: Acao }
  | { op: 'texto'; texto: string }
  | { op: 'lista'; link?: string; servidor?: string; usuario?: string; senha?: string }
  | { op: 'tmdb'; chave: string }
  | { op: 'levar' };

export interface EstadoDaTv {
  tela: 'lista' | 'navegar' | 'player';
  titulo: string;
  tocando: boolean;
  aoVivo: boolean;
  pos: number;
  dur: number;
}
export type Resposta =
  | { ok: true; id?: string; chave?: string; sessao?: string; estado?: EstadoDaTv & { temLista: boolean; temTmdb: boolean }; lista?: { link: string } }
  | { ok: false; erro: string; sessao?: string };

/** O corpo que viaja: de quem é e o resto cifrado. */
export interface Envelope { q: string; c: string }
export const CONVITE = 'qr';
export const MAXIMO = 64 * 1024;
