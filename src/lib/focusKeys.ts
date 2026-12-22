/**
 * The focus-key vocabulary — one place that knows how every focusable is named.
 *
 * WHY THIS EXISTS
 * ===============
 * Norigin addresses focusables by STRING key. A screen writes
 * `` focusKey={`gc-${row}-${col}`} `` and something far away calls
 * `setFocus('gc-0-0')`, and nothing in the type system relates the two. A typo
 * or a drifted convention is not a compile error and not a crash — focus
 * simply does not move, which reads as "the remote is laggy".
 *
 * Two of these were live when this module was written, both in `App.tsx`'s
 * `firstFocusKey`:
 *
 *   movies/series -> 'vod0-0'    but VodScreen emits `gc-${row}-${col}`
 *   tv            -> 'tv-grp-0'  but Tv emits `tv-grp-${group.key}` — keyed by
 *                                GROUP KEY ('all', 'fav'), not by index, so
 *                                'tv-grp-0' resolves only if a group is
 *                                literally named "0"
 *
 * Both sat behind `doesFocusableExist(...) ?? <the same dead key>`, so the
 * fallback was guaranteed dead: the guard had already returned false for it and
 * it was handed to `setFocus` anyway. Entering Movies, Series or Live TV from
 * the nav rail simply never landed focus on content.
 *
 * HOW TO USE IT
 * =============
 * Import the builder at BOTH ends — the screen that renders the focusable and
 * anything that focuses it. Then a rename is a compile error instead of a
 * silent no-op, and the naming scheme is discoverable rather than folklore.
 *
 *     // producer, VodScreen.tsx
 *     <PosterCard focusKey={vodItem(rowIndex, colIndex)} … />
 *     // consumer, App.tsx
 *     setFocus(vodItem(0, 0));
 *
 * Keys still absent from here are the ones with a single hardcoded call site
 * on each end; add them when they grow a second consumer, not before.
 */

/** A poster in the Movies/Series grid. `VodScreen` renders these. */
export function vodItem(row: number, col: number): string {
  return `gc-${row}-${col}`;
}

/** Um pôster da PRIMEIRA fileira do grid: o ▲ dele volta à categoria escolhida. */
export function naPrimeiraFileira(chave: string): boolean {
  return /^gc-0-\d+$/.test(chave);
}

/**
 * A category chip on the Live TV page. Keyed by the group's own key ('all',
 * 'fav', a provider category id) — NOT by its position, which is why
 * `tv-grp-0` never matched anything.
 */
export function tvGroup(groupKey: string): string {
  return `tv-grp-${groupKey}`;
}

/** A letter/digit on the on-screen keyboard (Tizen only). */
export function searchKey(index: number): string {
  return `key-${index}`;
}

/** A language tile in Settings. */
export function langTile(locale: string): string {
  return `lang-${locale}`;
}

/** A nav-rail / tab-bar destination. */
export function navItem(route: string): string {
  return `nav-${route}`;
}
