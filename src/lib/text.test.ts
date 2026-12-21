/**
 * Searching with WORDS instead of one contiguous string.
 *
 * THE BUG, and none of it is a speech bug — all three fail with a PERFECT
 * transcript, measured against the shipped `includes()` search:
 *
 *   "globo news"        found nothing   (the space is not in "GloboNews")
 *   "the soprano's"     found nothing   (one apostrophe)
 *   "jogo do flamengo"  found nothing   (spoken filler the title lacks)
 *
 * This came out of asking whether Home voice needed a better recogniser. It did
 * not: the recogniser was fine and the search underneath was too literal.
 *
 * TWO THINGS I GOT WRONG ON THE WAY, both pinned below because both would come
 * back. (1) Requiring every query word failed "jogo do flamengo". (2) The fix I
 * reached for was a hand-written stopword list — ~40 words across five
 * languages, which is a hand-tuned vocabulary that decays, is wrong for the 9th
 * language, and silently made "A&E" unsearchable because "a" was in it.
 * Scoring replaced it: a word that matches nothing contributes nothing.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { foldText, rankTokenMatches, searchTokens } from './text';

const CHANNELS = [
  'Flamengo x Palmeiras', 'The Sopranos', 'GloboNews', 'Globo HD',
  'BBC News', 'Cartoon Network', 'Discovery Channel', 'A&E',
  'ESPN 2', 'Sky Sports F1', 'AXN 4K',
  // Punctuation INSIDE a name. Without these a whitespace-only splitter passes
  // every test — caught by mutation, not by reading.
  'C-SPAN', 'TV5/Monde',
];

const find = (q: string) => rankTokenMatches(CHANNELS, q, (c) => c);

test('THE BUG: "globo news" finds GloboNews', () => {
  // The space is in the query and not in the name, so `includes` failed.
  assert.deepEqual(find('globo news'), ['GloboNews']);
});

test('THE BUG: an apostrophe no longer loses the result', () => {
  assert.deepEqual(find("the soprano's"), ['The Sopranos']);
});

test('THE BUG: a spoken sentence finds the title inside it', () => {
  // "jogo" appears in no channel name. Requiring every word failed exactly the
  // phrasing people speak.
  assert.deepEqual(find('jogo do flamengo'), ['Flamengo x Palmeiras']);
});

test('EVERY apostrophe people actually type is handled', () => {
  // Each of these was found by TESTING, not guessed. U+02BC is a MODIFIER
  // LETTER, so \p{L} keeps it inside the word and the splitter leaves it
  // embedded — "sopranoʼs" matched nothing. U+00B4 split into ["soprano","s"],
  // and that stray "s" matched almost every row.
  for (const variant of ["soprano's", 'soprano’s', 'sopranoʼs', 'soprano´s', 'soprano`s']) {
    assert.deepEqual(find(variant), ['The Sopranos'], `${variant} must find the show`);
    assert.deepEqual(searchTokens(variant), ['sopranos'], `${variant} must be ONE token`);
  }
});

test('A SHORT TOKEN MUST BE A WHOLE WORD — "A&E" is not every channel', () => {
  // Tokens "a" and "e" as substrings matched the ENTIRE list. This is what the
  // stopword list was accidentally hiding: "a" was filler, so nobody noticed
  // that single letters match everything.
  assert.deepEqual(find('A&E'), ['A&E']);
  assert.deepEqual(find('a e'), ['A&E']);
});

test('short REAL names stay findable — the boundary is not a stopword rule', () => {
  // The 3-char floor was measured against real channel names, not chosen.
  assert.deepEqual(find('F1'), ['Sky Sports F1']);
  assert.deepEqual(find('4K'), ['AXN 4K']);
  assert.deepEqual(find('ESPN 2'), ['ESPN 2']);
});

test('THERE IS NO STOPWORD LIST — filler excludes itself by matching nothing', () => {
  // The property that replaced ~40 hand-written words in five languages. If a
  // list ever comes back, this still passes, so the length-weighting test below
  // is the one that actually pins the mechanism.
  assert.deepEqual(find('put on the news'), ['GloboNews', 'BBC News']);
  // Portuguese, Spanish, French, German filler — none of it declared anywhere.
  assert.deepEqual(find('coloca o jogo do flamengo'), ['Flamengo x Palmeiras']);
  assert.deepEqual(find('pon el partido de flamengo'), ['Flamengo x Palmeiras']);
});

test('a LONGER word outranks a shorter one — why the score is length, not count', () => {
  // Measured: counting matches tied The Sopranos (matched "the") with GloboNews
  // (matched "news"), so a stopword was worth as much as the subject. Length
  // weighting derives that from the words themselves, per language, for free.
  const hits = find('put on the news');
  assert.ok(!hits.includes('The Sopranos'), '"the" must not outrank "news"');
});

test('word order does not matter', () => {
  assert.deepEqual(find('network cartoon'), find('cartoon network'));
});

test('IT IS NOT FUZZY — a near-miss stays a miss', () => {
  // On a television the user may not be watching, so playing the wrong thing
  // unprompted is worse than finding nothing.
  assert.deepEqual(find('flamengu'), []);
  assert.deepEqual(find('soprano'), ['The Sopranos'], 'a true prefix still matches');
});

test('PUNCTUATION INSIDE A NAME separates words, not just spaces', () => {
  // A whitespace-only split leaves "c-span" and "tv5/monde" as single tokens,
  // so searching either half finds nothing. Real channel names carry hyphens,
  // slashes and ampersands constantly.
  assert.deepEqual(searchTokens('C-SPAN'), ['c', 'span']);
  assert.deepEqual(searchTokens('TV5/Monde'), ['tv5', 'monde']);
  assert.deepEqual(find('span'), ['C-SPAN']);
  assert.deepEqual(find('monde'), ['TV5/Monde']);
});

test('every script survives tokenisation', () => {
  // \p{L}\p{N} is not Latin-only. Verified against real channel names.
  assert.deepEqual(searchTokens('НТВ'), ['нтв']);
  assert.deepEqual(searchTokens('日テレ'), ['日テレ']);
  assert.deepEqual(searchTokens('قناة'), ['قناة']);
});

test('accents still fold, as they always did', () => {
  assert.deepEqual(rankTokenMatches(['Cazé TV'], 'caze', (c) => c), ['Cazé TV']);
  assert.deepEqual(rankTokenMatches(['São Paulo'], 'sao paulo', (c) => c), ['São Paulo']);
});

test('an empty or symbol-only query matches nothing', () => {
  for (const q of ['', '   ', '???', '+', '&']) {
    assert.deepEqual(find(q), [], `${JSON.stringify(q)} must match nothing`);
  }
});

test('foldText is unchanged for its original job', () => {
  assert.equal(foldText('Cazé'), 'caze');
  assert.equal(foldText('São'), 'sao');
});
