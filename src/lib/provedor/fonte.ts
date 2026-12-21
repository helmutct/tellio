/**
 * A lista cadastrada neste aparelho. Uma só, guardada na área privada do app.
 * É o único lugar que conhece a senha; ela não aparece em log, erro nem tela.
 */
import { CACHE_KEYS } from '../cacheRegistry';
import type { UserSource } from '../types';
import { FalhaDeRede, pedirJson } from './rede';
import { lerConta, lerLink, lerServidor, urlApi, type Credencial } from './xtream';

export interface Lista extends Credencial {
  id: string;
  vence: number | null;
  conexoes: number | null;
  fuso: string | null;
  /** Versão dos canais guardados; muda só quando o conteúdo muda. */
  carimbo: string | null;
  atualizadaEm: number | null;
  /** O que o provedor disse da conta na última vez, e quando. */
  situacao?: 'ok' | 'inativa' | 'recusada';
  contaEm?: number;
}

export type ErroDaLista = 'link' | 'recusada' | 'inativa' | 'nao-e-painel' | 'sem-rede';
export class ListaInvalida extends Error {
  constructor(public readonly motivo: ErroDaLista) { super(motivo); this.name = 'ListaInvalida'; }
}

function resumo(s: string): string {
  let a = 0x811c9dc5, b = 0x1000193;
  for (let i = 0; i < s.length; i++) { a = Math.imul(a ^ s.charCodeAt(i), 0x01000193); b = Math.imul(b ^ s.charCodeAt(i), 0x5bd1e995); }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
/** Identidade pela conta, sem a senha: trocá-la não perde favoritos. */
export const idDaLista = (c: Credencial) => `x${resumo(`${new URL(c.base).host.toLowerCase()}|${c.usuario}`)}`;
export { resumo };

let atual: Lista | null | undefined;
export const LISTA_MUDOU = 'tellio-lista';
const avisar = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(LISTA_MUDOU)); };

export function lerLista(): Lista | null {
  if (atual !== undefined) return atual;
  try {
    const l = JSON.parse(localStorage.getItem(CACHE_KEYS.lista) || 'null') as Lista | null;
    atual = l && l.base && l.usuario && l.senha ? l : null;
  } catch { atual = null; }
  return atual;
}
export function gravarLista(l: Lista): void {
  atual = l;
  localStorage.setItem(CACHE_KEYS.lista, JSON.stringify(l));
  avisar();
}
export function esquecerLista(): void {
  atual = null;
  try { localStorage.removeItem(CACHE_KEYS.lista); } catch { /* sem armazenamento */ }
  avisar();
}

/** Monta a credencial a partir do link OU dos três campos. */
export function montarCredencial(d: { link?: string; servidor?: string; usuario?: string; senha?: string }): Credencial {
  const doLink = lerLink(d.link || '') ?? lerLink(d.servidor || '');
  if (doLink) return doLink;
  const base = lerServidor(d.servidor || '');
  const usuario = (d.usuario || '').trim(), senha = (d.senha || '').trim();
  if (!base || !usuario || !senha) throw new ListaInvalida('link');
  return { base, usuario, senha };
}

/** A mesma conta por https, quando o endereço veio em http sem porta própria. */
function tentativas(c: Credencial): Credencial[] {
  const u = new URL(c.base);
  const outra = u.protocol === 'http:' && !u.port ? `https://${u.hostname}`
    : u.protocol === 'https:' && !u.port ? `http://${u.hostname}` : null;
  if (!outra) return [c];
  const seguro = { ...c, base: `https://${u.hostname}` }, aberto = { ...c, base: `http://${u.hostname}` };
  return [seguro, aberto];
}

/** Pergunta ao provedor se a conta vale. Não grava nada. */
export async function conferir(c: Credencial): Promise<Lista> {
  let pior: ErroDaLista = 'sem-rede';
  for (const t of tentativas(c)) {
    try {
      const conta = lerConta(await pedirJson(urlApi(t), { prazoMs: 15_000 }));
      if (conta.estado === 'ok') {
        return { ...t, id: idDaLista(t), vence: conta.vence, conexoes: conta.conexoes, fuso: conta.fuso, carimbo: null, atualizadaEm: null, situacao: 'ok', contaEm: Math.floor(Date.now() / 1000) };
      }
      if (conta.estado !== 'nao-e-painel') throw new ListaInvalida(conta.estado);
      pior = 'nao-e-painel';
    } catch (e) {
      if (e instanceof ListaInvalida) throw e;
      const m = e instanceof FalhaDeRede ? e.motivo : 'sem-rede';
      if (m === 'http-401' || m === 'http-403') throw new ListaInvalida('recusada');
      if (m === 'resposta' || m.startsWith('http-')) pior = 'nao-e-painel';
    }
  }
  throw new ListaInvalida(pior);
}

/** A lista no formato que as telas já conheciam. Sem senha. */
export function comoFonte(l: Lista): UserSource {
  return {
    source_id: l.id, label: new URL(l.base).hostname, kind: 'xtream', m3u_url: null, xmltv_url: null,
    added_at: null, channel_count: null, last_refresh_at: l.atualizadaEm, body_hash: l.carimbo,
    epg_match_rate: null, access: 'server', max_connections: l.conexoes, has_vod: true, has_series: true,
  };
}
