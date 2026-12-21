/** Filmes e séries para as telas: índice local, detalhes e reprodução. */
import { consultar } from './provedor/catalogoCliente';
import { lerLista, type Lista } from './provedor/fonte';
import { kvGravar, kvLer } from './provedor/kv';
import { pedirJson } from './provedor/rede';
import { lerFilme, lerSerie, urlApi, urlEpisodio, urlFilme } from './provedor/xtream';
import { detectFormat } from './streamFormat';
import type { MediaEnvelope, SeriesDetail, VodCategory, VodContent, VodInfo, VodItem } from './types';

function lista(): Lista {
  const l = lerLista();
  if (!l) throw new Error('sem lista');
  return l;
}

export const fetchVodCategories = (_fonte: string, content: VodContent, adulto = false): Promise<VodCategory[]> =>
  consultar('categorias', content, adulto);

export async function fetchVodStreams(a: {
  sourceId: string; content: VodContent; categoryId?: string | null; q?: string | null; includeAdult?: boolean;
}): Promise<VodItem[]> {
  const itens = a.q ? await consultar('buscar', a.content, a.q, !!a.includeAdult) : await consultar('daCategoria', a.content, a.categoryId ?? null);
  return itens.map((i) => ({ ...i, source_id: a.sourceId }));
}

const series = new Map<string, SeriesDetail>();
const filmes = new Map<string, VodInfo>();
const SERIE_VALE_MS = 6 * 3600_000;

/** Temporadas e episódios. Sem rede, vale a última resposta guardada. */
export async function fetchSeriesDetail(_fonte: string, id: string): Promise<SeriesDetail> {
  const l = lista(), k = `serie:${l.id}:${id}`;
  const m = series.get(k);
  if (m) return m;
  if (l.tipo === 'm3u') {
    // Na lista M3U os episódios já vieram junto: só agrupar por temporada.
    const s = await consultar('serieM3u', id);
    if (!s) throw new Error('404');
    const seasons: SeriesDetail['seasons'] = {};
    for (const e of s.episodios) (seasons[String(e.season)] ??= []).push(e);
    const d: SeriesDetail = { series_id: id, name: s.nome, plot: null, cover: s.capa, tmdb_id: null, seasons };
    series.set(k, d);
    return d;
  }
  const g = await kvLer<SeriesDetail>(k);
  if (g && Date.now() - g.em < SERIE_VALE_MS) { series.set(k, g.v); return g.v; }
  try {
    const s = lerSerie(id, await pedirJson(urlApi(l, 'get_series_info', { series_id: id })));
    if (!Object.keys(s.seasons).length && g) return g.v;
    series.set(k, s);
    void kvGravar(k, s);
    return s;
  } catch (e) { if (g) return g.v; throw e; }
}

export async function fetchVodInfo(_fonte: string, id: string): Promise<VodInfo> {
  const l = lista(), k = `${l.id}:${id}`;
  const m = filmes.get(k);
  if (m) return m;
  // A lista M3U não tem ficha de filme: o que vem, vem do TMDB.
  if (l.tipo === 'm3u') return { tmdb_id: null };
  try {
    const i = lerFilme(await pedirJson(urlApi(l, 'get_vod_info', { vod_id: id })));
    filmes.set(k, i);
    return i;
  } catch { return { tmdb_id: null }; }
}

export async function vodPlay(a: {
  sourceId: string; content: VodContent; streamId?: string; episodeId?: string; ext?: string | null;
  title?: string; icon?: string | null;
  /** Outras versões do mesmo filme, tentadas se esta não tocar. */
  alternativas?: Array<{ id: string; ext?: string | null }>;
}): Promise<MediaEnvelope> {
  const l = lista(), filme = a.content === 'movie', id = (filme ? a.streamId : a.episodeId) ?? '';
  if (!id) throw new Error('404');
  const m3u = l.tipo === 'm3u';
  const src = m3u ? await consultar('enderecoVod', id) ?? '' : filme ? urlFilme(l, id, a.ext) : urlEpisodio(l, id, a.ext);
  if (!src) throw new Error('404');
  const outras = filme ? a.alternativas ?? [] : [];
  const alt = m3u ? (await Promise.all(outras.map((v) => consultar('enderecoVod', v.id)))).filter((u): u is string => !!u)
    : outras.map((v) => urlFilme(l, v.id, v.ext));
  return {
    id: filme ? `xvod-movie-${a.sourceId}-${id}` : `xvod-series-${a.sourceId}-${id}`,
    kind: filme ? 'movie' : 'tv', adapter: 'direct', title: a.title ?? '', artwork: a.icon ?? undefined, src,
    streamFormat: detectFormat(src), durationSeconds: null, isLive: false, sourceId: a.sourceId,
    altUrls: alt.length ? alt : undefined,
  };
}
