/** A ponte da tela com o worker do catálogo. */
import { Capacitor } from '@capacitor/core';
import type { Programme } from '../types';
import { lerLista, type Lista } from './fonte';
import { kvGravar, kvLer } from './kv';
import { pedirBytes, pedirTexto } from './rede';
import { urlApi } from './xtream';
import type { Baixado, Enderecos, Mensagem, Pedidos, Resposta, ResultadoM3u, Textos } from './catalogo.worker';

const VELHO_MS = 20 * 3600_000;
const REPETE_MS = 30 * 60_000;
let baixadoEm = 0, tentadoEm = 0;

let operario: Promise<Worker> | null = null;
let n = 0;
const esperando = new Map<number, { ok: (r: unknown) => void; falha: (e: Error) => void }>();

function pegaOperario(): Promise<Worker> {
  operario ??= import('./catalogo.worker?worker&inline').then(({ default: W }) => {
    const w = new W();
    w.onmessage = (ev: MessageEvent<Resposta>) => {
      const e = esperando.get(ev.data.n);
      esperando.delete(ev.data.n);
      if (ev.data.erro) e?.falha(new Error(ev.data.erro)); else e?.ok(ev.data.r);
    };
    w.onerror = () => { for (const e of esperando.values()) e.falha(new Error('operario')); esperando.clear(); };
    return w;
  });
  return operario;
}
async function chamaLevando<K extends keyof Pedidos>(levar: Transferable[], f: K, ...a: Pedidos[K]['args']): Promise<Pedidos[K]['volta']> {
  const w = await pegaOperario();
  return new Promise((ok, falha) => {
    const id = ++n;
    esperando.set(id, { ok: ok as (r: unknown) => void, falha });
    w.postMessage({ n: id, f, a } satisfies Mensagem, levar);
  });
}
const chama = <K extends keyof Pedidos>(f: K, ...a: Pedidos[K]['args']) => chamaLevando([], f, ...a);

/**
 * Um arquivo grande (lista M3U, guia XMLTV) é lido no worker. Se ele não
 * alcança o endereço (o servidor não manda CORS), a camada nativa baixa e
 * entrega os bytes.
 */
async function noWorker<R>(url: string, prazoMs: number, f: (b: Baixado | null, levar: Transferable[]) => Promise<R>): Promise<R> {
  try { return await f(null, []); }
  catch (x) {
    if (!Capacitor.isNativePlatform() || (x instanceof Error && /^(nao-e-lista|grande)$/.test(x.message))) throw x;
    const r = await pedirBytes(url, { prazoMs });
    const bytes = r.bytes.buffer.slice(r.bytes.byteOffset, r.bytes.byteOffset + r.bytes.byteLength) as ArrayBuffer;
    return f({ bytes, tipo: r.tipo }, [bytes]);
  }
}

// --- Lista M3U ---------------------------------------------------------------------

const RECENTE_MS = 3 * 60_000;
let ultimoM3u: { id: string; em: number; r: ResultadoM3u } | null = null;
const voandoM3u = new Map<string, Promise<ResultadoM3u>>();

/**
 * Baixa e lê a lista M3U inteira: canais, filmes e séries numa ida só.
 * Conferir a lista e mostrar os canais logo depois usam a mesma leitura.
 */
export function baixarM3u(id: string, url: string, novo = false): Promise<ResultadoM3u> {
  if (!novo && ultimoM3u?.id === id && Date.now() - ultimoM3u.em < RECENTE_MS) return Promise.resolve(ultimoM3u.r);
  const ja = voandoM3u.get(id);
  if (ja) return ja;
  const p = noWorker(url, 120_000, (b, levar) => chamaLevando(levar, 'm3u', id, url, b))
    .then(async (r) => {
      ultimoM3u = { id, em: Date.now(), r };
      await guardarAoVivo(id, r.aoVivo);
      if (lerLista()?.id === id) { tentadoEm = baixadoEm = Date.now(); ouvintes.forEach((f) => f()); }
      return r;
    })
    .finally(() => voandoM3u.delete(id));
  voandoM3u.set(id, p);
  return p;
}

/** Endereços dos canais da lista M3U: só no aparelho, só na hora de tocar. */
let aoVivo: { id: string; m: Record<string, string[]> } | null = null;
async function guardarAoVivo(id: string, m: Record<string, string[]>): Promise<void> {
  if (lerLista()?.id === id || !lerLista()) aoVivo = { id, m };
  await kvGravar(`aovivo:${id}`, m);
}
/** Carrega os endereços guardados antes de a tela oferecer um canal para tocar. */
export async function prepararAoVivo(id: string): Promise<void> {
  if (aoVivo?.id === id) return;
  const g = await kvLer<Record<string, string[]>>(`aovivo:${id}`);
  if (g && lerLista()?.id === id) aoVivo = { id, m: g.v };
}
export const enderecosAoVivo = (id: string, canal: string): string[] => (aoVivo?.id === id ? aoVivo.m[canal] ?? [] : []);

// --- Guia XMLTV da lista M3U ----------------------------------------------------------

const GUIA_VELHO_MS = 12 * 3600_000;
let guiaPronto: { id: string; p: Promise<void> } | null = null;
function garantirGuia(l: Lista): Promise<void> {
  if (guiaPronto?.id === l.id) return guiaPronto.p;
  const p = (async () => {
    const em = await chama('abrirGuia', l.id);
    const url = l.m3u?.guias?.[0];
    if (!url || Date.now() - em < GUIA_VELHO_MS) return;
    const baixa = noWorker(url, 180_000, (b, levar) => chamaLevando(levar, 'guiaM3u', l.id, url, b)).then(() => undefined);
    // Com guia velho na mão, a tela usa ele enquanto o novo chega.
    if (em) void baixa.catch(() => undefined); else await baixa;
  })();
  guiaPronto = { id: l.id, p };
  p.catch(() => { if (guiaPronto?.p === p) guiaPronto = null; });
  return p;
}
/** A programação de um código de guia, do XMLTV que a lista anuncia. */
export async function programasM3u(l: Lista, codigo: string): Promise<Programme[]> {
  await garantirGuia(l);
  return chama('programas', codigo);
}

const ouvintes = new Set<() => void>();
/** Avisa quando um catálogo mais novo entrou. */
export function aoMudarCatalogo(f: () => void): () => void { ouvintes.add(f); return () => { ouvintes.delete(f); }; }

async function baixar(l: Lista): Promise<void> {
  if (l.tipo === 'm3u') { await baixarM3u(l.id, l.url ?? ''); return; }
  tentadoEm = Date.now();
  const e: Enderecos = {
    movie: { cats: urlApi(l, 'get_vod_categories'), itens: urlApi(l, 'get_vod_streams') },
    series: { cats: urlApi(l, 'get_series_categories'), itens: urlApi(l, 'get_series') },
  };
  try { await chama('baixar', l.id, e); }
  catch (x) {
    // O worker não alcança a camada nativa; se foi o navegador que barrou, busca por aqui.
    if (!Capacitor.isNativePlatform()) throw x;
    const t: Textos = {
      movie: { cats: await pedirTexto(e.movie.cats), itens: await pedirTexto(e.movie.itens, { prazoMs: 90_000 }) },
      series: { cats: await pedirTexto(e.series.cats), itens: await pedirTexto(e.series.itens, { prazoMs: 90_000 }) },
    };
    await chama('receber', l.id, t);
  }
  if (lerLista()?.id !== l.id) return; // trocaram de lista no meio
  baixadoEm = Date.now();
  ouvintes.forEach((f) => f());
}

let pronto: { id: string; p: Promise<void> } | null = null;
/** Deixa o catálogo da lista atual utilizável; atualiza por trás quando está velho. */
function garantir(): Promise<void> {
  const l = lerLista();
  if (!l) return Promise.reject(new Error('sem lista'));
  if (pronto?.id === l.id) return pronto.p;
  const p = (async () => {
    const { tem, em } = await chama('abrir', l.id);
    baixadoEm = em;
    if (!tem) await baixar(l);
    else if (Date.now() - em > VELHO_MS) void baixar(l).catch(() => undefined);
  })();
  pronto = { id: l.id, p };
  p.catch(() => { if (pronto?.p === p) pronto = null; }); // falhou: a próxima tentativa recomeça
  return p;
}
export function esquecerCatalogo(): void { pronto = null; guiaPronto = null; aoVivo = null; }
export async function atualizarCatalogo(): Promise<void> { const l = lerLista(); if (l) { await garantir(); await baixar(l); } }
/** Para quem deixa o app aberto por dias: `garantir` só olha a idade ao abrir. */
export async function atualizarCatalogoSeVelho(): Promise<void> {
  if (!pronto) return; // ninguém pediu filmes ainda; quando pedir, confere a idade
  await pronto.p;
  const agora = Date.now();
  if (agora - baixadoEm > VELHO_MS && agora - tentadoEm > REPETE_MS) await atualizarCatalogo();
}

type Consulta = 'categorias' | 'daCategoria' | 'buscar' | 'fileiras' | 'possuidos' | 'enderecoVod' | 'serieM3u';
export async function consultar<K extends Consulta>(f: K, ...a: Pedidos[K]['args']): Promise<Pedidos[K]['volta']> {
  await garantir();
  return chama(f, ...a);
}
