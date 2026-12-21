/**
 * Canonical genres — the navigation vocabulary provider groups are
 * classified into, on the device. The TV groups/browses by THESE, not
 * the raw provider group strings, so a 58-group source collapses to ~a dozen
 * clean, consistent, multilingual categories — and two sources in two languages
 * share the same shelves.
 *
 * Labels live here (one file, per-locale) rather than the big i18n bundle — genre
 * vocab is self-contained and easier to maintain together.
 */
import { getLocale, type Locale } from './i18n';
import { foldText } from './text';
import { isAdult } from './adult';
import type { Channel } from './types';
import type { IconName } from '../ui/Icon';

export type Genre =
  | 'sports' | 'movies' | 'series' | 'kids' | 'news' | 'documentary'
  | 'entertainment' | 'music' | 'religious' | 'local' | 'international'
  | 'adult' | 'ppv_events' | 'radio' | 'other';

/** Display order in the Browse grid (most-wanted first; adult/other last). */
export const GENRE_ORDER: Genre[] = [
  'sports', 'movies', 'series', 'news', 'kids', 'entertainment', 'documentary',
  'music', 'local', 'international', 'religious', 'ppv_events', 'radio', 'adult', 'other',
];

/** A representative icon per genre (from the existing Icon set; falls back to tv). */
export const GENRE_ICON: Record<Genre, IconName> = {
  sports: 'tv', movies: 'film', series: 'series', kids: 'tv', news: 'tv',
  documentary: 'film', entertainment: 'tv', music: 'tv', religious: 'tv',
  local: 'home', international: 'globe', adult: 'tv', ppv_events: 'star',
  radio: 'phone', other: 'tv',
};

const LABELS: Record<Genre, Partial<Record<Locale, string>> & { en: string }> = {
  sports:        { en: 'Sports', pt: 'Esportes', es: 'Deportes', fr: 'Sports', de: 'Sport', hi: 'खेल', ja: 'スポーツ', ko: '스포츠' },
  movies:        { en: 'Movies', pt: 'Filmes', es: 'Películas', fr: 'Films', de: 'Filme', hi: 'फ़िल्में', ja: '映画', ko: '영화' },
  series:        { en: 'Series', pt: 'Séries', es: 'Series', fr: 'Séries', de: 'Serien', hi: 'सीरीज़', ja: 'シリーズ', ko: '시리즈' },
  kids:          { en: 'Kids', pt: 'Infantil', es: 'Infantil', fr: 'Enfants', de: 'Kinder', hi: 'बच्चे', ja: 'キッズ', ko: '키즈' },
  news:          { en: 'News', pt: 'Notícias', es: 'Noticias', fr: 'Actualités', de: 'Nachrichten', hi: 'समाचार', ja: 'ニュース', ko: '뉴스' },
  documentary:   { en: 'Documentary', pt: 'Documentários', es: 'Documentales', fr: 'Documentaires', de: 'Doku', hi: 'वृत्तचित्र', ja: 'ドキュメンタリー', ko: '다큐멘터리' },
  entertainment: { en: 'Entertainment', pt: 'Variedades', es: 'Entretenimiento', fr: 'Divertissement', de: 'Unterhaltung', hi: 'मनोरंजन', ja: 'エンタメ', ko: '엔터테인먼트' },
  music:         { en: 'Music', pt: 'Música', es: 'Música', fr: 'Musique', de: 'Musik', hi: 'संगीत', ja: '音楽', ko: '음악' },
  religious:     { en: 'Religious', pt: 'Religiosos', es: 'Religiosos', fr: 'Religieux', de: 'Religiös', hi: 'धार्मिक', ja: '宗教', ko: '종교' },
  local:         { en: 'Local', pt: 'Locais', es: 'Locales', fr: 'Locales', de: 'Lokal', hi: 'स्थानीय', ja: 'ローカル', ko: '지역' },
  international:  { en: 'International', pt: 'Internacionais', es: 'Internacional', fr: 'International', de: 'International', hi: 'अंतरराष्ट्रीय', ja: '海外', ko: '해외' },
  adult:         { en: 'Adult', pt: 'Adulto', es: 'Adulto', fr: 'Adulte', de: 'Erwachsene', hi: 'वयस्क', ja: 'アダルト', ko: '성인' },
  ppv_events:    { en: 'Events', pt: 'Eventos', es: 'Eventos', fr: 'Événements', de: 'Events', hi: 'इवेंट', ja: 'イベント', ko: '이벤트' },
  radio:         { en: 'Radio', pt: 'Rádio', es: 'Radio', fr: 'Radio', de: 'Radio', hi: 'रेडियो', ja: 'ラジオ', ko: '라디오' },
  other:         { en: 'Other', pt: 'Outros', es: 'Otros', fr: 'Autres', de: 'Andere', hi: 'अन्य', ja: 'その他', ko: '기타' },
};

const _VALID = new Set<string>(GENRE_ORDER);

/** Normalize a backend genre string to a known Genre ("other" if unknown/absent). */
export function asGenre(g?: string | null): Genre {
  return g && _VALID.has(g) ? (g as Genre) : 'other';
}

/** Localized label for a genre. */
export function genreLabel(g: Genre): string {
  const loc = getLocale();
  const row = LABELS[g];
  return row[loc] ?? row.en;
}

/**
 * Every word that should find a genre, folded, across EVERY locale.
 *
 * WHY ALL LOCALES AND NOT JUST THE ACTIVE ONE. This vocabulary is the whole
 * point of the genre layer — a Brazilian with a Portuguese-language IPTV panel
 * routinely types "sports" because that is what the provider called the group,
 * and someone browsing in English types "futebol" because that is the word they
 * think in. Restricting the match to `getLocale()` would fail exactly the
 * mixed-language users this product exists for. There are 15 genres and 8
 * locales, so the whole set is ~120 short strings — cheap to build once.
 *
 * The canonical key is included too ("sports", "ppv_events"), because backend
 * data and provider groups both use it.
 */
const GENRE_TERMS: Array<{ genre: Genre; terms: string[] }> = GENRE_ORDER.map((g) => {
  const row = LABELS[g];
  const words = new Set<string>([g, g.replace(/_/g, ' ')]);
  for (const label of Object.values(row)) if (label) words.add(label);
  return { genre: g, terms: [...words].map(foldText) };
});


/**
 * Which genres a search query names, if any.
 *
 * THE GAP THIS CLOSES. Search filtered on `name + raw provider group` only, so
 * "esporte" found nothing while the backend already knew SporTV and ESPN are
 * `sports` — the classification was computed, cached, used for browse shelves,
 * and then ignored by the one surface where someone types a genre word.
 * Measured against a real channel list: "esporte", "news" and "kids" all
 * returned nothing before this.
 *
 * PREFIX, NOT SUBSTRING, and this matters: a substring test makes the
 * single letter "s" match "sports", so every early keystroke of any query
 * would dump the entire sports catalogue on screen. Requiring the query to be
 * a prefix of the term (from 3 characters) keeps "spo" working and "s" quiet.
 */
export const GENRE_QUERY_MIN = 3;

export function genresMatchingQuery(folded: string): Set<Genre> {
  const out = new Set<Genre>();
  if (folded.length < GENRE_QUERY_MIN) return out;
  for (const { genre, terms } of GENRE_TERMS) {
    if (terms.some((t) => t.startsWith(folded) || folded.startsWith(t))) out.add(genre);
  }
  return out;
}

/** Bucket channels by canonical genre, in GENRE_ORDER, skipping empty genres.
 *  Returns [{ genre, label, channels }]. */
export function channelsByGenre(channels: Channel[]): Array<{ genre: Genre; label: string; channels: Channel[] }> {
  const map = new Map<Genre, Channel[]>();
  for (const c of channels) {
    const g = asGenre(c.genre);
    const arr = map.get(g);
    if (arr) arr.push(c); else map.set(g, [c]);
  }
  return GENRE_ORDER
    .filter((g) => map.has(g))
    .map((g) => ({ genre: g, label: genreLabel(g), channels: map.get(g)! }));
}

/** SafeSearch: a channel is adult when the backend flag OR (fallback) absent. The
 *  backend `is_adult` is authoritative once classified; callers may still OR in
 *  the client keyword guess for un-refreshed sources. */
export function channelIsAdult(c: Channel): boolean {
  return c.is_adult === true || asGenre(c.genre) === 'adult' || isAdult(c.group);
}

/**
 * O gênero de um canal pelo nome do grupo do provedor. A ordem é a regra: o
 * mais específico primeiro ("DESENHOS 24H" é infantil antes de ser qualquer
 * outra coisa; "SERIES | ADULTOS" é adulto antes de ser série).
 */
const POR_GRUPO: Array<[Genre, RegExp]> = [
  ['radio', /\b(radio|radios)\b/],
  ['kids', /\b(infantil|infantis|kids?|desenhos?|cartoons?|animes?|criancas?|children|enfants|kinder)\b/],
  ['sports', /\b(esportes?|sports?|deportes?|futebol|football|futbol|soccer|premiere|combate|fight|ufc|espn|nba|nfl|nhl|mlb|mls|f1|dazn|sportv|bein|eurosport|golf|tennis|tenis)\b/],
  ['news', /\b(noticias?|news|jornalismo|nachrichten|actualites|informacion)\b/],
  ['religious', /\b(religios[oa]s?|religious|gospel|catolic[oa]s?|evangelic[oa]s?|faith|church)\b/],
  ['documentary', /\b(documentarios?|documentales?|documentary|documentaries|docs?|discovery|natgeo|history)\b/],
  ['music', /\b(musica|musicas|musicais|music|musique|musik|mtv|shows?|karaoke)\b/],
  ['ppv_events', /\b(ppv|eventos?|events?)\b/],
  ['movies', /\b(filmes?|movies?|cine|cinema|peliculas?|films?|telecine|hbo|megapix)\b/],
  ['series', /\b(series?|novelas?|sitcom|doramas?|sony|warner|universal|axn|fox|space|tnt|streaming|paramount|prime|netflix|disney|star)\b/],
  ['entertainment', /\b(variedades|entretenimento|entertainment|entretenimiento|reality|fazenda|bbb|culinaria|food|lifestyle|fast|24h|legendados)\b/],
  ['international', /\b(internacional|internacionais|international|portugal|estados unidos|usa|eua|uk|espanha|spain|espana|canada|franca|france|italia|italy|alemanha|germany|argentina|mexico|japao|japan|latino|arabic?)\b/],
  ['local', /\b(abertos?|regionais|regional|capitais|local|locais|globo|record|sbt|band|redetv|cultura)\b/],
];
const porGrupo = new Map<string, Genre>();
export function genreFromGroup(grupo: string): Genre {
  const pronto = porGrupo.get(grupo);
  if (pronto) return pronto;
  const g = foldText(grupo).replace(/[^\p{L}\p{N}]+/gu, ' ');
  // País antes do tema: "PORTUGAL - ESPORTES" ainda é esporte, mas "ESTADOS UNIDOS - LOCAL" não é local daqui.
  const achado = isAdult(grupo) ? 'adult'
    : /\b(estados unidos|portugal|espanha|canada)\b/.test(g) && /\blocal\b/.test(g) ? 'international'
      : POR_GRUPO.find(([, r]) => r.test(g))?.[0] ?? 'other';
  porGrupo.set(grupo, achado);
  return achado;
}
