/**
 * Route encode/decode — the URL scheme for every screen the app can show, and
 * the single place that knows how to turn app state into a path and back.
 *
 * Kept pure (no React, no App state) so it's trivially testable and so
 * `App.tsx` never hand-rolls string concatenation for a URL — one function
 * builds a path, one function parses it, and both are the ONLY code that
 * needs to change if a route's shape ever does.
 *
 * Full route table:
 *   /                              → Home (Início)
 *   /tv                            → Guia de canais ao vivo
 *   /movies                        → Catálogo de filmes
 *   /series                        → Catálogo de séries
 *   /search?q=<termo>              → Busca
 *   /mylist                        → Você / Minha lista
 *   /settings                      → Configurações
 *   /title/movie/:sourceId/:id     → Detalhe de um filme (+ ?tmdb=<id>)
 *   /title/series/:sourceId/:id    → Detalhe de uma série (+ ?tmdb=<id>)
 *   /actor/:personId               → Página do ator (+ ?name=<nome>)
 *   /watch/live/:tvgId             → Canal ao vivo em tela cheia
 *   /watch/movie/:sourceId/:id     → Filme em tela cheia
 *   /watch/series/:sourceId/:id/:season/:episode → Episódio em tela cheia
 */
import type { NavRoute } from '../../ui/NavRail';

export type Route =
  | { kind: 'section'; section: NavRoute; q?: string }
  | { kind: 'title'; mediaKind: 'movie' | 'series'; sourceId: string; itemId: string; tmdbId?: number | null }
  | { kind: 'actor'; personId: number; name?: string }
  | { kind: 'watch-live'; tvgId: string }
  | { kind: 'watch-movie'; sourceId: string; itemId: string }
  | { kind: 'watch-series'; sourceId: string; seriesId: string; season: number; episode: number };

const SECTION_PATH: Record<NavRoute, string> = {
  discover: '/', tv: '/tv', movies: '/movies', series: '/series',
  search: '/search', mylist: '/mylist', settings: '/settings',
};
const PATH_SECTION: Record<string, NavRoute> = {
  '': 'discover', tv: 'tv', movies: 'movies', series: 'series',
  search: 'search', mylist: 'mylist', settings: 'settings',
};

const enc = encodeURIComponent;
const dec = decodeURIComponent;

export function pathFor(r: Route): string {
  switch (r.kind) {
    case 'section': {
      const base = SECTION_PATH[r.section];
      return r.q ? `${base}?q=${enc(r.q)}` : base;
    }
    case 'title': {
      const base = `/title/${r.mediaKind}/${enc(r.sourceId)}/${enc(r.itemId)}`;
      return r.tmdbId ? `${base}?tmdb=${r.tmdbId}` : base;
    }
    case 'actor':
      return r.name ? `/actor/${r.personId}?name=${enc(r.name)}` : `/actor/${r.personId}`;
    case 'watch-live':
      return `/watch/live/${enc(r.tvgId)}`;
    case 'watch-movie':
      return `/watch/movie/${enc(r.sourceId)}/${enc(r.itemId)}`;
    case 'watch-series':
      return `/watch/series/${enc(r.sourceId)}/${enc(r.seriesId)}/${r.season}/${r.episode}`;
  }
}

/** Parses `pathname + search` into a Route, or null when it matches nothing
 *  recognised (a stale/foreign/malformed URL) — callers fall back to Home. */
export function parsePath(pathname: string, search: string): Route | null {
  const parts = pathname.split('/').filter(Boolean).map(dec);
  const qs = new URLSearchParams(search);

  if (parts.length === 0) return { kind: 'section', section: 'discover' };

  const [head, ...rest] = parts;

  if (head in PATH_SECTION && rest.length === 0) {
    const section = PATH_SECTION[head];
    const q = qs.get('q');
    return { kind: 'section', section, q: q || undefined };
  }

  if (head === 'title' && rest.length === 3) {
    const [mk, sourceId, itemId] = rest;
    if (mk !== 'movie' && mk !== 'series') return null;
    const tmdb = qs.get('tmdb');
    return { kind: 'title', mediaKind: mk, sourceId, itemId, tmdbId: tmdb ? Number(tmdb) : null };
  }

  if (head === 'actor' && rest.length === 1) {
    const personId = Number(rest[0]);
    if (!Number.isFinite(personId)) return null;
    return { kind: 'actor', personId, name: qs.get('name') || undefined };
  }

  if (head === 'watch') {
    const [what, ...watchRest] = rest;
    if (what === 'live' && watchRest.length === 1) {
      return { kind: 'watch-live', tvgId: watchRest[0] };
    }
    if (what === 'movie' && watchRest.length === 2) {
      return { kind: 'watch-movie', sourceId: watchRest[0], itemId: watchRest[1] };
    }
    if (what === 'series' && watchRest.length === 4) {
      const [sourceId, seriesId, season, episode] = watchRest;
      const s = Number(season), e = Number(episode);
      if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
      return { kind: 'watch-series', sourceId, seriesId, season: s, episode: e };
    }
  }

  return null;
}
