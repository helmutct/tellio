/** Dono do catálogo: baixa, guarda e responde. A tela só recebe o que vai mostrar. */
import type { VodContent } from '../types';
import { Catalogo, type Dados, type Parte, type Procurado } from './catalogo';
import { kvGravar, kvLer } from './kv';
import { pedirTexto } from './rede';
import { lerCategorias, lerItens } from './xtream';

export interface Enderecos { movie: { cats: string; itens: string }; series: { cats: string; itens: string } }
export interface Textos { movie: { cats: string; itens: string }; series: { cats: string; itens: string } }
export interface Pedidos {
  abrir: { args: [id: string]; volta: { tem: boolean; em: number } };
  baixar: { args: [id: string, e: Enderecos]; volta: Record<VodContent, number> };
  receber: { args: [id: string, t: Textos]; volta: Record<VodContent, number> };
  categorias: { args: Parameters<Catalogo['categorias']>; volta: ReturnType<Catalogo['categorias']> };
  daCategoria: { args: Parameters<Catalogo['daCategoria']>; volta: ReturnType<Catalogo['daCategoria']> };
  buscar: { args: Parameters<Catalogo['buscar']>; volta: ReturnType<Catalogo['buscar']> };
  fileiras: { args: Parameters<Catalogo['fileiras']>; volta: ReturnType<Catalogo['fileiras']> };
  possuidos: { args: [Procurado[]]; volta: ReturnType<Catalogo['possuidos']> };
}
export interface Mensagem { n: number; f: keyof Pedidos; a: unknown[] }
export interface Resposta { n: number; r?: unknown; erro?: string }

const VAZIA: Parte = { cats: [], itens: [] };
let dados: Dados = { movie: VAZIA, series: VAZIA };
let catalogo = new Catalogo(dados);

const chave = (id: string) => `catalogo:${id}`;
const le = (t: string): unknown => { try { return JSON.parse(t); } catch { return null; } };

async function trocar(id: string, t: Textos): Promise<Record<VodContent, number>> {
  const parte = (tipo: VodContent): Parte => {
    const nova = { cats: lerCategorias(le(t[tipo].cats)), itens: lerItens(le(t[tipo].itens), tipo) };
    // Uma resposta vazia numa atualização é tropeço do painel, não catálogo apagado.
    return nova.itens.length ? { cats: nova.cats.length ? nova.cats : dados[tipo].cats, itens: nova.itens } : dados[tipo];
  };
  dados = { movie: parte('movie'), series: parte('series') };
  catalogo = new Catalogo(dados);
  const n = catalogo.contagem();
  if (n.movie + n.series > 0) await kvGravar(chave(id), JSON.stringify(dados));
  return n;
}

const acoes: { [K in keyof Pedidos]: (...a: Pedidos[K]['args']) => Pedidos[K]['volta'] | Promise<Pedidos[K]['volta']> } = {
  async abrir(id) {
    const g = await kvLer<string>(chave(id));
    const d = g ? le(g.v) as Dados | null : null;
    dados = d?.movie?.itens && d.series?.itens ? d : { movie: VAZIA, series: VAZIA };
    catalogo = new Catalogo(dados);
    return { tem: dados !== null && dados.movie.itens.length + dados.series.itens.length > 0, em: g?.em ?? 0 };
  },
  async baixar(id, e) {
    let falha: unknown = null, ok = 0;
    const pega = async (u: string) => {
      try { const t = await pedirTexto(u, { prazoMs: 90_000 }); ok++; return t; } catch (x) { falha = x; return ''; }
    };
    // Um por vez: o painel atende uma conta e a TV tem pouca memória.
    const t: Textos = {
      movie: { cats: await pega(e.movie.cats), itens: await pega(e.movie.itens) },
      series: { cats: await pega(e.series.cats), itens: await pega(e.series.itens) },
    };
    if (!ok) throw falha;
    return trocar(id, t);
  },
  receber: trocar,
  categorias: (...a) => catalogo.categorias(...a),
  daCategoria: (...a) => catalogo.daCategoria(...a),
  buscar: (...a) => catalogo.buscar(...a),
  fileiras: (...a) => catalogo.fileiras(...a),
  possuidos: (...a) => catalogo.possuidos(...a),
};

self.onmessage = (ev: MessageEvent<Mensagem>) => {
  const { n, f, a } = ev.data;
  void (async () => {
    const responde = (r: Resposta) => (self as unknown as { postMessage(m: Resposta): void }).postMessage(r);
    try { responde({ n, r: await (acoes[f] as (...x: unknown[]) => unknown)(...a) }); }
    catch (e) { responde({ n, erro: e instanceof Error ? e.message : 'falha' }); }
  })();
};
