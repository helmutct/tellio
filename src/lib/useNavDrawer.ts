/**
 * useNavDrawer — the left nav rail as a DRAWER. This is the trickiest piece of TV
 * navigation, so it lives in one documented place instead of being scattered
 * through App.
 *
 * The model: the rail's items are focusable ONLY while the drawer is open. That
 * one rule gives us everything — arrows can't accidentally escape content into
 * the rail, app-open lands on content (the rail isn't focusable yet), and detail
 * pages / the player / modals (where `inSection` is false) keep focus trapped.
 *
 * D-pad:
 *   rail CLOSED — only Left, only at a content left-edge (`data-edge`), opens it.
 *                 Every other arrow is Norigin's; it simply can't reach the rail.
 *   rail OPEN   — Up/Down move within the rail (self-healing: if focus has drifted
 *                 off the rail, re-anchor on the active item); Right closes it (Left does nothing:
 *                 it used to close it too, and a repeated Left flickered the rail);
 *                 OK selects (handled by NavItem). Back closes it (App's ladder).
 *
 * Focus landing is via focusWhenReady because Norigin enables the items in a
 * passive effect that runs a paint after `railOpen` flips.
 */
import { useCallback, useEffect, useState, type MutableRefObject } from 'react';
import { setFocus, getCurrentFocusKey, doesFocusableExist } from '@noriginmedia/norigin-spatial-navigation';
import { focusWhenReady } from './focus';
import { esquerdaAbreOMenu, menuEstaCoberto } from './esquerdaAbreOMenu';
import { type NavRoute } from '../ui/NavRail';

export function useNavDrawer({ section, navRoutes, firstFocusKey, inSection, lastContentFocus }: {
  section: NavRoute;
  navRoutes: NavRoute[];
  firstFocusKey: (r: NavRoute) => string;
  /** True only on a plain section (not a detail page / player / modal). */
  inSection: boolean;
  /** The content focus to restore when the drawer closes — shared with playback
   *  (which stashes the card you were on before going full-screen). */
  lastContentFocus: MutableRefObject<string | null>;
}) {
  const [railOpen, setRailOpen] = useState(false);

  // The rail item the active section maps to.
  const activeNavKey = `nav-${section}`;

  // Open the drawer → focus the active item once Norigin enables it (next paint).
  const openRail = useCallback(() => {
    lastContentFocus.current = getCurrentFocusKey() || null;
    setRailOpen(true);
    focusWhenReady(activeNavKey);
  }, [activeNavKey, lastContentFocus]);

  // Close the drawer → return focus to the content you were on.
  const closeRail = useCallback(() => {
    setRailOpen(false);
    const remembered = lastContentFocus.current;
    if (remembered && doesFocusableExist(remembered)) focusWhenReady(remembered);
    else focusWhenReady(firstFocusKey(section));
  }, [section, firstFocusKey, lastContentFocus]);

  // The only place the rail touches the D-pad. Active only on a plain section.
  useEffect(() => {
    if (!inSection) return;
    const order = navRoutes.map((r) => `nav-${r}`);
    // `void`, not a returned promise: every caller uses this as a statement,
    // and returning the promise would make each one a floating-promise site.
    const anchor = (): void => { void setFocus(doesFocusableExist(activeNavKey) ? activeNavKey : order[0]); };
    const onKey = (e: KeyboardEvent) => {
      if (railOpen) {
        if (e.keyCode === 38 || e.keyCode === 40) {            // Up/Down within the rail
          const i = order.indexOf(getCurrentFocusKey());
          if (i === -1) anchor();                              // focus drifted → re-anchor
          else {
            const ni = e.keyCode === 40 ? Math.min(order.length - 1, i + 1) : Math.max(0, i - 1);
            if (ni !== i) void setFocus(order[ni]);
          }
          e.preventDefault(); e.stopPropagation();
        } else if (e.keyCode === 39) {                         // Right → close
          closeRail();
          e.preventDefault(); e.stopPropagation();
        } else if (e.keyCode === 37) {
          // Left no menu aberto: não há nada mais à esquerda. Fechava, e quem apertava
          // ◀ de novo (ou segurava) via o menu abrir e fechar sem parar.
          e.preventDefault(); e.stopPropagation();
        } else if (e.keyCode === 13 && order.indexOf(getCurrentFocusKey()) === -1) {
          anchor();                                            // OK on drifted focus → anchor
          e.preventDefault(); e.stopPropagation();
        }
        return;
      }
      // Rail closed: only Left, only at a content left-edge, opens it (esquerdaAbreOMenu).
      if (e.keyCode === 37) {
        const f = document.querySelector('[data-focused]') as HTMLElement | null;
        if (esquerdaAbreOMenu(e.defaultPrevented, f ? { borda: f.hasAttribute('data-edge') } : null, menuEstaCoberto())) {
          openRail(); e.preventDefault(); e.stopPropagation();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [inSection, navRoutes, railOpen, openRail, closeRail, activeNavKey]);

  // The drawer can only live on a plain section — force it shut whenever we leave
  // (a detail page, the player, or a modal opens) so focus stays trapped there.
  useEffect(() => { if (!inSection) setRailOpen(false); }, [inSection]);

  return { railOpen, setRailOpen, closeRail, openRail };
}

