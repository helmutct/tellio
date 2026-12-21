/**
 * Adult-content opt-ins — TWO independent settings, both DEFAULT OFF (SafeSearch on):
 *
 *   1. BROWSE  (`useAdultBrowse`)  — adult flows into the TV channels/guide, Movies, Series,
 *      and Home rails + Recents (and the poster blur lifts). "See it by navigating."
 *   2. SEARCH  (`useAdultSearch`)  — adult appears in SEARCH results. A SEPARATE opt-in, so a
 *      user can browse adult without every search surfacing it, or vice-versa.
 *
 * No PIN (per product decision — a personal paired device, not a shared family box). Backed
 * by localStorage so it survives reloads; a window event keeps every mounted screen in sync
 * the instant it's toggled.
 */
import { useEffect, useState } from 'react';

function makeToggle(key: string, evt: string) {
  function read(): boolean {
    try { return localStorage.getItem(key) === '1'; } catch { return false; }
  }
  function set(on: boolean): void {
    try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* private mode */ }
    try { window.dispatchEvent(new Event(evt)); } catch { /* noop */ }
  }
  function use(): boolean {
    const [on, setOn] = useState(read);
    useEffect(() => {
      const sync = () => setOn(read());
      window.addEventListener(evt, sync);
      window.addEventListener('storage', sync);
      return () => { window.removeEventListener(evt, sync); window.removeEventListener('storage', sync); };
    }, []);
    return on;
  }
  return { read, set, use };
}

const BROWSE_KEY = 'tellio-adult-browse';
const SEARCH_KEY = 'tellio-adult-search';

// One-time migration: the old single 'show-adult' toggle governed browse, so carry a prior
// opt-in forward to BROWSE. Search stays default-OFF (the newly-separate opt-in).
try {
  const OLD = 'tellio-show-adult';
  if (localStorage.getItem(BROWSE_KEY) == null && localStorage.getItem(OLD) === '1') {
    localStorage.setItem(BROWSE_KEY, '1');
  }
} catch { /* private mode */ }

const browse = makeToggle(BROWSE_KEY, 'tellio:adult-browse');
const search = makeToggle(SEARCH_KEY, 'tellio:adult-search');

// Adult in BROWSE — channels/guide, Movies, Series, Home. Default OFF.
export const useAdultBrowse = browse.use;
export const adultBrowseNow = browse.read;
export const setAdultBrowse = browse.set;
// Back-compat alias: the browse surfaces still import `useShowAdult`/`showAdultNow`.
export const useShowAdult = browse.use;
export const showAdultNow = browse.read;

// Adult in SEARCH — a SEPARATE opt-in. Default OFF.
export const useAdultSearch = search.use;
export const adultSearchNow = search.read;
export const setAdultSearch = search.set;
