/**
 * useTitleEnrichment — resolve a title to rich TMDB metadata (landscape backdrop,
 * synopsis, year · ★ · genres) for the spotlight/billboard heroes, with one
 * shared cache + an optional debounce.
 *
 * Used by both the Movies/Series focus-reveal spotlight (debounced, because focus
 * sweeps across many cards) and the Home billboard (no debounce — a single
 * featured title on load). Keeping the cache + fetch lifecycle here means both
 * heroes behave identically and we never hold two copies of this logic.
 */
import { useEffect, useState } from 'react';
import { enrichTitle } from './enrich';
import { fichaPeloProvedor } from './fichaDoProvedor';
import { lerChave } from './provedor/tmdb';
import { getLocale } from './i18n';
import type { TitleEnrichment } from './types';

/**
 * Cross-component cache, PERSISTED to localStorage so re-launching the app doesn't
 * re-hit TMDB for the same titles (the in-memory-only version threw all enrichment
 * away on every relaunch). `null` value = a confirmed no-match (no retry). Bounded
 * + TTL'd so it never grows without limit on the weak TV.
 */
const LS_KEY = 'tellio-enrich-v3';   // v2: cache key is locale-scoped (localized metadata)
const TTL_MS = 7 * 24 * 60 * 60 * 1000;   // a title's metadata is stable for a week
const MAX_ENTRIES = 250;                  // ~weeks of browsing; keeps localStorage small

interface CacheEntry { e: TitleEnrichment | null; t: number }
const cache = new Map<string, CacheEntry>();

(function hydrate() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return;
    const obj = JSON.parse(raw) as Record<string, CacheEntry>;
    const now = Date.now();
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v.t === 'number' && now - v.t < TTL_MS) cache.set(k, v);
    }
  } catch { /* corrupt/absent — start empty */ }
})();

function remember(key: string, e: TitleEnrichment | null): void {
  cache.set(key, { e, t: Date.now() });
  try {
    if (cache.size > MAX_ENTRIES) {
      // Drop the oldest entries down to the cap (cheap LRU-by-timestamp).
      const newest = [...cache.entries()].sort((a, b) => b[1].t - a[1].t).slice(0, MAX_ENTRIES);
      cache.clear();
      for (const [k, v] of newest) cache.set(k, v);
    }
    localStorage.setItem(LS_KEY, JSON.stringify(Object.fromEntries(cache)));
  } catch { /* quota/serialize — the in-memory cache still works this session */ }
}

export interface EnrichSeed {
  title: string;
  tmdbId?: number | null;
  kind: 'movie' | 'tv';
  year?: string | null;
  /** O item no provedor: vale quando o TMDB não tem o título, ou não há chave. */
  playId?: string | null;
  poster?: string | null;
}

// Locale-scoped so switching language re-fetches localized metadata instead of
// returning the stale (English) entry cached under the same title.
const keyOf = (s: EnrichSeed) => `${getLocale()}:${lerChave() ? 't' : 'p'}:${s.kind}:${s.tmdbId || s.playId || s.title}`;

/**
 * @param seed   the title to enrich, or null to clear (e.g. a non-title hero).
 * @param debounceMs  settle time before fetching — 0 for a single hero, ~300 for
 *                    a spotlight that follows focus across a rail.
 * @returns `{ enr, loading }` — `loading` is true only while a fetch for the
 *   CURRENT seed is actually in flight (not on a cache hit, not once it lands
 *   as a confirmed no-match). Callers use it to show a "still fetching details"
 *   affordance instead of just rendering nothing until `enr` shows up — the
 *   same "async result with no processing indication" gap as the search screen.
 */
export function useTitleEnrichment(seed: EnrichSeed | null, debounceMs = 0): { enr: TitleEnrichment | null; loading: boolean } {
  const [enr, setEnr] = useState<TitleEnrichment | null>(null);
  const [loading, setLoading] = useState(false);

  const key = seed ? keyOf(seed) : null;
  useEffect(() => {
    if (!seed || !key) { setEnr(null); setLoading(false); return; }
    if (cache.has(key)) { setEnr(cache.get(key)!.e); setLoading(false); return; }
    setEnr(null);
    setLoading(true);
    let alive = true;
    const id = setTimeout(() => {
      void enrichTitle(seed.title, { kind: seed.kind, tmdbId: seed.tmdbId, year: seed.year, capa: seed.poster }).then((e) => (
        e ?? (seed.playId ? fichaPeloProvedor(seed.kind, seed.playId, seed.title, seed.poster ?? null) : null)
      )).then((e) => {
        remember(key, e);
        if (alive) { setEnr(e); setLoading(false); }
      });
    }, debounceMs);
    return () => { alive = false; clearTimeout(id); };
    // key fully captures the seed identity; debounceMs is stable per call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, debounceMs]);

  return { enr, loading };
}
