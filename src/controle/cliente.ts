/** O lado do celular: guarda a chave dele, numera e cifra. Sem tela. */
import { cifrar, decifrar } from '../lib/controle/cifra';
import { CONVITE, type Comando, type Envelope, type Resposta } from '../lib/controle/protocolo';

export interface Guardado { id: string; chave: string }
export type Motivo = 'codigo' | 'sem-tv' | 'recusado';
export class Falha extends Error { constructor(public readonly motivo: Motivo) { super(motivo); } }
export type Enviar = (corpo: string) => Promise<{ status: number; corpo: string }>;

export class Cliente {
  private sessao = '';
  private n = 0;
  private fila: Promise<unknown> = Promise.resolve();
  constructor(private readonly enviar: Enviar, public eu: Guardado | null = null) {}

  /** Um de cada vez: a TV recusa mensagem fora de ordem. */
  private emFila<T>(f: () => Promise<T>): Promise<T> {
    const p = this.fila.then(f, f);
    this.fila = p.catch(() => undefined);
    return p;
  }

  private async troca(q: string, chave: string, c: Comando): Promise<Resposta> {
    this.n = Math.max(this.n + 1, Date.now());
    const n = this.n;
    const corpo = JSON.stringify({ q, c: cifrar(chave, { ...c, d: 1, n, s: this.sessao }) } satisfies Envelope);
    let r: Awaited<ReturnType<Enviar>>;
    try { r = await this.enviar(corpo); } catch { throw new Falha('sem-tv'); }
    if (r.status === 403 || r.status === 410) throw new Falha('codigo');
    if (r.status !== 200) throw new Falha(r.status === 504 ? 'sem-tv' : 'recusado');
    let o: Record<string, unknown>;
    try { o = decifrar(chave, r.corpo) as Record<string, unknown>; } catch { throw new Falha('recusado'); }
    // Tem que ser a resposta DESTE pedido, vinda da TV.
    if (o.d !== 2 || o.n !== n) throw new Falha('recusado');
    return o as unknown as Resposta;
  }

  parear(chaveDoQr: string, nome: string): Promise<Guardado> {
    return this.emFila(async () => {
      const r = await this.troca(CONVITE, chaveDoQr, { op: 'parear', nome });
      if (!r.ok || !r.id || !r.chave) throw new Falha('codigo');
      this.eu = { id: r.id, chave: r.chave };
      this.sessao = r.sessao ?? '';
      return this.eu;
    });
  }
  pedir(c: Comando): Promise<Resposta> {
    return this.emFila(async () => {
      if (!this.eu) throw new Falha('codigo');
      const r = await this.troca(this.eu.id, this.eu.chave, c);
      if (r.ok || r.erro !== 'sessao' || !r.sessao) return r;
      this.sessao = r.sessao; // a TV reabriu o app
      return this.troca(this.eu.id, this.eu.chave, c);
    });
  }
}
