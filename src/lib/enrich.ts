/**
 * O que enriquece as páginas: TMDB (se houver chave) cruzado com o que existe
 * na lista. Tudo é opcional: sem resposta, devolve null ou [] e a tela segue.
 */
import { consultar } from './provedor/catalogoCliente';
import { lerLista } from './provedor/fonte';
import * as tmdb from './provedor/tmdb';
import { getLocale, regionForLocale, type Locale } from './i18n';
import type { CatalogRail, EpisodeMeta, OwnedTitle, PersonDetail, TitleEnrichment, VodItem } from './types';

const IDIOMA: Record<Locale, string> = {
  en: 'en-US', pt: 'pt-BR', es: 'es-ES', hi: 'hi-IN', ja: 'ja-JP', ko: 'ko-KR', fr: 'fr-FR', de: 'de-DE',
};
const aqui = (): tmdb.Idioma => ({ idioma: IDIOMA[getLocale()], regiao: regionForLocale() });

const vistos = new Map<string, TitleEnrichment>();

export async function enrichTitle(
  title: string, opts?: { year?: string | null; kind?: 'movie' | 'tv'; tmdbId?: number | null; capa?: string | null },
): Promise<TitleEnrichment | null> {
  const tipo = opts?.kind ?? 'movie';
  const k = `${tipo}:${opts?.tmdbId || `n:${title}:${opts?.year ?? ''}:${opts?.capa ?? ''}`}:${getLocale()}`;
  const v = vistos.get(k);
  if (v) return v;
  const e = await tmdb.detalhes(title, tipo, opts?.tmdbId || null, opts?.year ?? null, aqui(), opts?.capa).catch(() => null);
  if (e) {
    vistos.set(k, e);
    if (vistos.size > 200) vistos.delete(vistos.keys().next().value!);
  }
  return e;
}

export const fetchSeasonEpisodes = (id: number, temporada: number): Promise<EpisodeMeta[]> =>
  id ? tmdb.episodios(id, temporada, aqui()).catch(() => []) : Promise.resolve([]);
export const fetchPerson = (id: number): Promise<PersonDetail | null> => tmdb.pessoa(id, aqui()).catch(() => null);

function meu(i: VodItem, id = 0): OwnedTitle {
  return {
    tmdb_id: id, media_type: i.kind === 'series' ? 'tv' : 'movie', title: i.name, year: i.year ?? null, poster: i.icon,
    rating: i.rating ?? null, kind: i.kind, source_id: lerLista()?.id ?? '', play_id: i.id, ext: i.ext, versions: i.versions,
  };
}
/** Dos títulos citados pelo TMDB, só os que dá para assistir. */
async function queTenho(citados: tmdb.Citado[], teto = 24): Promise<OwnedTitle[]> {
  if (!citados.length) return [];
  try {
    const r = await consultar('possuidos', citados);
    const ids = new Set<string>(), out: OwnedTitle[] = [];
    r.forEach((i, k) => { if (i && !ids.has(i.kind + i.id)) { ids.add(i.kind + i.id); out.push(meu(i, citados[k].tmdb)); } });
    return out.slice(0, teto);
  } catch { return []; }
}
export const titlesByPersonOwned = async (id: number) => queTenho(await tmdb.obrasDaPessoa(id, aqui()).catch(() => []), 60);
export const franchiseOwned = async (id: number) => queTenho(await tmdb.colecao(id, aqui()).catch(() => []));
export const similarTitles = async (id: number, tipo = 'movie') =>
  (id ? queTenho(await tmdb.parecidos(id, tipo === 'tv' ? 'tv' : 'movie', aqui()).catch(() => [])) : []);

export async function catalogRails(kind?: 'movie' | 'series', adult = false): Promise<CatalogRail[]> {
  try {
    return (await consultar('fileiras', kind ?? null, adult)).map((f) => ({
      key: f.chave.startsWith('cat:') ? f.chave : `${f.chave}:${f.tipo}`, title: f.titulo, kind: f.tipo, items: f.itens.map((i) => meu(i)),
    }));
  } catch { return []; }
}
