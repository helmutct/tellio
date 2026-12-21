import type { SeriesDetail, SeriesEpisode } from './types';
import { getResume, isWatched, progressRatio } from './resume';

/**
 * Series-level roll-up over the per-episode resume/watched store. The store is
 * already keyed per episode (`xvod-series-{sourceId}-{episodeId}` — the backend
 * envelope id); this module reconstructs that key and derives the Netflix-style
 * "what plays when you press Play" + per-episode status from it.
 */

/** The exact resume/watched key the player writes for a series episode — MUST match
 *  the backend envelope id (`router.py`: `xvod-series-{source_id}-{episode_id}`). */
export function episodeKey(sourceId: string, episodeId: string): string {
  return `xvod-series-${sourceId}-${episodeId}`;
}

/** All episodes flattened in broadcast order (season asc, then episode asc), so
 *  "next episode" logic walks the show the way a viewer does. */
export function orderedEpisodes(series: SeriesDetail): SeriesEpisode[] {
  const seasonKeys = Object.keys(series.seasons).sort((a, b) => {
    const na = parseInt(a, 10), nb = parseInt(b, 10);
    return Number.isNaN(na) || Number.isNaN(nb) ? a.localeCompare(b) : na - nb;
  });
  const out: SeriesEpisode[] = [];
  for (const k of seasonKeys) {
    const eps = [...(series.seasons[k] || [])].sort((a, b) => (a.episode || 0) - (b.episode || 0));
    out.push(...eps);
  }
  return out;
}

export type SeriesPlayKind = 'resume' | 'next' | 'start' | 'restart';

export interface SeriesPlayTarget {
  episode: SeriesEpisode;
  pos: number;            // ms to seek to (0 = from the top)
  kind: SeriesPlayKind;   // drives the Play-button label
}

/**
 * Which episode the series "Play" button should launch, and how to label it:
 *  - 'resume'  — an episode is partway through → resume it at its saved position.
 *  - 'next'    — some episodes watched, none in progress → first UNWATCHED after them.
 *  - 'start'   — nothing watched yet → episode 1.
 *  - 'restart' — every episode watched → back to episode 1 ("Watch again").
 * Returns null only for a series with no episodes.
 */
export function seriesPlayTarget(series: SeriesDetail, sourceId: string): SeriesPlayTarget | null {
  const eps = orderedEpisodes(series);
  if (eps.length === 0) return null;

  // 1) In-progress episode wins — resume exactly where you left off.
  for (const ep of eps) {
    const pos = getResume(episodeKey(sourceId, ep.episode_id));
    if (pos != null) return { episode: ep, pos, kind: 'resume' };
  }
  // 2) First unwatched episode → continue the show ('next'), or start it ('start').
  const firstUnwatched = eps.find((ep) => !isWatched(episodeKey(sourceId, ep.episode_id)));
  if (firstUnwatched) {
    const anyWatched = eps.some((ep) => isWatched(episodeKey(sourceId, ep.episode_id)));
    return { episode: firstUnwatched, pos: 0, kind: anyWatched ? 'next' : 'start' };
  }
  // 3) Fully watched → restart from the top.
  return { episode: eps[0], pos: 0, kind: 'restart' };
}

/** The next episode to auto-advance to after `ep` finishes, or null at the finale. */
export function nextEpisode(series: SeriesDetail, ep: SeriesEpisode): SeriesEpisode | null {
  const eps = orderedEpisodes(series);
  const i = eps.findIndex((e) => e.episode_id === ep.episode_id);
  return i >= 0 && i + 1 < eps.length ? eps[i + 1] : null;
}

export interface EpisodeStatus {
  watched: boolean;
  progress: number | null;   // 0..1 for an in-progress episode, else null
}

/** Watched flag + in-progress fraction for one episode row. */
export function episodeStatus(sourceId: string, ep: SeriesEpisode): EpisodeStatus {
  const key = episodeKey(sourceId, ep.episode_id);
  return { watched: isWatched(key), progress: progressRatio(key) };
}
