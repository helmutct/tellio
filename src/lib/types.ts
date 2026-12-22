/**
 * Shared data contracts. Kept minimal: only what the TV consumes.
 */

export type AdapterKind =
  | 'hls' | 'dash' | 'direct' | 'youtube' | 'iptv-channel';

/** The stream container/protocol, used to give AVPlay the right streaming type
 *  (HLS/DASH vs raw MPEG-TS) instead of letting it guess. `unknown` → let AVPlay
 *  auto-detect. */
export type StreamFormat = 'hls' | 'ts' | 'dash' | 'direct' | 'unknown';

export interface MediaEnvelope {
  id: string;
  kind: 'music' | 'movie' | 'tv' | 'live_tv' | 'sports' | 'podcast' | 'audiobook';
  adapter: AdapterKind;
  title: string;
  subtitle?: string;
  artwork?: string;
  src: string;
  durationSeconds: number | null;
  isLive: boolean;
  provider?: { id: string; label: string; logo?: string; origin?: 'user' | 'platform' };
  proxiedUrl?: string | null;
  /** Server-provided format hint when known; clients still re-sniff the URL. */
  streamFormat?: StreamFormat;
  headers?: Record<string, string>;
  /** Fallback stream URLs (same channel, other qualities/servers, AND the same
   *  logical channel carried by OTHER sources) — the player fails over to these
   *  when the primary feed dies. Already playable/proxied. */
  altUrls?: string[];
  /** The source this media belongs to — lets the player ask App to refresh JUST
   *  this source (fresh rotated URLs) before giving up on a "couldn't reach" feed. */
  sourceId?: string;
}

/** One of the user's account-synced IPTV sources. */
export interface UserSource {
  source_id: string;
  label: string;
  kind?: string; // "m3u" | "xtream"
  m3u_url: string | null;
  xmltv_url: string | null;
  added_at: number | null;
  channel_count: number | null;
  last_refresh_at: number | null;
  /** Content version of the channel list (server META bodyHash). Changes only when
   *  the channels actually change → the client caches channels under it and skips
   *  re-downloading when it matches. Falls back to last_refresh_at when absent. */
  body_hash?: string | null;
  epg_match_rate: number | null;
  /** "server" plays anywhere; "client" must be fetched by THIS device (home IP);
   *  "error" unreachable. Drives whether the TV fetches + ingests the catalog. */
  access?: 'server' | 'client' | 'error' | null;
  /** Provider's concurrent-stream cap (Xtream). When low (1-2) the player can
   *  explain a connection failure as "you may be streaming on another device". */
  max_connections?: number | null;
  /** Granular import phase (connecting|loading|matching|ready|error) — the
   *  registration UI's live progress; the TV only reads sources, so informational. */
  import_phase?: string | null;
  /** Content capabilities — does this provider carry Movies / Series? Drives the
   *  capability-aware nav. null = unknown (M3U, or not yet probed). */
  has_vod?: boolean | null;
  has_series?: boolean | null;
}

// --- VOD (Movies / Series) ---------------------------------------------------

export type VodContent = 'movie' | 'series';

export interface VodCategory { category_id: string; name: string }

/** One playable version of a deduped movie (Subtitled / Dubbed / 4K …). */
export interface VodVersion {
  play_id: string;
  ext: string | null;
  label: string; // "" when indistinguishable (a plain fallback copy)
}

export interface VodItem {
  id: string;
  name: string;
  icon: string | null;
  category_id: string | null;
  ext: string | null;
  kind: VodContent;
  tmdb_id?: number | null;
  /** SafeSearch: the item's category is adult — blur the poster until focused. */
  is_adult?: boolean;
  /** Provider "added" epoch → the grid browse's "Recently added" sort. */
  added?: number | null;
  year?: string | null;
  /** Nota do provedor, 0 a 10. */
  rating?: number | null;
  /** Set when this item came from an OWNED-graph rail (related/similar/catalog) —
   *  it must play against ITS OWN source, not the currently-browsed one. */
  source_id?: string | null;
  /** Duplicate provider copies of the same movie, collapsed into this card —
   *  a version chooser when ≥2 distinct labels, + playback fallbacks. */
  versions?: VodVersion[];
}

export interface SeriesEpisode {
  episode_id: string;
  title: string;
  season: number;
  episode: number;
  ext: string | null;
}

/** TMDB per-episode metadata (the rich layer merged onto a provider episode). */
export interface EpisodeMeta {
  episode_number: number;
  name: string;
  overview: string;
  still: string | null;
  air_date: string | null;
  runtime: number | null;
  vote_average: number | null;
}

export interface SeriesDetail {
  series_id: string;
  name: string;
  plot: string | null;
  cover: string | null;
  tmdb_id: number | null;
  seasons: Record<string, SeriesEpisode[]>;
  genre?: string | null;
  year?: string | null;
  rating?: string | null;
  backdrop?: string | null;
  director?: string | null;
  cast?: string | null;
}

/** Provider-supplied movie metadata (Xtream get_vod_info). Chiefly an exact
 *  tmdb_id seed; the rest is a graceful fallback when TMDB can't be matched. */
export interface VodInfo {
  tmdb_id: number | null;
  /** Provider's own title + container extension — the backend already returns
   *  these (see VodInfoResponse), needed to rehydrate a playable VodItem stub
   *  from just a source_id + stream_id (deep links / share links / refresh). */
  name?: string | null;
  ext?: string | null;
  trailer?: string | null;
  plot?: string | null;
  cast?: string | null;       // comma-separated names (no photos/ids)
  director?: string | null;
  genre?: string | null;      // comma-separated
  year?: string | null;
  rating?: string | null;     // string from the panel
  backdrop?: string | null;
  icon?: string | null;
  runtime?: number | null;    // minutes
}

// --- Enrichment (TMDB metadata + owned relation graph) -----------------------

export interface CastMember {
  person_id: number;
  name: string;
  character: string | null;
  profile: string | null;
}

export interface TitleEnrichment {
  tmdb_id: number;
  media_type: string;
  title: string;
  /** TMDB original title/name — shown on the detail page when it differs from the
   *  localized title (e.g. an Italian original under a PT title). */
  original_title?: string | null;
  year?: string | null;
  overview?: string | null;
  /** Marketing hook line ("Why so serious?") — the cinematic sub-title in the hero. */
  tagline?: string | null;
  rating?: number | null;
  /** TMDB vote count — shown beside ★ so the rating's weight is legible. */
  vote_count?: number | null;
  age_rating?: string | null;
  /** O país da classificação: o do app, ou "US" quando ele não tem (ver tmdb.ts). */
  age_rating_country?: string | null;
  /** Os descritores do TMDB para essa classificação ("Violence"), em inglês. */
  age_rating_descriptors?: string[];
  genres: string[];
  /** TMDB keyword tags — rendered as small chips ("what it's about"). */
  keywords?: string[];
  runtime?: number | null;
  poster?: string | null;
  backdrop?: string | null;
  imdb_id?: string | null;
  trailer?: string | null;
  collection_id?: number | null;
  collection_name?: string | null;
  cast: CastMember[];
  director?: string | null;
  /** Production/origin country names + ISO original language — the "where it's from". */
  countries?: string[];
  /** ISO 3166-1 dos países acima, para mostrar o nome no idioma do app. */
  country_codes?: string[];
  original_language?: string | null;
  /** Quem criou a série (TMDB `created_by`); vazio em filme. */
  creators?: string[];
  /** Series shape (TMDB /tv) — lets the hero/cards show "N seasons" without loading the
   *  per-source SeriesDetail. Null for movies (and for series enriched before this field
   *  existed — the detail page counts from the real owned seasons instead). */
  number_of_seasons?: number | null;
  number_of_episodes?: number | null;
  similar: number[];
}

/** An owned title found via the graph — carries the play handle so a tap plays
 *  the user's own copy. Shared shape for related rails + catalog rails. */
export interface OwnedTitle {
  tmdb_id: number;
  media_type: string;
  title: string;
  year?: string | null;
  poster?: string | null;
  /** TMDB ★ rating (0–10) + age badge — joined onto rail items by the backend so
   *  cards show them without a per-card enrichment call. */
  rating?: number | null;
  age_rating?: string | null;
  character?: string | null;
  kind: VodContent;
  source_id: string;
  play_id: string;
  ext?: string | null;
  versions?: VodVersion[];
}

export interface PersonDetail {
  person_id: number;
  name: string;
  profile: string | null;
  biography?: string | null;
  known_for?: string | null;
}

export interface CatalogRail {
  key: string;
  title: string;
  kind: VodContent;
  items: OwnedTitle[];
}

export interface Channel {
  /** Identidade do canal: o número do stream, único na lista. */
  tvg_id: string;
  /** Código de guia do provedor. Vários canais podem ter o mesmo. */
  epg_id?: string | null;
  name: string;
  logo: string | null;
  group: string;
  country: string | null;
  language: string | null;
  /** Números de stream do mesmo canal em outra codificação, tentados se este falhar. */
  reservas?: string[];
  /** Catch-up / replay (Xtream): past programmes are replayable via timeshift,
   *  and how many days back. stream_id is needed to build the timeshift URL. */
  tv_archive?: boolean;
  tv_archive_days?: number;
  stream_id?: string | null;
  /** Canonical genre (backend-classified, consistent across any source/language).
   *  Drives category-first navigation. "other" until the source is re-classified. */
  genre?: string;
  /** SafeSearch: the channel's group is adult (backend LLM + keyword). Preferred
   *  over the client-side group keyword guess when present. */
  is_adult?: boolean;
  /** Which registered source this channel came from (unified multi-source
   *  library) — tagged on load so playback/EPG use the RIGHT source's creds, and
   *  the UI can show a source badge. Falls back to the active source when absent. */
  source_id?: string;
}

export interface Programme {
  channel_id: string;
  start_epoch: number;
  stop_epoch: number;
  title: string;
  description: string | null;
  category: string | null;
}
