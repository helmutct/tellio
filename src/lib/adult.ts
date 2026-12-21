/**
 * Adult-content detection — deliberately regex-LIGHT and Unicode-aware.
 *
 * Why not a clever regex: an ASCII `[a-z]` class silently drops non-Latin source
 * text, and a substring match mis-flags innocent names (the "Scunthorpe problem":
 * `sex` inside `Sussex`/`Essex`, `18` inside a year). So instead we:
 *   1. fold the text (NFKD + strip combining marks + lowercase) — Unicode-safe,
 *      never ASCII-destroying;
 *   2. match a small list of SPECIFIC phrases by substring (safe because they're
 *      unambiguous: `+18`, `18+`, `adults only`, …);
 *   3. split into WHOLE tokens (Unicode-aware) and match each against a
 *      CONSERVATIVE set of unambiguous terms only.
 *
 * Detection is on the provider's category/group NAME (e.g. "XXX", "Adultos",
 * "+18 | For Adults") — the universal signal across M3U `group-title` and Xtream
 * `category_name`. It gates DISCOVERY (SafeSearch), never playback.
 */

/** Specific multi-/special-char markers — safe to match as substrings. */
const ADULT_PHRASES = [
  '+18', '18+', '21+', '+21', 'xxx',
  'adults only', 'adult only', 'for adults', 'only adults',
  'adultos', 'adulto', 'pour adultes', 'para adultos', 'solo adultos',
  'nur fur erwachsene', 'fur erwachsene', 'per adulti',
];

/** Unambiguous whole-word terms. Deliberately EXCLUDES ambiguous bare tokens
 *  (`sex`, `sexy`, `18`, `21`) — those only count inside ADULT_PHRASES — so
 *  "Sex and the City", "Sussex", and the year 2018 are never mis-flagged. */
const ADULT_TOKENS = new Set([
  'adult', 'adults', 'adulto', 'adultos',
  'porn', 'porno', 'porns', 'pornos',
  'erotic', 'erotica', 'erotico', 'erotik', 'erotique', 'erotismo',
  'hardcore', 'hentai', 'milf', 'fetish', 'brazzers', 'playboy',
  'nsfw', 'xxx',
]);

/** Fold to a Unicode-safe comparison form: NFKD, drop combining marks (\p{M}),
 *  lowercase. Unicode-aware — never ASCII-destroying. */
function fold(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * True when a category/group name denotes adult content. Pass a channel's
 * `group` or a VOD category name. Empty/undefined → false.
 */
/** Cache por string de entrada.
 *
 * ⚠️ ESTA FUNÇÃO RODA POR CARD, POR TECLA. Cada fileira a chama para todos os
 * cards visíveis a cada movimento de foco (`Rail.tsx`, prop `adult`), e o
 * trabalho não é trivial: `fold()` + varredura de todas as frases + um split
 * Unicode do texto inteiro. Numa TV FHD de entrada isso soma.
 *
 * O cache é eficaz porque o argumento é o GRUPO/CATEGORIA — uma string repetida
 * entre centenas de canais ("DESENHOS 24H" cobre 218 deles), então a taxa de
 * acerto é altíssima e o mapa fica do tamanho do número de grupos (dezenas),
 * não de canais. As categorias são estáveis dentro de uma sessão. */
const adultCache = new Map<string, boolean>();

export function isAdult(categoryOrGroup?: string | null): boolean {
  if (!categoryOrGroup) return false;
  const cached = adultCache.get(categoryOrGroup);
  if (cached !== undefined) return cached;
  const out = computeIsAdult(categoryOrGroup);
  adultCache.set(categoryOrGroup, out);
  return out;
}

function computeIsAdult(categoryOrGroup: string): boolean {
  const f = fold(categoryOrGroup);
  for (const p of ADULT_PHRASES) if (f.includes(p)) return true;
  // Whole-token match (Unicode-aware split; \p{L}\p{N} keeps non-Latin letters).
  for (const tok of f.split(/[^\p{L}\p{N}]+/u)) {
    if (tok && ADULT_TOKENS.has(tok)) return true;
  }
  return false;
}

/**
 * True when a SEARCH QUERY is explicitly asking for adult content — the only
 * case where SafeSearch lets adult results through. Same rule as isAdult (the
 * user typed e.g. "xxx", "porn", "+18").
 */
export function isAdultQuery(query?: string | null): boolean {
  return isAdult(query);
}
