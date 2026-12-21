/**
 * The bottom tab bar has a documented maximum, and it was exceeded.
 *
 * `MobileTabBar` renders `items.map` with no `slice()`, and both it and the
 * builder describe the list as five destinations — "Início · TV ·
 * Filmes&Séries · Buscar · Você". A sixth (Karaoke) was appended without
 * either comment changing, so a 360px phone rendered six tabs against a
 * convention Apple HIG and Material both put at 3-5.
 *
 * Nothing failed. There is no type that counts array elements, and a cramped
 * tab bar still functions. This is the assertion that makes the cap real.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MAX_MOBILE_TABS, buildMobileNavItems } from './mobileNav';
import type { NavRoute } from '../ui/NavRail';

const base = {
  lastVodRoute: 'movies' as NavRoute,
  label: (r: NavRoute) => r,
  browseLabel: 'Browse',
  icon: () => 'home' as const,
};

describe('mobile nav items', () => {
  it('never exceeds the platform tab cap, even with everything enabled', () => {
    const items = buildMobileNavItems({ ...base, hasVod: true, hasSeries: true });
    assert.ok(
      items.length <= MAX_MOBILE_TABS,
      `${items.length} tabs exceeds the ${MAX_MOBILE_TABS} the bar is designed for: ` +
        items.map((i) => i.route).join(', '),
    );
  });

  it('collapses Movies and Series into a single Browse tab', () => {
    const items = buildMobileNavItems({ ...base, hasVod: true, hasSeries: true });
    const browse = items.find((i) => i.label === 'Browse');
    assert.ok(browse, 'no Browse tab');
    // Both catalog routes light this tab up — it is one destination, not two.
    assert.deepEqual(browse.matches, ['movies', 'series']);
    assert.equal(items.filter((i) => i.label === 'Browse').length, 1);
  });

  it('drops Browse when the source serves no catalog', () => {
    // The capability gate every destination is supposed to have.
    const items = buildMobileNavItems({ ...base, hasVod: false, hasSeries: false });
    assert.ok(!items.some((i) => i.label === 'Browse'));
    assert.deepEqual(items.map((i) => i.route), ['discover', 'tv', 'search', 'mylist']);
  });

  it('reaches Settings through You rather than spending a tab on it', () => {
    const items = buildMobileNavItems({ ...base, hasVod: true, hasSeries: true });
    assert.ok(!items.some((i) => i.route === 'settings'));
    assert.ok(items.find((i) => i.route === 'mylist')?.matches?.includes('settings'));
  });
});
