/**
 * Quem pode falar com a TV. Não conhece rede nem tela: recebe um texto, devolve
 * um status e um texto, e entrega o comando já conferido.
 *
 * - O QR traz uma chave de uso único, que vence em 10 minutos. No primeiro uso
 *   ela é trocada por outra, só daquele celular.
 * - Toda mensagem leva a sessão da TV e um número que só cresce: gravar uma
 *   mensagem e mandar de novo não faz nada.
 * - `d` diz a direção, para uma resposta da TV não servir como pedido.
 */
import { chaveNova, cifrar, decifrar, idNovo } from './cifra';
import { ACOES, CONVITE, MAXIMO, TECLAS, type Comando, type Envelope, type Resposta } from './protocolo';

export interface Celular { id: string; nome: string; chave: string; em: number }
export const CONVITE_VALE_MS = 10 * 60_000;
const MAX_CELULARES = 8;

export interface Portas {
  ler: () => Celular[];
  gravar: (c: Celular[]) => void;
  atender: (c: Comando, de: Celular) => Promise<Resposta>;
  agora?: () => number;
  /** Alguém entrou pelo convite. */
  aoParear?: (c: Celular) => void;
}

const texto = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');

/** Só passa o que está no protocolo, com tamanho limitado. */
export function lerComando(o: Record<string, unknown>): Comando | null {
  switch (o.op) {
    case 'parear': return { op: 'parear', nome: texto(o.nome, 40).replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || '?' };
    case 'estado': return { op: 'estado' };
    case 'levar': return { op: 'levar' };
    case 'tecla': return TECLAS.includes(o.tecla as never) ? { op: 'tecla', tecla: o.tecla as typeof TECLAS[number] } : null;
    case 'acao': return ACOES.includes(o.acao as never) ? { op: 'acao', acao: o.acao as typeof ACOES[number] } : null;
    case 'texto': return { op: 'texto', texto: texto(o.texto, 40) };
    case 'tmdb': return { op: 'tmdb', chave: texto(o.chave, 1000).trim() };
    case 'lista': return {
      op: 'lista', link: texto(o.link, 2000), servidor: texto(o.servidor, 500), usuario: texto(o.usuario, 200), senha: texto(o.senha, 200),
    };
    default: return null;
  }
}

export class Porteiro {
  private readonly sessao = idNovo();
  private readonly ultimo = new Map<string, number>();
  private convite: { chave: string; ate: number } | null = null;
  constructor(private readonly p: Portas) {}

  private agora(): number { return (this.p.agora ?? Date.now)(); }

  abrirConvite(): { chave: string; ate: number } {
    this.convite = { chave: chaveNova(), ate: this.agora() + CONVITE_VALE_MS };
    return this.convite;
  }
  fecharConvite(): void { this.convite = null; }

  async receber(corpo: string): Promise<{ status: number; corpo: string }> {
    const nao = (status: number) => ({ status, corpo: '' });
    if (corpo.length > MAXIMO) return nao(413);
    let e: Envelope;
    try { e = JSON.parse(corpo) as Envelope; } catch { return nao(400); }
    if (typeof e?.q !== 'string' || typeof e.c !== 'string') return nao(400);
    if (e.q === CONVITE) return this.parear(e.c);

    const de = this.p.ler().find((c) => c.id === e.q);
    if (!de) return nao(403);
    let o: Record<string, unknown>;
    try { o = decifrar(de.chave, e.c) as Record<string, unknown>; } catch { return nao(403); }
    if (o?.d !== 1 || typeof o.n !== 'number') return nao(403);
    const responde = (r: Resposta) => ({ status: 200, corpo: cifrar(de.chave, { ...r, d: 2, n: o.n }) });
    // A TV reabriu: o celular aprende a sessão nova e manda de novo.
    if (o.s !== this.sessao) return responde({ ok: false, erro: 'sessao', sessao: this.sessao });
    if (o.n <= (this.ultimo.get(de.id) ?? 0)) return nao(409);
    this.ultimo.set(de.id, o.n);
    const c = lerComando(o);
    if (!c || c.op === 'parear') return responde({ ok: false, erro: 'comando' });
    try { return responde(await this.p.atender(c, de)); }
    catch { return responde({ ok: false, erro: 'falha' }); }
  }

  private parear(cifrado: string): { status: number; corpo: string } {
    const v = this.convite;
    if (!v || this.agora() > v.ate) return { status: 410, corpo: '' };
    let o: Record<string, unknown>;
    try { o = decifrar(v.chave, cifrado) as Record<string, unknown>; } catch { return { status: 410, corpo: '' }; }
    const c = o?.d === 1 ? lerComando(o) : null;
    if (c?.op !== 'parear') return { status: 400, corpo: '' };
    this.convite = null; // uso único: gasta antes de responder
    const novo: Celular = { id: idNovo(), nome: c.nome, chave: chaveNova(), em: this.agora() };
    this.p.gravar([novo, ...this.p.ler()].slice(0, MAX_CELULARES));
    this.p.aoParear?.(novo);
    return { status: 200, corpo: cifrar(v.chave, { ok: true, id: novo.id, chave: novo.chave, sessao: this.sessao, d: 2, n: o.n } satisfies Resposta & { d: number; n: unknown }) };
  }
}
