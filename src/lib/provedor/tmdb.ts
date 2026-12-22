/**
 * TMDB direto do aparelho. Opcional: sem chave, tudo aqui devolve vazio e as
 * telas usam o que o provedor manda. A chave é da pessoa, não vai no pacote.
 */
import { CACHE_KEYS } from '../cacheRegistry';
import type { EpisodeMeta, PersonDetail, TitleEnrichment } from '../types';
import type { Procurado } from './catalogo';
import { kvGravar, kvLer } from './kv';
import { comLimite, FalhaDeRede, pedirJson } from './rede';
import { limparTitulo, semelhanca } from './titulos';
import { num, txt } from './xtream';

const API = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p';
const GUARDA_MS = 30 * 24 * 3600_000;
const NAO_ACHOU_MS = 3 * 24 * 3600_000;
const MINIMO = 0.82;
const limite = comLimite(4);

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {});
const lista = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const foto = (p: unknown, t: string) => (txt(p) ? `${IMG}/${t}${txt(p)}` : null);

export function lerChave(): string | null {
  try { return localStorage.getItem(CACHE_KEYS.tmdb) || null; } catch { return null; }
}
export const CHAVE_MUDOU = 'tellio-tmdb';
/** Aceita o token de leitura (v4) ou a chave curta (v3). */
export const chaveValida = (c: string) => /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(c) || /^[0-9a-f]{32}$/i.test(c);
export function gravarChave(c: string): void {
  if (c) localStorage.setItem(CACHE_KEYS.tmdb, c); else localStorage.removeItem(CACHE_KEYS.tmdb);
  window.dispatchEvent(new Event(CHAVE_MUDOU)); // pode ter vindo do celular, com Ajustes aberto
}

function pedir(caminho: string, q: Record<string, string>, chave: string): Promise<unknown> {
  const curta = chave.length === 32;
  const p = new URLSearchParams(curta ? { ...q, api_key: chave } : q);
  return limite(() => pedirJson(`${API}${caminho}?${p.toString()}`, {
    prazoMs: 12_000, cabecalhos: curta ? undefined : { Authorization: `Bearer ${chave}` },
  }));
}
export async function testarChave(c: string): Promise<'ok' | 'recusada' | 'sem-rede'> {
  if (!chaveValida(c)) return 'recusada';
  try { await pedir('/configuration', {}, c); return 'ok'; }
  catch (e) { return e instanceof FalhaDeRede && e.motivo === 'http-401' ? 'recusada' : 'sem-rede'; }
}

/** Guarda a resposta. Falha de rede não é guardada: tentar de novo pode dar certo. */
async function guardado<T>(k: string, f: (chave: string) => Promise<T | null>): Promise<T | null> {
  const chave = lerChave();
  if (!chave) return null;
  const g = await kvLer<{ r: T | null }>(`tmdb:${k}`, GUARDA_MS);
  if (g && (g.v.r !== null || Date.now() - g.em < NAO_ACHOU_MS)) return g.v.r;
  try {
    const r = await f(chave);
    void kvGravar(`tmdb:${k}`, { r });
    return r;
  } catch (e) {
    if (e instanceof FalhaDeRede && e.motivo === 'http-404') { void kvGravar(`tmdb:${k}`, { r: null }); }
    return null;
  }
}

type Tipo = 'movie' | 'tv';

/** O arquivo da capa, quando ela vem do próprio TMDB (a maioria das que o provedor manda). */
export const capaDoTmdb = (url?: string | null): string | null => /image\.tmdb\.org\/t\/p\/\w+(\/[\w-]+\.\w+)/.exec(url ?? '')?.[1] ?? null;

/** Na dúvida, nenhum: um filme trocado é pior que uma página sem sinopse.
 *  A mesma capa decide entre dois filmes de mesmo nome. */
export function escolher(resultados: Obj[], titulo: string, ano: string | null, capa: string | null = null): number | null {
  const igual = capa ? resultados.find((r) => txt(r.poster_path) === capa) : undefined;
  if (igual) return num(igual.id);
  for (const r of resultados) {
    const nomes = [r.title, r.name, r.original_title, r.original_name].map(txt).filter(Boolean);
    if (Math.max(0, ...nomes.map((x) => semelhanca(titulo, x))) < MINIMO) continue;
    const doResultado = (txt(r.release_date) || txt(r.first_air_date)).slice(0, 4);
    if (ano && doResultado && Math.abs(Number(ano) - Number(doResultado)) > 1) continue;
    return num(r.id);
  }
  return null;
}

/** O TMDB só devolve o nome original e o do idioma pedido. A lista traz nomes em
 *  português mesmo com o app noutro idioma: "Mistérios de um Dentista" é "El dentista"
 *  em espanhol. Sem perguntar também no idioma da lista, o título nunca é reconhecido. */
const DA_LISTA = 'pt-BR';
export const idiomasDaBusca = (idioma: string): string[] => [...new Set([DA_LISTA, idioma, 'en-US'])];

/** Os mesmos títulos pedidos em dois idiomas, com os nomes de ambos. */
export function juntarNomes(a: Citado[], b: Citado[]): Citado[] {
  const outros = new Map(b.map((x) => [`${x.tipo}${x.tmdb}`, x.titulos]));
  return a.map((x) => ({ ...x, titulos: [...new Set([...x.titulos, ...(outros.get(`${x.tipo}${x.tmdb}`) ?? [])])] }));
}
async function emTodosOsIdiomas(idioma: string, f: (lingua: string) => Promise<Citado[]>): Promise<Citado[]> {
  const outros = idiomasDaBusca(idioma).filter((l) => l !== idioma);
  const [a, ...resto] = await Promise.all([f(idioma), ...outros.map((l) => f(l).catch((): Citado[] => []))]);
  return resto.reduce(juntarNomes, a);
}

async function achar(nome: string, tipo: Tipo, ano: string | null, idioma: string, capa: string | null): Promise<number | null> {
  const limpo = limparTitulo(nome);
  const a = ano ?? limpo.ano;
  return guardado<number>(`id2:${tipo}:${idioma}:${limpo.titulo.toLowerCase()}:${a ?? ''}:${capa ?? ''}`, async (chave) => {
    for (const language of idiomasDaBusca(idioma)) {
      const r = obj(await pedir(`/search/${tipo}`, {
        query: limpo.titulo, language, include_adult: 'false',
        ...(a ? { [tipo === 'movie' ? 'year' : 'first_air_date_year']: a } : {}),
      }, chave));
      const resultados = lista(r.results), id = escolher(resultados, limpo.titulo, a, capa);
      if (id) return id;
      if (!resultados.length) return null; // os resultados são os mesmos em todo idioma; só os nomes mudam
    }
    return null;
  });
}

interface Classificacao { rotulo: string; pais: string; descritores: string[] }

/**
 * A classificação do país do app; sem ela, a dos EUA, que diz de onde veio.
 * Medido em 2026-12-22 (600 títulos populares): o TMDB tem a da Espanha em 57% dos
 * filmes e 48% das séries; com a dos EUA de reserva, 86% e 73%. Os rótulos
 * americanos (PG-13, R, TV-MA) não se confundem com os de outro país, e a ficha do
 * título diz "Estados Unidos" ao lado. Converter "PG-13" em "12" seria inventar uma
 * classificação que a Espanha não deu.
 */
function classificacao(d: Obj, tipo: Tipo, regiao: string): Classificacao | null {
  const textos = (v: unknown) => (Array.isArray(v) ? v.map((x) => txt(x)).filter(Boolean) : []);
  // "NR" (EUA, Espanha, França) e "Exempt" (Coreia) são o TMDB dizendo que NÃO há classificação.
  const vale = (c: unknown) => !!txt(c) && !/^(nr|exempt|not rated|unrated)$/i.test(txt(c));
  for (const pais of regiao === 'US' ? ['US'] : [regiao, 'US']) {
    if (tipo === 'movie') {
      const datas = lista(lista(obj(d.release_dates).results).find((x) => txt(x.iso_3166_1) === pais)?.release_dates);
      const r = datas.find((x) => vale(x.certification));
      if (!r) continue;
      // Os descritores podem vir em outra data do mesmo país (cinema × streaming) com a mesma classificação.
      const com = [r, ...datas.filter((x) => txt(x.certification) === txt(r.certification))].find((x) => textos(x.descriptors).length);
      return { rotulo: txt(r.certification), pais, descritores: textos(com?.descriptors) };
    }
    const r = lista(obj(d.content_ratings).results).find((x) => txt(x.iso_3166_1) === pais && vale(x.rating));
    if (r) return { rotulo: txt(r.rating), pais, descritores: textos(r.descriptors) };
  }
  return null;
}
function trailer(d: Obj, lingua: string): string | null {
  const v = lista(obj(d.videos).results).filter((x) => txt(x.site) === 'YouTube' && txt(x.key));
  for (const l of [lingua, 'en']) for (const t of ['Trailer', 'Teaser']) {
    const a = v.find((x) => txt(x.type) === t && txt(x.iso_639_1).toLowerCase() === l);
    if (a) return txt(a.key);
  }
  return null;
}
function procurado(r: Obj, tipo: Tipo): Procurado & { tmdb: number } {
  return {
    tmdb: num(r.id) ?? 0, tipo: tipo === 'tv' ? 'series' : 'movie',
    titulos: [r.title, r.name, r.original_title, r.original_name].map(txt).filter(Boolean),
    ano: (txt(r.release_date) || txt(r.first_air_date)).slice(0, 4) || null,
  };
}
export type Citado = ReturnType<typeof procurado>;

interface Ficha { e: TitleEnrichment; parecidos: Citado[] }

export function montarFicha(d: Obj, tipo: Tipo, regiao: string, lingua: string): Ficha {
  const creditos = obj(d.credits), colecao = obj(d.belongs_to_collection);
  const nomes = (v: unknown) => lista(v).map((x) => txt(x.name)).filter(Boolean);
  const duracao = num(d.runtime) ?? num((d.episode_run_time as unknown[] | undefined)?.[0]);
  const idade = classificacao(d, tipo, regiao);
  const vistos = new Set<number>();
  const parecidos = [...lista(obj(d.recommendations).results), ...lista(obj(d.similar).results)]
    .map((r) => procurado(r, tipo)).filter((p) => p.tmdb && !vistos.has(p.tmdb) && vistos.add(p.tmdb));
  return {
    parecidos,
    e: {
      tmdb_id: num(d.id) ?? 0, media_type: tipo, title: txt(d.title) || txt(d.name),
      original_title: txt(d.original_title) || txt(d.original_name) || null,
      year: (txt(d.release_date) || txt(d.first_air_date)).slice(0, 4) || null,
      overview: txt(d.overview) || null, tagline: txt(d.tagline) || null,
      rating: num(d.vote_average) || null, vote_count: num(d.vote_count) || null,
      age_rating: idade?.rotulo ?? null, age_rating_country: idade?.pais ?? null, age_rating_descriptors: idade?.descritores ?? [],
      genres: nomes(d.genres),
      keywords: nomes(obj(d.keywords).keywords ?? obj(d.keywords).results).slice(0, 10), runtime: duracao,
      poster: foto(d.poster_path, 'w500'), backdrop: foto(d.backdrop_path, 'w780'),
      imdb_id: txt(obj(d.external_ids).imdb_id) || txt(d.imdb_id) || null, trailer: trailer(d, lingua),
      collection_id: num(colecao.id), collection_name: txt(colecao.name) || null,
      cast: lista(creditos.cast).filter((c) => num(c.id)).slice(0, 20).map((c) => ({
        person_id: num(c.id)!, name: txt(c.name), character: txt(c.character) || null, profile: foto(c.profile_path, 'w185'),
      })),
      director: txt(lista(creditos.crew).find((c) => txt(c.job) === 'Director')?.name) || null,
      creators: tipo === 'tv' ? nomes(d.created_by).slice(0, 3) : [],
      countries: nomes(d.production_countries),
      country_codes: lista(d.production_countries).map((x) => txt(x.iso_3166_1)).filter(Boolean),
      original_language: txt(d.original_language) || null,
      number_of_seasons: tipo === 'tv' ? num(d.number_of_seasons) : null,
      number_of_episodes: tipo === 'tv' ? num(d.number_of_episodes) : null,
      similar: parecidos.map((p) => p.tmdb),
    },
  };
}

function ficha(id: number, tipo: Tipo, idioma: string, regiao: string): Promise<Ficha | null> {
  const lingua = idioma.split('-')[0];
  // f2: a ficha ganhou o país e os descritores da classificação, e os criadores da série.
  return guardado<Ficha>(`f2:${tipo}:${id}:${idioma}`, async (chave) => {
    const d = obj(await pedir(`/${tipo}/${id}`, {
      language: idioma, include_video_language: `${lingua},en`,
      append_to_response: `credits,external_ids,keywords,videos,recommendations,similar,${tipo === 'movie' ? 'release_dates' : 'content_ratings'}`,
    }, chave));
    if (lingua !== 'en' && !txt(d.overview)) {
      const en = obj(await pedir(`/${tipo}/${id}`, { language: 'en-US' }, chave).catch(() => null));
      d.overview = en.overview; d.tagline = txt(d.tagline) || en.tagline;
    }
    return montarFicha(d, tipo, regiao, lingua);
  });
}

export interface Idioma { idioma: string; regiao: string }

export async function detalhes(nome: string, tipo: Tipo, id: number | null, ano: string | null, l: Idioma, capa?: string | null): Promise<TitleEnrichment | null> {
  const achado = id ?? await achar(nome, tipo, ano, l.idioma, capaDoTmdb(capa));
  return achado ? (await ficha(achado, tipo, l.idioma, l.regiao))?.e ?? null : null;
}
export async function parecidos(id: number, tipo: Tipo, l: Idioma): Promise<Citado[]> {
  const a = (await ficha(id, tipo, l.idioma, l.regiao))?.parecidos ?? [];
  if (!a.length) return a;
  return await guardado<Citado[]>(`s2:${tipo}:${id}:${l.idioma}`, (chave) => emTodosOsIdiomas(l.idioma, async (language) => {
    if (language === l.idioma) return a;
    const d = obj(await pedir(`/${tipo}/${id}`, { language, append_to_response: 'recommendations,similar' }, chave));
    return [...lista(obj(d.recommendations).results), ...lista(obj(d.similar).results)].map((r) => procurado(r, tipo));
  })) ?? a;
}
export async function colecao(id: number, l: Idioma): Promise<Citado[]> {
  return await guardado<Citado[]>(`c3:${id}:${l.idioma}`, (chave) => emTodosOsIdiomas(l.idioma, async (language) =>
    lista(obj(await pedir(`/collection/${id}`, { language }, chave)).parts).map((p) => procurado(p, 'movie')))) ?? [];
}
export async function obrasDaPessoa(id: number, l: Idioma): Promise<Citado[]> {
  return await guardado<Citado[]>(`o3:${id}:${l.idioma}`, (chave) => emTodosOsIdiomas(l.idioma, async (language) =>
    lista(obj(await pedir(`/person/${id}/combined_credits`, { language }, chave)).cast)
      .sort((a, b) => (num(b.popularity) ?? 0) - (num(a.popularity) ?? 0)).slice(0, 150)
      .map((p) => procurado(p, txt(p.media_type) === 'tv' ? 'tv' : 'movie')))) ?? [];
}
export function pessoa(id: number, l: Idioma): Promise<PersonDetail | null> {
  return guardado<PersonDetail>(`p:${id}:${l.idioma}`, async (chave) => {
    const d = obj(await pedir(`/person/${id}`, { language: l.idioma }, chave));
    let bio = txt(d.biography);
    if (!bio && !l.idioma.startsWith('en')) bio = txt(obj(await pedir(`/person/${id}`, { language: 'en-US' }, chave).catch(() => null)).biography);
    return {
      person_id: id, name: txt(d.name), profile: foto(d.profile_path, 'w342'),
      biography: bio ? bio.split('\n\n')[0].slice(0, 600) : null, known_for: txt(d.known_for_department) || null,
    };
  });
}
export async function episodios(id: number, temporada: number, l: Idioma): Promise<EpisodeMeta[]> {
  return await guardado<EpisodeMeta[]>(`e:${id}:${temporada}:${l.idioma}`, async (chave) =>
    lista(obj(await pedir(`/tv/${id}/season/${temporada}`, { language: l.idioma }, chave)).episodes).map((e) => ({
      episode_number: num(e.episode_number) ?? 0, name: txt(e.name), overview: txt(e.overview), still: foto(e.still_path, 'w300'),
      air_date: txt(e.air_date) || null, runtime: num(e.runtime), vote_average: num(e.vote_average) || null,
    }))) ?? [];
}
