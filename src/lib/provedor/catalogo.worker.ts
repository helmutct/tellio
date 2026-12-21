/** Dono do catálogo: baixa, guarda e responde. A tela só recebe o que vai mostrar. */
import type { Channel, Programme, SeriesEpisode, VodContent } from '../types';
import { Catalogo, type Dados, type Parte, type Procurado } from './catalogo';
import { charsetDe, charsetDoXml, decodificar, descompactar, ehGzip } from './charset';
import { kvGravar, kvLer } from './kv';
import { ehM3u, lerListaM3u } from './m3u';
import { pedirBytes, pedirTexto } from './rede';
import { lerXmltv, type CanalProcurado } from './xmltv';
import { lerCategorias, lerItens, type Credencial } from './xtream';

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
  m3u: { args: [id: string, url: string, b: Baixado | null]; volta: ResultadoM3u };
  enderecoVod: { args: [id: string]; volta: string | null };
  serieM3u: { args: [id: string]; volta: SerieM3u | null };
  guiaM3u: { args: [id: string, url: string, b: Baixado | null]; volta: number };
  abrirGuia: { args: [id: string]; volta: number };
  programas: { args: [codigo: string]; volta: Programme[] };
}
export interface Mensagem { n: number; f: keyof Pedidos; a: unknown[] }
/** Bytes já baixados pela camada nativa, quando o worker não alcançou o endereço. */
export interface Baixado { bytes: ArrayBuffer; tipo: string | null }
export interface ResultadoM3u {
  canais: Channel[]; aoVivo: Record<string, string[]>; contagem: Record<VodContent, number>;
  xtream: Credencial | null; guias: string[];
}
export interface SerieM3u { nome: string; capa: string | null; episodios: SeriesEpisode[] }
/** O que só a lista M3U tem: endereço de cada filme e episódio, e os canais que o guia procura. */
interface ExtraM3u { vod: Record<string, string>; episodios: Record<string, SeriesEpisode[]>; series: Record<string, { nome: string; capa: string | null }>; canais: CanalProcurado[] }

export interface Resposta { n: number; r?: unknown; erro?: string }

const VAZIA: Parte = { cats: [], itens: [] };
let dados: Dados = { movie: VAZIA, series: VAZIA };
let catalogo = new Catalogo(dados);
/** De qual lista é o que está na memória. Conferir uma lista nova não troca a que está aberta. */
let aberto = '';
let extra: ExtraM3u | null = null;
let guia: { id: string; em: number; p: Record<string, Programme[]> } | null = null;

const MAX_BYTES = 160 * 1024 * 1024;
async function texto(url: string, b: Baixado | null, prazoMs: number, xml = false): Promise<string> {
  const r = b ? { bytes: new Uint8Array(b.bytes), tipo: b.tipo } : await pedirBytes(url, { prazoMs });
  let bytes = r.bytes;
  if (ehGzip(bytes)) bytes = (await descompactar(bytes)) ?? new Uint8Array();
  if (bytes.length > MAX_BYTES) throw new Error('grande');
  return decodificar(bytes, (xml ? charsetDoXml(bytes) : null) ?? charsetDe(r.tipo));
}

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
  aberto = id;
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
    aberto = id;
    const x = await kvLer<string>(`m3u:${id}`);
    extra = x ? le(x.v) as ExtraM3u | null : null;
    if (guia?.id !== id) guia = null;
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

  async m3u(id, url, b) {
    const t = await texto(url, b, 120_000);
    if (!ehM3u(t)) throw new Error('nao-e-lista');
    const l = lerListaM3u(t, id);
    const novo: Dados = { movie: l.filmes, series: l.series };
    const x: ExtraM3u = {
      vod: l.vod, episodios: l.episodios,
      series: Object.fromEntries(l.series.itens.map((s) => [s.id, { nome: s.nome, capa: s.capa }])),
      canais: l.canais.filter((c) => c.epg_id).map((c) => ({ epg: c.epg_id!.startsWith('nome:') ? null : c.epg_id!, nome: c.name })),
    };
    await kvGravar(chave(id), JSON.stringify(novo));
    await kvGravar(`m3u:${id}`, JSON.stringify(x));
    if (aberto === id) { dados = novo; catalogo = new Catalogo(dados); extra = x; }
    return {
      canais: l.canais, aoVivo: l.aoVivo, xtream: l.xtream, guias: l.guias,
      contagem: { movie: l.filmes.itens.length, series: l.series.itens.length },
    };
  },
  enderecoVod: (id) => extra?.vod[id] ?? null,
  serieM3u(id) {
    const s = extra?.series[id];
    return s ? { ...s, episodios: extra!.episodios[id] ?? [] } : null;
  },

  async guiaM3u(id, url, b) {
    const x = aberto === id ? extra : le((await kvLer<string>(`m3u:${id}`))?.v ?? 'null') as ExtraM3u | null;
    if (!x?.canais.length) return 0;
    const agora = Date.now() / 1000;
    const p = Object.fromEntries(lerXmltv(await texto(url, b, 180_000, true), x.canais, agora - 3 * 3600, agora + 36 * 3600));
    guia = { id, em: Date.now(), p };
    await kvGravar(`guia:${id}`, JSON.stringify(p));
    return Object.keys(p).length;
  },
  async abrirGuia(id) {
    if (guia?.id === id) return guia.em;
    const g = await kvLer<string>(`guia:${id}`);
    const p = g ? le(g.v) as Record<string, Programme[]> | null : null;
    guia = { id, em: p ? g!.em : 0, p: p ?? {} };
    return guia.em;
  },
  programas: (codigo) => guia?.p[codigo] ?? [],
};

self.onmessage = (ev: MessageEvent<Mensagem>) => {
  const { n, f, a } = ev.data;
  void (async () => {
    const responde = (r: Resposta) => (self as unknown as { postMessage(m: Resposta): void }).postMessage(r);
    try { responde({ n, r: await (acoes[f] as (...x: unknown[]) => unknown)(...a) }); }
    catch (e) { responde({ n, erro: e instanceof Error ? e.message : 'falha' }); }
  })();
};
