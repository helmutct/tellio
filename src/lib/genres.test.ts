/**
 * Searching by GENRE — the classification this app already had and ignored.
 *
 * THE GAP. `SearchScreen` filtered channels on `name + raw provider group`. So
 * typing "esporte" found nothing, while an older server version had already classified
 * SporTV and ESPN as `sports`, cached it globally,
 * and used it to build the browse shelves on the very next screen.
 *
 * Measured against a realistic Brazilian channel list before the fix:
 *
 *   query      substring filter        what the user owns
 *   esporte    (nothing)               SporTV 2, ESPN Brasil, BandSports
 *   news       GloboNews only          GloboNews
 *   kids       (nothing)               Cartoon Network
 *
 * WHY NOT ASK THE MODEL. Tried, and measured: handed the same channel list, the
 * agent answered "sports channels: Globo HD, SBT, Record TV" — three channels
 * that are not sports — and missed Cartoon Network for "something for the kids".
 * The genre data is private, closed and already classified; retrieval over it
 * belongs to the specialist, not to a model asked to read a list.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { asGenre, genresMatchingQuery, GENRE_ORDER, GENRE_QUERY_MIN } from './genres';
import { foldText } from './text';

/** What SearchScreen does, so these tests exercise the real predicate. */
function matches(query: string, channel: { name: string; group?: string; genre?: string }): boolean {
  const q = foldText(query.trim());
  const wanted = genresMatchingQuery(q);
  return foldText(`${channel.name} ${channel.group ?? ''}`).includes(q)
    || wanted.has(asGenre(channel.genre));
}

const SPORTV = { name: 'SporTV 2', group: 'CANAIS | ESP', genre: 'sports' };
const GLOBO_NEWS = { name: 'GloboNews', group: 'CANAIS | NOT', genre: 'news' };
const CARTOON = { name: 'Cartoon Network', group: 'CANAIS | INF', genre: 'kids' };

test('THE BUG: a Portuguese genre word finds the sports channels', () => {
  // "esporte" appears in neither the name nor the group; only the genre knows.
  assert.equal(matches('esporte', SPORTV), true);
});

test('the same works in every locale, not just the active one', () => {
  // A Brazilian with an English-labelled panel types "sports"; someone browsing
  // in English types "esportes". Both are the mixed-language case this product
  // exists for, so the match cannot depend on getLocale().
  for (const word of ['sports', 'esportes', 'deportes', 'sport']) {
    assert.equal(matches(word, SPORTV), true, `${word} should find SporTV`);
  }
});

test('kids and news are reachable by their genre too', () => {
  assert.equal(matches('kids', CARTOON), true);
  assert.equal(matches('infantil', CARTOON), true);
  assert.equal(matches('noticias', GLOBO_NEWS), true);
});

test('accents are folded, so "notícias" and "noticias" both work', () => {
  assert.equal(matches('notícias', GLOBO_NEWS), true);
});

test('a genre word does NOT drag in unrelated channels', () => {
  // The failure the model made: answering "sports" with Globo HD and SBT.
  assert.equal(matches('esporte', GLOBO_NEWS), false);
  assert.equal(matches('esporte', CARTOON), false);
});

test('a name match still works and is unaffected', () => {
  assert.equal(matches('cartoon', CARTOON), true);
  assert.equal(matches('globo', GLOBO_NEWS), true);
});

test('a SHORT query matches no genre at all', () => {
  // A substring test would make the single letter "s" hit "sports", dumping the
  // whole sports catalogue on screen at the first keystroke of ANY query.
  assert.equal(genresMatchingQuery('s').size, 0);
  assert.equal(genresMatchingQuery('ne').size, 0);
  assert.ok(GENRE_QUERY_MIN >= 3, 'the floor is what keeps early keystrokes quiet');
});

test('a fragment from the MIDDLE of a genre word matches nothing', () => {
  // Prefix, not substring. Under a substring test "ort" hits both "sports" and
  // "esportes", and "ews" hits "news" — so a user typing a channel name that
  // happens to contain those letters gets the whole genre dumped in alongside.
  // The length floor does NOT cover this: these are all past it.
  for (const fragment of ['ort', 'ews', 'ies', 'nfa', 'por']) {
    assert.equal(
      genresMatchingQuery(fragment).size, 0,
      `"${fragment}" is mid-word, not a prefix — it must match no genre`,
    );
  }
});

test('a partial genre word still matches, from the floor up', () => {
  // "spo" is a real prefix of a real term; someone mid-word should see results.
  assert.ok(genresMatchingQuery('spo').has('sports'));
  assert.ok(genresMatchingQuery('espor').has('sports'));
});

test('every canonical genre is reachable by its own key', () => {
  // A genre nothing can name is a shelf the user can browse to but never search.
  for (const g of GENRE_ORDER) {
    const found = genresMatchingQuery(foldText(g.replace(/_/g, ' ')));
    assert.ok(found.has(g), `${g} is not reachable by its own name`);
  }
});

test('an unknown genre string degrades to "other", never throws', () => {
  assert.equal(asGenre('not-a-real-genre'), 'other');
  assert.equal(asGenre(undefined), 'other');
  assert.equal(asGenre(null), 'other');
});
