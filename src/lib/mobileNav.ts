/**
 * The phone/tablet bottom-tab destinations.
 *
 * Extracted from `App.tsx`'s `useMemo` so the platform cap below is a testable
 * fact rather than a comment. It had already been broken once: the list is
 * documented — in its own comment, and in `MobileTabBar`'s — as five
 * destinations, and a sixth (Karaoke) was appended without either comment
 * being updated. `MobileTabBar` renders `items.map` with no `slice()`, so the
 * extra tab simply shipped.
 *
 * MAX_MOBILE_TABS is a platform convention, not a preference: Apple HIG and
 * Material both cap a comfortable bottom nav at 3-5, and a phone is 360-430px
 * wide. `mobileNav.test.ts` asserts it, so the next addition has to make a
 * deliberate choice about what it replaces.
 */
import type { IconName } from '../ui/Icon';
import type { NavRoute } from '../ui/NavRail';

export const MAX_MOBILE_TABS = 5;

export interface MobileNavItem {
  route: NavRoute;
  icon: IconName;
  label: string;
  /** Other routes that should render this tab as active. */
  matches?: NavRoute[];
}

/**
 * Deliberately narrower than the TV `NavRail`'s list:
 *
 *  - Movies + Series collapse into one "Browse" tab. No major streaming app
 *    (Netflix / Disney+ / Max) gives them sibling tabs — they are filters
 *    within one catalog, and `VodScreen` already renders a Movies/Séries
 *    toggle when fluid, so switching stays one tap away.
 *  - Settings lives inside "You" as a row, where Netflix/Disney+/Max also put
 *    Account, instead of spending a tab on it.
 *
 * The TV rail is unaffected: it has vertical room to spare and keeps every
 * destination.
 */
export function buildMobileNavItems(opts: {
  hasVod: boolean;
  hasSeries: boolean;
  /** Whichever of movies/series the user looked at last. */
  lastVodRoute: NavRoute;
  label: (route: NavRoute) => string;
  browseLabel: string;
  icon: (route: NavRoute) => IconName;
}): MobileNavItem[] {
  const { hasVod, hasSeries, lastVodRoute, label, browseLabel, icon } = opts;
  const out: MobileNavItem[] = [
    { route: 'discover', icon: icon('discover'), label: label('discover') },
    { route: 'tv', icon: icon('tv'), label: label('tv') },
  ];
  // Only when the active IPTV source can actually serve a catalog — the gate
  // every destination should have (and the one Karaoke never had, which is
  // why it showed on a live-TV-only source that could serve nothing).
  if (hasVod || hasSeries) {
    out.push({ route: lastVodRoute, icon: 'film', label: browseLabel, matches: ['movies', 'series'] });
  }
  out.push({ route: 'search', icon: icon('search'), label: label('search') });
  out.push({ route: 'mylist', icon: icon('mylist'), label: label('mylist'), matches: ['mylist', 'settings'] });
  return out;
}
