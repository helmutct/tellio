import { t } from './i18n';

/**
 * Netflix/Apple/Prime-style "size" label for a series: show the SEASON count
 * ("3 Seasons"), falling back to the EPISODE count ("8 Episodes") for a show with
 * no real season structure. Singular forms ("1 Season") are separate keys so the
 * grammar is right in every locale. Returns null when we know neither count — the
 * caller then renders nothing (never a bare "0" or "undefined seasons").
 */
export function seriesSizeLabel(
  seasons?: number | null,
  episodes?: number | null,
): string | null {
  if (seasons && seasons > 0) {
    return seasons === 1 ? t('title.seasonsOne') : t('title.seasons', { n: String(seasons) });
  }
  if (episodes && episodes > 0) {
    return episodes === 1 ? t('title.episodesOne') : t('title.episodes', { n: String(episodes) });
  }
  return null;
}
