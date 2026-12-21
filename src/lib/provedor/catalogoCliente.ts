/** A ponte da tela com o worker do catálogo. */
import { Capacitor } from '@capacitor/core';
import { lerLista, type Lista } from './fonte';
import { pedirTexto } from './rede';
import { urlApi } from './xtream';
import type { Enderecos, Mensagem, Pedidos, Resposta, Textos } from './catalogo.worker';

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
async function chama<K extends keyof Pedidos>(f: K, ...a: Pedidos[K]['args']): Promise<Pedidos[K]['volta']> {
  const w = await pegaOperario();
  return new Promise((ok, falha) => {
    const id = ++n;
    esperando.set(id, { ok: ok as (r: unknown) => void, falha });
    w.postMessage({ n: id, f, a } satisfies Mensagem);
  });
}

const ouvintes = new Set<() => void>();
/** Avisa quando um catálogo mais novo entrou. */
export function aoMudarCatalogo(f: () => void): () => void { ouvintes.add(f); return () => { ouvintes.delete(f); }; }

async function baixar(l: Lista): Promise<void> {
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
export function esquecerCatalogo(): void { pronto = null; }
export async function atualizarCatalogo(): Promise<void> { const l = lerLista(); if (l) { await garantir(); await baixar(l); } }
/** Para quem deixa o app aberto por dias: `garantir` só olha a idade ao abrir. */
export async function atualizarCatalogoSeVelho(): Promise<void> {
  if (!pronto) return; // ninguém pediu filmes ainda; quando pedir, confere a idade
  await pronto.p;
  const agora = Date.now();
  if (agora - baixadoEm > VELHO_MS && agora - tentadoEm > REPETE_MS) await atualizarCatalogo();
}

type Consulta = 'categorias' | 'daCategoria' | 'buscar' | 'fileiras' | 'possuidos';
export async function consultar<K extends Consulta>(f: K, ...a: Pedidos[K]['args']): Promise<Pedidos[K]['volta']> {
  await garantir();
  return chama(f, ...a);
}
