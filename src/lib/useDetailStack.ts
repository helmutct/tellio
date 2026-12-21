/**
 * useDetailStack — the Title/Actor detail pages that stack ON TOP of a browse
 * section. Opening a title or a cast member pushes a page; Back pops one; picking
 * a section clears the whole stack. Kept tiny + self-contained so App doesn't
 * hand-roll the push/pop array logic inline.
 *
 * Each level also remembers the card the user drilled FROM (`restoreFocus`), so
 * that when Back returns to it the page lands focus back on that exact card —
 * the Netflix/Apple "return you where you were" behaviour (scroll follows focus
 * via the rails' scrollIntoView). Captured at push time from the live focus.
 */
import { useCallback, useRef, useState } from 'react';
import { getCurrentFocusKey } from '@noriginmedia/norigin-spatial-navigation';
import type { OwnedTitle, VodItem } from './types';

export type Detail =
  | { kind: 'title'; item: VodItem }
  | { kind: 'actor'; personId: number; name: string };

interface Entry {
  detail: Detail;
  /** Focus key to restore when this entry becomes the top again (set when we push
   *  a deeper page on top of it). */
  restoreFocus?: string;
}

/** Synthesize a browsable VodItem from an owned-graph result, so a related/owned
 *  card opens its own rich TitleScreen (the detail drill-down). */
function ownedToVodItem(o: OwnedTitle): VodItem {
  return {
    id: o.play_id, name: o.title, icon: o.poster ?? null, category_id: null,
    ext: o.ext ?? null, kind: o.kind, tmdb_id: o.tmdb_id || null,
    year: o.year ?? null, rating: o.rating ?? null, versions: o.versions,
    // Carry the owning source so it plays the right copy (related/similar titles
    // can come from a different source than the one currently browsed).
    source_id: o.source_id,
  };
}

/** A stable React key for a detail entry, so each drill LEVEL is a fresh mount
 *  (route-in animation replays, the focus-Play effect re-runs, no state bleed)
 *  and popping back re-mounts the parent cleanly. Depth-prefixed so the same
 *  title opened at two depths stays distinct. */
function entryKey(e: Detail, depth: number): string {
  return e.kind === 'title'
    ? `t${depth}:${e.item.tmdb_id || e.item.id}`
    : `a${depth}:${e.personId}`;
}

export function useDetailStack() {
  const [stack, setStack] = useState<Entry[]>([]);
  // Focus key of the browse-section card the user opened the FIRST detail from.
  // The stack can't hold it (the section isn't a stack entry), so without this
  // Back re-mounts the section focused at the TOP instead of on the opened card.
  // Restored into the section on pop-to-empty; cleared on a deliberate section
  // switch (clearSectionRestore) so a fresh nav doesn't resurrect a stale card.
  const sectionRestore = useRef<string | null>(null);

  // Push a page, first stamping the CURRENT focus onto the page we're leaving so
  // Back can restore it. When opening the FIRST detail from a browse section
  // (empty stack), stamp the section card into sectionRestore instead.
  const push = useCallback((detail: Detail) => {
    setStack((s) => {
      const focus = getCurrentFocusKey();
      if (s.length === 0 && focus) sectionRestore.current = focus;
      const marked = s.length && focus
        ? [...s.slice(0, -1), { ...s[s.length - 1], restoreFocus: focus }]
        : s;
      return [...marked, { detail }];
    });
  }, []);

  const clearSectionRestore = useCallback(() => { sectionRestore.current = null; }, []);

  const openTitle = useCallback((item: VodItem) => push({ kind: 'title', item }), [push]);
  const openActor = useCallback((personId: number, name: string) => push({ kind: 'actor', personId, name }), [push]);
  const openOwned = useCallback((o: OwnedTitle) => push({ kind: 'title', item: ownedToVodItem(o) }), [push]);
  const popDetail = useCallback(() => setStack((s) => s.slice(0, -1)), []);
  const clearDetail = useCallback(() => setStack([]), []);
  /** Volta para a página `n` da pilha (0 = a primeira), descartando as de cima. */
  const voltarPara = useCallback((n: number) => setStack((s) => s.slice(0, n + 1)), []);

  const top = stack[stack.length - 1];
  return {
    detail: stack.map((e) => e.detail),
    top: top?.detail as Detail | undefined,
    topKey: top ? entryKey(top.detail, stack.length - 1) : undefined,
    topRestoreFocus: top?.restoreFocus,
    // The section card to restore when Back returns to the browse section (only
    // meaningful while the stack is empty, i.e. a section is showing).
    sectionRestoreFocus: stack.length === 0 ? sectionRestore.current ?? undefined : undefined,
    clearSectionRestore,
    openTitle, openActor, openOwned, popDetail, clearDetail, voltarPara,
  };
}
