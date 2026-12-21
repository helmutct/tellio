/**
 * A lista cadastrada neste aparelho. Uma só, guardada na área privada do app.
 * É o único lugar que conhece a senha; ela não aparece em log, erro nem tela.
 */
import { CACHE_KEYS } from '../cacheRegistry';
import type { UserSource } from '../types';
import { FalhaDeRede, pedirJson } from './rede';
import { resumo } from './resumo';
import { lerConta, lerLink, lerServidor, urlApi, type Credencial } from './xtream';

export interface Lista extends Credencial {
  id: string;
  /** Lista M3U: o endereço inteiro é o segredo, e `usuario`/`senha` ficam vazios. Sem `tipo`, Xtream. */
  tipo?: 'm3u';
  url?: string;
  m3u?: { filmes: number; series: number; guias: string[] };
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
    atual = l && l.base && (l.tipo === 'm3u' ? !!l.url : !!(l.usuario && l.senha)) ? l : null;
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

/** Identidade de uma lista M3U: o endereço inteiro, que é o que a distingue. */
export const idDaListaM3u = (url: string) => `m${resumo(url.trim())}`;

/** O que a pessoa mandou: uma conta Xtream (com o link de onde veio) ou o endereço de uma lista M3U. */
export type Entrada = (Credencial & { link?: string }) | { m3u: string };

const ehEndereco = (s: string) => { try { return /^https?:$/.test(new URL(s.trim()).protocol); } catch { return false; } };

/** Monta a entrada a partir do link OU dos três campos. */
export function montarCredencial(d: { link?: string; servidor?: string; usuario?: string; senha?: string }): Entrada {
  const link = (d.link || '').trim();
  const doLink = lerLink(link) ?? lerLink(d.servidor || '');
  if (doLink) return link && lerLink(link) ? { ...doLink, link } : doLink;
  if (link && ehEndereco(link)) return { m3u: link };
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

/**
 * Confere a lista. Um link com cara de Xtream que não responde como painel
 * pode ser uma lista M3U comum: tenta assim antes de desistir.
 */
export async function conferir(e: Entrada): Promise<Lista> {
  if ('m3u' in e && typeof e.m3u === 'string') return conferirM3u(e.m3u);
  const c = e as Credencial & { link?: string };
  try { return await conferirXtream({ base: c.base, usuario: c.usuario, senha: c.senha }); }
  catch (x) {
    if (x instanceof ListaInvalida && x.motivo === 'nao-e-painel' && c.link) return conferirM3u(c.link);
    throw x;
  }
}

/** Baixa e lê a lista. Se os endereços dela forem de um painel Xtream, usa o painel: com ele vêm guia, replay e capas. */
async function conferirM3u(url: string): Promise<Lista> {
  const { baixarM3u } = await import('./catalogoCliente');
  const id = idDaListaM3u(url);
  let r;
  try { r = await baixarM3u(id, url); }
  catch (x) {
    const m = x instanceof FalhaDeRede ? x.motivo : x instanceof Error ? x.message : '';
    if (m === 'http-401' || m === 'http-403') throw new ListaInvalida('recusada');
    if (m === 'nao-e-lista' || m === 'grande' || m === 'http-404') throw new ListaInvalida('nao-e-painel');
    throw new ListaInvalida('sem-rede');
  }
  if (r.xtream) {
    try { return await conferirXtream(r.xtream); } catch { /* segue como lista M3U */ }
  }
  if (!r.canais.length && !r.contagem.movie && !r.contagem.series) throw new ListaInvalida('nao-e-painel');
  return {
    tipo: 'm3u', url, base: new URL(url).origin, usuario: '', senha: '', id,
    m3u: { filmes: r.contagem.movie, series: r.contagem.series, guias: r.guias },
    vence: null, conexoes: null, fuso: null, carimbo: null, atualizadaEm: null, situacao: 'ok', contaEm: Math.floor(Date.now() / 1000),
  };
}

/** Pergunta ao painel Xtream se a conta vale. Não grava nada. */
async function conferirXtream(c: Credencial): Promise<Lista> {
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
    source_id: l.id, label: new URL(l.base).hostname, kind: l.tipo === 'm3u' ? 'm3u' : 'xtream', m3u_url: null, xmltv_url: null,
    added_at: null, channel_count: null, last_refresh_at: l.atualizadaEm, body_hash: l.carimbo,
    epg_match_rate: null, access: 'server', max_connections: l.conexoes,
    has_vod: l.tipo !== 'm3u' || (l.m3u?.filmes ?? 0) > 0, has_series: l.tipo !== 'm3u' || (l.m3u?.series ?? 0) > 0,
  };
}
