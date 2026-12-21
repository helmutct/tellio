/** Só caracteres ASCII (inclui a string vazia). */
// eslint-disable-next-line no-control-regex -- o intervalo ASCII inteiro, de propósito
export const SO_ASCII = /^[\x00-\x7f]*$/;

/**
 * Text folding for accent-insensitive search/match. The on-screen keyboard has no
 * accented keys, so a user types "caze" expecting to find "Cazé TV"; a plain
 * substring match fails on the é. Fold both sides (NFKD + drop combining marks +
 * lowercase, Unicode-safe) so "caze" matches "Cazé", "sao" matches "São", etc.
 */
export function foldText(s: string): string {
  const t = s || '';
  // Atalho: em ASCII puro o NFKD não muda nada e não há marca a tirar, então
  // basta a caixa. Mesmo resultado, e é o caso de ~95% dos nomes de uma lista
  // IPTV: na abertura do catálogo (22 mil títulos, TV Xiaomi) isto pesava.
  if (SO_ASCII.test(t)) return t.toLowerCase();
  return t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}


/**
 * Strip the marks people use as apostrophes, so "soprano's" is ONE word.
 *
 * FIVE CODEPOINTS, and the list is not arbitrary — each was found by testing,
 * not guessed. `'` (U+0027) is what a keyboard emits; `’` (U+2019) is what iOS,
 * Word and most CMSs silently substitute; `ʼ` (U+02BC) is a MODIFIER LETTER, so
 * `\p{L}` treats it as part of the word and the splitter leaves it embedded;
 * `´` (U+00B4) and `` ` `` (U+0060) are accent keys people reach for when the
 * real apostrophe is awkward. Before this, "sopranoʼs" matched nothing and
 * "soprano´s" split into ["soprano","s"] — a stray "s" that matches most rows.
 *
 * Removed rather than split, deliberately: splitting leaves that stray "s".
 *
 * STRIPPED BEFORE FOLDING, and this is not cosmetic ordering — NFKD decomposes
 * `´` (U+00B4) into SPACE + COMBINING ACUTE, and `foldText` then drops the mark
 * and leaves the SPACE behind. Fold first and "soprano´s" has already become
 * "soprano s" by the time this class is applied, so it splits into two tokens
 * and the stray "s" is back. Not visible by reading; found by printing
 * codepoints.
 */
const APOSTROPHES = /['’ʼ´`]/g;

/** Fold for matching: apostrophes out FIRST (see above), then accents. */
function normalizeForSearch(s: string): string {
  return foldText(s.replace(APOSTROPHES, ''));
}

/**
 * Words of a query, folded and punctuation-free.
 *
 * `\p{L}\p{N}` keeps every script — Cyrillic (НТВ), Japanese (日テレ), Arabic
 * (قناة) all survive as single tokens, verified. Everything else separates, so
 * "Sky Sports F1" and "A&E" both split the way a reader would.
 */
export function searchTokens(query: string): string[] {
  return normalizeForSearch(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/**
 * Does one query word appear in `haystack`?
 *
 * SHORT TOKENS MUST BE WHOLE WORDS. A one- or two-letter token as a substring
 * matches almost every row: searching "A&E" (tokens "a","e") returned the
 * ENTIRE channel list. Three characters is where a token stops being noise —
 * measured, not chosen: at that length real channel names ("BBC", "HBO", "F1",
 * "4K", "M6") are still findable, while bare letters stop matching everything.
 */
function tokenHits(haystackTokens: string[], haystack: string, token: string): boolean {
  return token.length >= 3 ? haystack.includes(token) : haystackTokens.includes(token);
}

/**
 * Rows matching `query`, best first — everything tied for the best score.
 *
 * WHY THERE IS NO STOPWORD LIST, which is the whole design and was the second
 * thing I got wrong here. The first version required EVERY query word to match,
 * which failed "jogo do flamengo" ("jogo" is in no channel name), so I added a
 * hand-written filler list: ~40 articles and prepositions across five
 * languages. That is a hand-tuned vocabulary — it decays, it is wrong for the
 * 9th language, and it silently made "A&E" unsearchable because "a" was in it.
 *
 * Scoring replaces it. A word that matches nothing contributes nothing, so
 * filler excludes itself without being named, in any language.
 *
 * WEIGHTED BY LENGTH, not by count. Measured on "put on the news": counting
 * matches tied The Sopranos (matched "the") with GloboNews (matched "news"), so
 * a stopword was worth as much as the actual subject. Weighting by length lets
 * "news" (4) outrank "the" (3) — the same instinct a stopword list encodes,
 * derived from the words themselves rather than declared per language.
 *
 * DELIBERATELY NOT FUZZY. No edit distance, no phonetics: "flamengu" stays a
 * miss. On a television the user may not be looking at the screen, so playing
 * the wrong thing unprompted is worse than finding nothing — the same reasoning
 * behind the server's abstention.
 */
export function rankTokenMatches<T>(rows: T[], query: string, text: (row: T) => string): T[] {
  // No `if (!tokens.length) return []` shortcut: with zero tokens every row
  // scores 0 and the `score > 0` filter below already returns nothing. A
  // mutation removing that early return could not be detected by any test,
  // which is the definition of a line that is not doing work.
  const tokens = searchTokens(query);
  let best = 0;
  const scored: Array<{ row: T; score: number }> = [];
  for (const row of rows) {
    const hay = normalizeForSearch(text(row));
    const hayTokens = hay.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    let score = 0;
    for (const t of tokens) if (tokenHits(hayTokens, hay, t)) score += t.length;
    if (score > 0) {
      scored.push({ row, score });
      if (score > best) best = score;
    }
  }
  return scored.filter((s) => s.score === best).map((s) => s.row);
}
