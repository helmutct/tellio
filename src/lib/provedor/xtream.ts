/**
 * O formato do painel Xtream: leitura tolerante das respostas e montagem dos
 * endereços. Funções puras, sem rede.
 *
 * Painéis mandam número como texto, `[]` no lugar de `{}` e campos ausentes.
 * Nada aqui confia no tipo do que chega.
 */
import type { Channel, Programme, SeriesDetail, SeriesEpisode, VodCategory, VodContent, VodInfo } from '../types';

export interface Credencial { base: string; usuario: string; senha: string }

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {});
const lista = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as Obj[] : []);
export function txt(v: unknown): string {
  return typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '';
}
export function num(v: unknown): number | null {
  if (txt(v) === '') return null;
  const n = Number(txt(v));
  return Number.isFinite(n) ? n : null;
}
function idTmdb(...vs: unknown[]): number | null {
  for (const v of vs) { const n = num(v); if (n && n > 0 && Number.isInteger(n)) return n; }
  return null;
}
function primeiraUrl(v: unknown): string | null {
  const x = Array.isArray(v) ? v.map(txt).find(Boolean) : txt(v);
  return x || null;
}

// --- Endereços ----------------------------------------------------------------

const seg = encodeURIComponent;

export function urlApi(c: Credencial, acao?: string, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams({ username: c.usuario, password: c.senha, ...(acao ? { action: acao } : {}), ...extra });
  return `${c.base}/player_api.php?${q.toString()}`;
}
export const urlCanal = (c: Credencial, id: string, formato: 'ts' | 'm3u8') =>
  `${c.base}/live/${seg(c.usuario)}/${seg(c.senha)}/${seg(id)}.${formato}`;
export const urlFilme = (c: Credencial, id: string, ext?: string | null) =>
  `${c.base}/movie/${seg(c.usuario)}/${seg(c.senha)}/${seg(id)}.${(ext || 'mp4').replace(/^\./, '')}`;
export const urlEpisodio = (c: Credencial, id: string, ext?: string | null) =>
  `${c.base}/series/${seg(c.usuario)}/${seg(c.senha)}/${seg(id)}.${(ext || 'mp4').replace(/^\./, '')}`;

/** Replay. O horário vai no fuso do SERVIDOR, não no do aparelho nem em UTC. */
export function urlReplay(c: Credencial, id: string, inicio: number, minutos: number, fuso: string | null): string {
  const partes: Record<string, string> = {};
  let f: Intl.DateTimeFormat;
  const op: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  try { f = new Intl.DateTimeFormat('en-GB', { ...op, timeZone: fuso || 'UTC' }); } catch { f = new Intl.DateTimeFormat('en-GB', { ...op, timeZone: 'UTC' }); }
  for (const p of f.formatToParts(new Date(inicio * 1000))) partes[p.type] = p.value;
  const quando = `${partes.year}-${partes.month}-${partes.day}:${partes.hour}-${partes.minute}`;
  return `${c.base}/timeshift/${seg(c.usuario)}/${seg(c.senha)}/${Math.max(1, Math.round(minutos))}/${quando}/${seg(id)}.ts`;
}

/** Reconhece uma credencial num link de lista ou num link de canal/filme/episódio. */
export function lerLink(texto: string): Credencial | null {
  let u: URL;
  try { u = new URL(texto.trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const base = u.origin;
  const usuario = u.searchParams.get('username'), senha = u.searchParams.get('password');
  if (usuario && senha) return { base, usuario, senha };
  const p = u.pathname.split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  if (/^(live|movie|series)$/.test(p[0] ?? '') && p.length === 4) return { base, usuario: p[1], senha: p[2] };
  if (p.length === 3 && /^\d+(\.\w+)?$/.test(p[2])) return { base, usuario: p[0], senha: p[1] };
  return null;
}

/** Normaliza o que a pessoa digitou no campo "endereço" ("painel.com:8080/"). */
export function lerServidor(texto: string): string | null {
  const cru = texto.trim();
  if (!cru) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(cru) ? cru : `http://${cru}`);
    return /^https?:$/.test(u.protocol) && u.hostname ? u.origin : null;
  } catch { return null; }
}

// --- Leitura --------------------------------------------------------------------

export type EstadoDaConta = 'ok' | 'recusada' | 'inativa' | 'nao-e-painel';
export interface Conta {
  estado: EstadoDaConta;
  vence: number | null;
  conexoes: number | null;
  fuso: string | null;
}
export function lerConta(raw: unknown): Conta {
  const r = obj(raw), u = obj(r.user_info), s = obj(r.server_info);
  const base = { vence: num(u.exp_date) || null, conexoes: num(u.max_connections), fuso: txt(s.timezone) || null };
  if (!('user_info' in r)) return { estado: 'nao-e-painel', ...base };
  if (txt(u.auth) !== '1') return { estado: 'recusada', ...base };
  const st = txt(u.status).toLowerCase();
  return { estado: !st || st === 'active' || st === 'trial' ? 'ok' : 'inativa', ...base };
}

export function lerCategorias(raw: unknown): VodCategory[] {
  return lista(raw).map((c) => ({ category_id: txt(c.category_id), name: txt(c.category_name) || '—' })).filter((c) => c.category_id);
}

/**
 * Canais ao vivo. `tvg_id` recebe o número do stream, que é único: o código de
 * guia do provedor se repete (3.370 canais dividem 2.198 códigos na lista real)
 * e, como identidade, tocaria o canal errado. O código vai em `epg_id`.
 * Sem endereço: ele leva a senha, então só é montado na hora de tocar.
 */
export function lerCanais(raw: unknown, categorias: VodCategory[], fonte: string): Channel[] {
  const grupo = new Map(categorias.map((x) => [x.category_id, x.name.trim()]));
  const vistos = new Set<string>();
  const out: Channel[] = [];
  for (const s of lista(raw)) {
    const id = txt(s.stream_id);
    if (!id || vistos.has(id)) continue;
    vistos.add(id);
    out.push({
      tvg_id: id, stream_id: id, epg_id: txt(s.epg_channel_id) || null,
      name: txt(s.name) || id, logo: txt(s.stream_icon) || null,
      group: grupo.get(txt(s.category_id)) ?? '', country: null, language: null,
      tv_archive: (num(s.tv_archive) ?? 0) > 0, tv_archive_days: num(s.tv_archive_duration) ?? 0,
      is_adult: txt(s.is_adult) === '1' || undefined, source_id: fonte,
    });
  }
  return dobrarHevc(out);
}

const CODEC = /[\s._-]*\b(h\.?265|hevc|x265|h\.?264|x264|avc)\b[\s._-]*/gi;
const HEVC = /\b(h\.?265|hevc|x265)\b/i;
const semCodec = (n: string) => n.replace(CODEC, ' ').replace(/\s{2,}/g, ' ').trim().toLowerCase();

/** "GLOBO SP H265" vira reserva de "GLOBO SP", que decodifica mais leve. */
function dobrarHevc(canais: Channel[]): Channel[] {
  const leves = new Map<string, Channel>();
  for (const c of canais) if (!HEVC.test(c.name)) { const k = `${c.group}|${semCodec(c.name)}`; if (!leves.has(k)) leves.set(k, c); }
  return canais.filter((c) => {
    const par = HEVC.test(c.name) ? leves.get(`${c.group}|${semCodec(c.name)}`) : undefined;
    if (!par) return true;
    par.reservas = [...(par.reservas ?? []), c.tvg_id];
    return false;
  });
}

/** Um item do índice. Nomes curtos: são dezenas de milhares em memória. */
export interface ItemCru {
  id: string; nome: string; capa: string | null; cat: string; ext: string | null;
  em: number; nota: number; ano: string | null; adulto: boolean;
}
export function lerItens(raw: unknown, tipo: VodContent): ItemCru[] {
  const out: ItemCru[] = [];
  for (const it of lista(raw)) {
    const id = txt(tipo === 'series' ? it.series_id : it.stream_id);
    if (!id) continue;
    const data = txt(it.releaseDate ?? it.release_date ?? it.releasedate ?? it.year);
    out.push({
      id, nome: txt(it.name) || txt(it.title) || id,
      capa: txt(it.stream_icon) || txt(it.cover) || txt(it.cover_big) || txt(it.movie_image) || null,
      cat: txt(it.category_id), ext: tipo === 'series' ? null : txt(it.container_extension) || null,
      em: num(it.added) ?? num(it.last_modified) ?? 0, nota: num(it.rating) ?? 0,
      ano: /^\d{4}/.test(data) ? data.slice(0, 4) : null, adulto: txt(it.is_adult) === '1',
    });
  }
  return out;
}

export function lerFilme(raw: unknown): VodInfo {
  const r = obj(raw), i = obj(r.info), m = obj(r.movie_data);
  const data = txt(i.releasedate ?? i.release_date ?? i.releaseDate);
  return {
    tmdb_id: idTmdb(i.tmdb_id, i.tmdb, m.tmdb_id), name: txt(m.name) || txt(i.name) || null,
    ext: txt(m.container_extension) || null, trailer: txt(i.youtube_trailer) || null,
    plot: txt(i.plot) || txt(i.description) || null, cast: txt(i.cast) || txt(i.actors) || null,
    director: txt(i.director) || null, genre: txt(i.genre) || null,
    year: /^\d{4}/.test(data) ? data.slice(0, 4) : null, rating: txt(i.rating) || null,
    backdrop: primeiraUrl(i.backdrop_path ?? i.backdrop), icon: txt(i.movie_image) || txt(i.cover_big) || null,
    runtime: Math.round((num(i.duration_secs) ?? 0) / 60) || null,
  };
}

/** "S01E143" no título quando o painel não manda nome: melhor deixar vazio. */
const SO_CODIGO = /^(?:.*\bS\d{1,2}\s?E\d{1,4}|T\d+\s?EP?\d+)$/i;

export function lerSerie(id: string, raw: unknown): SeriesDetail {
  const r = obj(raw), i = obj(r.info);
  const porTemporada = new Map<number, SeriesEpisode[]>();
  const add = (chave: string, e: Obj) => {
    const eid = txt(e.id);
    if (!eid) return;
    const t = num(chave) ?? num(e.season) ?? 1;
    const n = num(e.episode_num) ?? 0;
    const titulo = txt(e.title) || txt(e.name);
    const eps = porTemporada.get(t) ?? [];
    eps.push({ episode_id: eid, title: SO_CODIGO.test(titulo) ? '' : titulo, season: t, episode: n, ext: txt(e.container_extension) || null });
    porTemporada.set(t, eps);
  };
  if (Array.isArray(r.episodes)) {
    // Dois formatos em lista: episódios soltos, ou uma lista por temporada.
    r.episodes.forEach((x, k) => {
      if (Array.isArray(x)) for (const e of lista(x)) add(txt(e.season) || String(k + 1), e);
      else { const e = obj(x); add(txt(e.season), e); }
    });
  } else {
    for (const [t, eps] of Object.entries(obj(r.episodes))) for (const e of lista(Array.isArray(eps) ? eps : Object.values(obj(eps)))) add(t, e);
  }
  const seasons: Record<string, SeriesEpisode[]> = {};
  for (const t of [...porTemporada.keys()].sort((a, b) => a - b)) {
    seasons[String(t)] = porTemporada.get(t)!.sort((a, b) => a.episode - b.episode);
  }
  const data = txt(i.releaseDate) || txt(i.release_date) || txt(i.releasedate);
  return {
    series_id: id, name: txt(i.name), plot: txt(i.plot) || null,
    cover: txt(i.cover) || txt(i.cover_big) || null, tmdb_id: idTmdb(i.tmdb_id, i.tmdb), seasons,
    genre: txt(i.genre) || null, year: /^\d{4}/.test(data) ? data.slice(0, 4) : null, rating: txt(i.rating) || null,
    backdrop: primeiraUrl(i.backdrop_path), director: txt(i.director) || null, cast: txt(i.cast) || null,
  };
}

function base64Utf8(v: unknown): string {
  const s = txt(v);
  if (!s) return '';
  try {
    const bin = atob(s);
    return new TextDecoder('utf-8').decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))).trim();
  } catch { return s; } // alguns painéis mandam em texto puro
}

export function lerGuia(raw: unknown, canal: string): Programme[] {
  return lista(obj(raw).epg_listings).map((p) => ({
    channel_id: canal, start_epoch: num(p.start_timestamp) ?? 0, stop_epoch: num(p.stop_timestamp) ?? 0,
    title: base64Utf8(p.title), description: base64Utf8(p.description) || null, category: null,
  })).filter((p) => p.title && p.start_epoch > 0 && p.stop_epoch > p.start_epoch)
    .sort((a, b) => a.start_epoch - b.start_epoch);
}
