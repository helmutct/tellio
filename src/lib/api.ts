/**
 * Canais e programação para as telas. Fala direto com o provedor, sem servidor
 * no meio. Filmes e séries em `vod.ts`; TMDB em `enrich.ts`.
 *
 * ⚠️ NA TV O CUSTO É POR PEDIDO, NÃO POR BYTE: abrir um leva de 1,5 a 2,2 s,
 * mesmo com 1 KB de corpo (medido). Menos pedidos rende mais que pedidos menores.
 */
import { foldText } from './text';
import { genreFromGroup } from './genres';
import { enrichTitle } from './enrich';
import { baixarM3u, enderecosAoVivo } from './provedor/catalogoCliente';
import { comoFonte, conferir, gravarLista, lerLista, ListaInvalida, resumo } from './provedor/fonte';
import { buscarNoGuia, guiaDeVarios, guiaDoCanal } from './provedor/guia';
import { pedirJson } from './provedor/rede';
import { lerCanais, lerCategorias, urlApi, urlCanal, urlReplay } from './provedor/xtream';
import { isAdult } from './adult';
import { detectFormat } from './streamFormat';
import type { Lista } from './provedor/fonte';
import type { Channel, MediaEnvelope, Programme, UserSource } from './types';

export async function listSources(): Promise<UserSource[]> {
  const l = lerLista();
  return l ? [comoFonte(l)] : [];
}

/** Os canais do provedor, agora. Falha de rede lança: lista vazia é outra coisa. */
export async function fetchChannels(sourceId: string): Promise<Channel[]> {
  const l = lerLista();
  if (!l || l.id !== sourceId) return [];
  let crus: Channel[], m3u: Lista['m3u'] | undefined;
  if (l.tipo === 'm3u') {
    const r = await baixarM3u(l.id, l.url ?? '');
    crus = r.canais;
    m3u = { filmes: r.contagem.movie, series: r.contagem.series, guias: r.guias };
  } else {
    const [cats, itens] = await Promise.all([
      pedirJson(urlApi(l, 'get_live_categories')), pedirJson(urlApi(l, 'get_live_streams'), { prazoMs: 60_000 }),
    ]);
    crus = lerCanais(itens, lerCategorias(cats), sourceId);
  }
  const canais = crus.map((c) => ({ ...c, genre: genreFromGroup(c.group), is_adult: c.is_adult || isAdult(c.group) || undefined }));
  const agora = lerLista();
  if (agora?.id === sourceId && (canais.length || m3u)) {
    const carimbo = resumo(canais.map((c) => `${c.tvg_id}|${c.name}|${c.group}|${c.logo ?? ''}`).join('\n'));
    gravarLista({ ...agora, carimbo, atualizadaEm: Math.floor(Date.now() / 1000), ...(m3u ? { m3u } : {}) });
  }
  return canais;
}

/** Relê vencimento e situação da conta. `true` quando ela voltou a valer ou foi renovada. */
export async function refreshAccount(): Promise<boolean> {
  const l = lerLista();
  // Lista M3U não tem conta para conferir: o que ela diz está nos canais.
  if (!l || l.tipo === 'm3u') return false;
  const contaEm = Math.floor(Date.now() / 1000);
  try {
    const n = await conferir(l);
    const agora = lerLista();
    if (agora?.id !== l.id) return false;
    gravarLista({ ...agora, vence: n.vence, conexoes: n.conexoes, fuso: n.fuso, situacao: 'ok', contaEm });
    return (agora.situacao ?? 'ok') !== 'ok' || (n.vence ?? 0) > (agora.vence ?? Infinity);
  } catch (e) {
    // Só a resposta do provedor muda a situação. Sem rede não se sabe nada.
    const motivo = e instanceof ListaInvalida ? e.motivo : null;
    const agora = lerLista();
    if ((motivo === 'inativa' || motivo === 'recusada') && agora?.id === l.id) gravarLista({ ...agora, situacao: motivo, contaEm });
    return false;
  }
}

export interface ProgramEnrich {
  tmdb_id: number | null; media_type: string | null; title: string | null;
  poster: string | null; backdrop: string | null; year: string | null;
  rating: number | null; age_rating: string | null; age_rating_country: string | null; genres: string[];
  overview: string | null; runtime: number | null; description: string | null;
}
/** Capa e sinopse do que está passando, quando é filme ou série conhecida. */
export async function fetchProgramEnrich(_fonte: string, title: string): Promise<ProgramEnrich | null> {
  if (!title.trim()) return null;
  const e = await enrichTitle(title, { kind: 'movie' }) ?? await enrichTitle(title, { kind: 'tv' });
  return e && {
    tmdb_id: e.tmdb_id, media_type: e.media_type, title: e.title, poster: e.poster ?? null, backdrop: e.backdrop ?? null,
    year: e.year ?? null, rating: e.rating ?? null, age_rating: e.age_rating ?? null, age_rating_country: e.age_rating_country ?? null, genres: e.genres,
    overview: e.overview ?? null, runtime: e.runtime ?? null, description: null,
  };
}

export const fetchEpgCached = (_fonte: string, canal: string, inicio: number, fim: number): Promise<Programme[]> =>
  guiaDoCanal(canal, inicio, fim);

/** Vários canais, entregando cada um assim que chega. */
export const fetchEpgBulk = (
  _fonte: string, canais: string[], inicio: number, fim: number, aoChegar?: (m: Map<string, Programme[]>) => void,
): Promise<Map<string, Programme[]>> => guiaDeVarios(canais.filter(Boolean), inicio, fim, aoChegar);

export async function searchEpg(_fonte: string, q: string, inicio: number, fim: number): Promise<Programme[]> {
  const termo = foldText(q.trim());
  return buscarNoGuia((t) => foldText(t).includes(termo), inicio, fim);
}

/** Replay de um programa que já passou, quando o canal guarda arquivo. */
export async function playTimeshift(
  sourceId: string, r: { stream_id: string; start_epoch: number; duration_min: number; title?: string; icon?: string | null },
): Promise<MediaEnvelope> {
  const l = lerLista();
  if (!l) throw new Error('sem lista');
  return {
    id: `xts-${sourceId}-${r.stream_id}-${r.start_epoch}`, kind: 'live_tv', adapter: 'direct', title: r.title || '',
    artwork: r.icon ?? undefined, src: urlReplay(l, r.stream_id, r.start_epoch, r.duration_min, l.fuso),
    streamFormat: 'ts', durationSeconds: r.duration_min * 60, isLive: false, sourceId,
  };
}

export function envelopeForChannel(c: Channel, sourceId: string): MediaEnvelope {
  const l = lerLista();
  // Xtream: primeiro o TS cru, que abre mais rápido; depois HLS, que salva canal teimoso.
  // M3U: o endereço da lista, e as cópias do mesmo canal como reserva.
  const feeds = !l ? [] : l.tipo === 'm3u' ? enderecosAoVivo(l.id, c.tvg_id)
    : [c.tvg_id, ...(c.reservas ?? [])].flatMap((id) => [urlCanal(l, id, 'ts'), urlCanal(l, id, 'm3u8')]);
  return {
    id: `${sourceId}:${c.tvg_id}`, kind: 'live_tv', adapter: 'iptv-channel', title: c.name,
    artwork: c.logo ?? undefined, src: feeds[0] ?? '', streamFormat: l?.tipo === 'm3u' ? detectFormat(feeds[0] ?? '') : 'ts',
    durationSeconds: null, isLive: true, altUrls: feeds.length > 1 ? feeds.slice(1) : undefined, sourceId,
  };
}

