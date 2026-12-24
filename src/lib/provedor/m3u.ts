/**
 * A lista M3U: o arquivo de texto com `#EXTINF` e um endereço por linha.
 * Funções puras, sem rede.
 *
 * Veio do leitor do servidor antigo (`m3u_parser.py`): aceita aspas simples ou
 * duplas, nomes de atributo com `-` ou `_`, `#EXTGRP` numa linha à parte, e uma
 * linha ruim não derruba o resto de uma lista de 50 mil.
 *
 * O que o servidor não fazia: separar o que é canal do que é filme e episódio.
 * Uma lista de provedor traz tudo junto; aqui o filme vai para Filmes, o
 * episódio vira série com temporadas, e só o resto é canal.
 *
 * ⚠️ O endereço de cada item costuma levar usuário e senha ou um token. Ele
 * não entra em `Channel` nem em `ItemCru`: vai num mapa à parte, guardado só
 * no aparelho e usado só na hora de tocar.
 */
import { isAdult } from '../adult';
import type { Channel, SeriesEpisode, VodCategory } from '../types';
import { resumo } from './resumo';
import { dobrar, limparTitulo } from './titulos';
import { lerLink, type Credencial, type ItemCru } from './xtream';

export interface EntradaM3u {
  nome: string; logo: string | null; grupo: string; tvgId: string;
  pais: string | null; idioma: string | null; url: string;
}

const ATRIBUTO = /([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function primeiro(a: Map<string, string>, ...ks: string[]): string {
  for (const k of ks) { const v = a.get(k)?.trim(); if (v) return v; }
  return '';
}

function lerExtinf(linha: string): Omit<EntradaM3u, 'url'> {
  // A vírgula que separa atributos do nome é a primeira FORA de aspas.
  let virgula = -1, aspa = '';
  for (let i = 8; i < linha.length; i++) {
    const c = linha[i];
    if (aspa) { if (c === aspa) aspa = ''; } else if (c === '"' || c === "'") aspa = c; else if (c === ',') { virgula = i; break; }
  }
  const cabeca = virgula >= 0 ? linha.slice(0, virgula) : linha;
  const cauda = virgula >= 0 ? linha.slice(virgula + 1).trim() : '';
  const a = new Map<string, string>();
  for (const m of cabeca.matchAll(ATRIBUTO)) a.set(m[1].toLowerCase().replace(/_/g, '-'), m[2] ?? m[3] ?? '');
  const pais = primeiro(a, 'tvg-country', 'tvg-countries', 'country').toUpperCase().slice(0, 2);
  return {
    tvgId: primeiro(a, 'tvg-id', 'tvg-chno-id', 'channel-id'),
    nome: cauda || primeiro(a, 'tvg-name', 'tvg-title') || '?',
    logo: primeiro(a, 'tvg-logo', 'logo', 'tvg-logo-small') || null,
    grupo: primeiro(a, 'group-title', 'group'),
    pais: pais || null,
    idioma: primeiro(a, 'tvg-language', 'tvg-lang', 'language') || null,
  };
}

/** Parece uma lista M3U? Olha só o começo. */
export function ehM3u(texto: string): boolean {
  const c = texto.slice(0, 4096).replace(/^\uFEFF/, '').trimStart();
  return c.startsWith('#EXTM3U') || c.includes('#EXTINF');
}

/** Os endereços de guia (XMLTV) que a lista anuncia no cabeçalho.
 *  O cabeçalho pode ter mais de uma linha #EXTM3U: há listas que põem um crédito
 *  na primeira e o guia na segunda. Vale toda linha #EXTM3U antes da primeira entrada. */
export function guiasDoCabecalho(texto: string): string[] {
  const inicio = texto.slice(0, 16_384);
  const corte = inicio.indexOf('#EXTINF');
  const cabeca = corte >= 0 ? inicio.slice(0, corte) : inicio;
  const out: string[] = [];
  for (const [, linha] of cabeca.matchAll(/^\uFEFF?[ \t]*(#EXTM3U[^\r\n]*)/gm)) {
    for (const m of linha.matchAll(ATRIBUTO)) {
      if (!/^(url-tvg|x-tvg-url|tvg-url)$/i.test(m[1])) continue;
      for (const u of (m[2] ?? m[3] ?? '').split(',')) if (/^https?:\/\//i.test(u.trim())) out.push(u.trim());
    }
  }
  return [...new Set(out)];
}

export function* lerEntradas(texto: string): Generator<EntradaM3u> {
  let pendente: Omit<EntradaM3u, 'url'> | null = null;
  let grupoAparte = '';
  let ini = 0;
  while (ini < texto.length) {
    let fim = texto.indexOf('\n', ini);
    if (fim < 0) fim = texto.length;
    const linha = texto.slice(ini, fim).trim();
    ini = fim + 1;
    if (!linha) continue;
    if (linha.startsWith('#EXTINF')) { pendente = lerExtinf(linha); continue; }
    if (linha.startsWith('#EXTGRP')) { grupoAparte = linha.slice(linha.indexOf(':') + 1).trim(); continue; }
    if (linha.startsWith('#')) continue; // #EXTM3U, #EXTVLCOPT, #KODIPROP, #EXT-X-…
    if (!pendente || !/^(https?|rtmps?|rtsp|udp|rtp):\/\//i.test(linha)) { pendente = null; continue; }
    yield { ...pendente, grupo: pendente.grupo || grupoAparte, url: linha };
    pendente = null;
    grupoAparte = '';
  }
}

// --- O que é cada item ----------------------------------------------------------

const ARQUIVO = /\.(mp4|mkv|avi|mov|m4v|wmv|flv|webm|mpe?g|divx|3gp|ogv)$/i;

export interface Episodio { serie: string; t: number; e: number; titulo: string }

/** "Dark S01E02", "Dark S1 E2 - Mentiras", "Dark T01 EP02", "Dark 1x02". */
export function lerEpisodio(nome: string): Episodio | null {
  const m = /^(.*?)[\s._\-|:]*\b(?:S(\d{1,2})[\s._-]*E[Pp]?(\d{1,4})|T(\d{1,2})[\s._-]*E[Pp]?(\d{1,4})|(\d{1,2})x(\d{1,3}))\b[\s._\-|:]*(.*)$/i.exec(nome);
  if (!m) return null;
  const serie = m[1].replace(/[\s._\-|:]+$/, '').trim();
  if (!serie) return null;
  return { serie, t: Number(m[2] ?? m[4] ?? m[6]), e: Number(m[3] ?? m[5] ?? m[7]), titulo: m[8].trim() };
}

export type Tipo = 'live' | 'movie' | 'episode';
export function tipoDe(e: EntradaM3u): Tipo {
  let caminho = '';
  try { caminho = new URL(e.url).pathname.toLowerCase(); } catch { return 'live'; }
  if (/\/series\//.test(caminho)) return 'episode';
  if (/\/movies?\//.test(caminho) || ARQUIVO.test(caminho)) return lerEpisodio(e.nome) ? 'episode' : 'movie';
  return 'live';
}

// --- A lista inteira --------------------------------------------------------------

export interface ListaM3uLida {
  canais: Channel[];
  /** Endereços de cada canal: o primeiro é o principal, os outros são reservas. */
  aoVivo: Record<string, string[]>;
  filmes: { cats: VodCategory[]; itens: ItemCru[] };
  series: { cats: VodCategory[]; itens: ItemCru[] };
  /** Endereço de cada filme e episódio, pelo id. */
  vod: Record<string, string>;
  episodios: Record<string, SeriesEpisode[]>;
  guias: string[];
  /** Quando os endereços são de um painel Xtream: com ele, há guia, replay e capas. */
  xtream: Credencial | null;
}

const MAX_RESERVAS = 6;
const extensao = (u: string) => /\.(\w{2,4})(?:[?#]|$)/.exec(u)?.[1]?.toLowerCase() ?? null;
const idCategoria = (g: string) => `g${resumo(g).slice(0, 10)}`;

/** Os endereços de um painel Xtream, quando quase todos apontam para a mesma conta. */
function contaXtream(urls: string[]): Credencial | null {
  if (!urls.length) return null;
  const conta = new Map<string, { c: Credencial; n: number }>();
  for (const u of urls.slice(0, 400)) {
    const c = lerLink(u);
    if (!c) continue;
    const k = `${c.base}|${c.usuario}|${c.senha}`;
    conta.set(k, { c, n: (conta.get(k)?.n ?? 0) + 1 });
  }
  const melhor = [...conta.values()].sort((a, b) => b.n - a.n)[0];
  return melhor && melhor.n >= Math.min(urls.length, 400) * 0.8 ? melhor.c : null;
}

export function lerListaM3u(texto: string, fonte: string): ListaM3uLida {
  const canais: Channel[] = [], aoVivo: Record<string, string[]> = {};
  const porChave = new Map<string, Channel>();
  const vod: Record<string, string> = {}, episodios: Record<string, SeriesEpisode[]> = {};
  const filmes: ItemCru[] = [], series = new Map<string, ItemCru>();
  const catsFilme = new Map<string, VodCategory>(), catsSerie = new Map<string, VodCategory>();
  const usados = new Set<string>(), amostra: string[] = [];
  const guias = guiasDoCabecalho(texto);
  const unico = (id: string) => { let x = id, n = 2; while (usados.has(x)) x = `${id}-${n++}`; usados.add(x); return x; };
  const cat = (m: Map<string, VodCategory>, g: string) => {
    const nome = g.trim() || '—', id = idCategoria(nome);
    if (!m.has(id)) m.set(id, { category_id: id, name: nome });
    return id;
  };

  for (const e of lerEntradas(texto)) {
    if (amostra.length < 400) amostra.push(e.url);
    const tipo = tipoDe(e);
    const adulto = isAdult(e.grupo);
    if (tipo === 'live') {
      // O mesmo canal repetido (outra qualidade, outro servidor) vira reserva, não outra linha.
      const chave = e.tvgId ? `id:${e.tvgId}` : `nm:${dobrar(e.nome)}|${e.grupo}`;
      const ja = porChave.get(chave);
      if (ja) {
        const us = aoVivo[ja.tvg_id];
        if (!us.includes(e.url) && us.length <= MAX_RESERVAS) us.push(e.url);
        continue;
      }
      const id = unico(`m${resumo(chave)}`);
      const c: Channel = {
        tvg_id: id, stream_id: null, epg_id: e.tvgId || (guias.length ? `nome:${dobrar(e.nome)}` : null), name: e.nome, logo: e.logo, group: e.grupo,
        country: e.pais, language: e.idioma, tv_archive: false, tv_archive_days: 0, is_adult: adulto || undefined, source_id: fonte,
      };
      porChave.set(chave, c);
      canais.push(c);
      aoVivo[id] = [e.url];
      continue;
    }
    const ep = tipo === 'episode' ? lerEpisodio(e.nome) : null;
    if (!ep) {
      const id = unico(`f${resumo(`${e.grupo}|${e.nome}`)}`);
      filmes.push({
        id, nome: e.nome, capa: e.logo, cat: cat(catsFilme, e.grupo), ext: extensao(e.url),
        em: 0, nota: 0, ano: limparTitulo(e.nome).ano, adulto,
      });
      vod[id] = e.url;
      continue;
    }
    const chaveSerie = dobrar(ep.serie);
    if (!chaveSerie) continue;
    const sid = `s${resumo(chaveSerie)}`;
    let s = series.get(sid);
    if (!s) {
      s = { id: sid, nome: ep.serie, capa: e.logo, cat: cat(catsSerie, e.grupo), ext: null, em: 0, nota: 0, ano: limparTitulo(ep.serie).ano, adulto };
      series.set(sid, s);
      episodios[sid] = [];
    }
    const eps = episodios[sid];
    if (eps.some((x) => x.season === ep.t && x.episode === ep.e)) continue; // outra cópia do mesmo episódio
    const eid = unico(`e${resumo(`${chaveSerie}|${ep.t}|${ep.e}`)}`);
    eps.push({ episode_id: eid, title: ep.titulo, season: ep.t, episode: ep.e, ext: extensao(e.url) });
    vod[eid] = e.url;
  }

  for (const eps of Object.values(episodios)) eps.sort((a, b) => a.season - b.season || a.episode - b.episode);
  return {
    canais, aoVivo,
    filmes: { cats: [...catsFilme.values()], itens: filmes },
    series: { cats: [...catsSerie.values()], itens: [...series.values()] },
    vod, episodios, guias, xtream: contaXtream(amostra),
  };
}
