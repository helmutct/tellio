/** A ficha de um título só com o que o provedor manda, quando o TMDB não tem. */
import { fetchSeriesDetail, fetchVodInfo } from './vod';
import type { SeriesDetail, TitleEnrichment, VodInfo } from './types';

const vazia = { tmdb_id: 0, age_rating: null, cast: [], similar: [] };
const nota = (v: unknown): number | null => { const n = parseFloat(String(v ?? '')); return Number.isFinite(n) && n > 0 ? n : null; };
const generos = (g?: string | null): string[] => (g ?? '').split(/[,/|]/).map((x) => x.trim()).filter(Boolean);

export const fichaDoFilme = (i: VodInfo, titulo: string, capa: string | null): TitleEnrichment => ({
  ...vazia, media_type: 'movie', title: titulo, year: i.year || null, overview: i.plot || null, rating: nota(i.rating),
  genres: generos(i.genre), runtime: i.runtime ?? null, poster: i.icon || capa, backdrop: i.backdrop || null, director: i.director || null,
});
export const fichaDaSerie = (s: SeriesDetail, titulo: string, capa: string | null): TitleEnrichment => ({
  ...vazia, media_type: 'tv', title: s.name || titulo, year: s.year || null, overview: s.plot || null, rating: nota(s.rating),
  genres: generos(s.genre), runtime: null, poster: s.cover || capa, backdrop: s.backdrop || null, director: s.director || null,
});

/** Para a prévia de um cartão em foco: um pedido, guardado na memória. */
export async function fichaPeloProvedor(tipo: 'movie' | 'tv', id: string, titulo: string, capa: string | null): Promise<TitleEnrichment | null> {
  try {
    if (tipo === 'tv') return fichaDaSerie(await fetchSeriesDetail('', id), titulo, capa);
    const i = await fetchVodInfo('', id);
    return i.plot || i.genre || i.year ? fichaDoFilme(i, titulo, capa) : null;
  } catch { return null; }
}
