/**
 * The focus-key contract.
 *
 * These read like tautologies — `vodItem(0, 0) === 'gc-0-0'` — and that is the
 * point. Before `focusKeys.ts` existed, the producer and the consumer spelled
 * these strings independently and had drifted:
 *
 *   App.tsx  ->  'vod0-0'      VodScreen  ->  `gc-${row}-${col}`
 *   App.tsx  ->  'tv-grp-0'    Tv.tsx     ->  `tv-grp-${group.key}`
 *
 * Neither is a type error. Neither throws. Focus just fails to move, which a
 * user reads as an unresponsive remote — so nothing surfaced it for as long as
 * it existed.
 *
 * Pinning the FORMAT here means a rename has to come through this file, where
 * both ends import it and a mismatch becomes a compile error rather than a
 * silent dead key.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { langTile, naPrimeiraFileira, navItem, searchKey, tvGroup, vodItem } from './focusKeys';

describe('focus keys', () => {
  it('builds VOD grid keys as gc-{row}-{col}', () => {
    // Was `vod0-0` in App.tsx — a key no screen has ever rendered.
    assert.equal(vodItem(0, 0), 'gc-0-0');
    assert.equal(vodItem(3, 7), 'gc-3-7');
  });

  it('keys Live TV chips by GROUP KEY, never by index', () => {
    // The subtle one. Groups are 'fav' / 'rec' / 'all' / a genre — never a
    // position — so `tv-grp-0` could only ever match a group named "0".
    assert.equal(tvGroup('all'), 'tv-grp-all');
    assert.equal(tvGroup('fav'), 'tv-grp-fav');
    assert.notEqual(tvGroup('all'), 'tv-grp-0');
  });

  it('builds the remaining vocabularies', () => {
    assert.equal(searchKey(0), 'key-0');
    assert.equal(langTile('pt'), 'lang-pt');
    assert.equal(navItem('discover'), 'nav-discover');
  });

  it('never produces a key containing "undefined"', () => {
    // A builder fed a missing value yields e.g. `tv-grp-undefined`, which is a
    // perfectly valid string, matches nothing, and fails exactly as silently
    // as the bugs above.
    const built = [
      vodItem(0, 0),
      tvGroup('all'),
      searchKey(0),
      langTile('en'),
      navItem('discover'),
    ];
    for (const k of built) assert.doesNotMatch(k, /undefined|NaN/, k);
  });
});

describe('naPrimeiraFileira', () => {
  it('só a fileira 0 do grid', () => {
    assert.equal(naPrimeiraFileira(vodItem(0, 0)), true);
    assert.equal(naPrimeiraFileira(vodItem(0, 11)), true);
    assert.equal(naPrimeiraFileira(vodItem(1, 0)), false);
    assert.equal(naPrimeiraFileira(vodItem(10, 3)), false);
    assert.equal(naPrimeiraFileira('cat-0'), false);
  });
});
