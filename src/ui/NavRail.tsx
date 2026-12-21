/**
 * NavRail — the left navigation, in the modern streaming pattern (Netflix /
 * Prime / Disney+): a slim icon rail that EXPANDS to reveal labels when it has
 * focus, then collapses back to icons when you move into content. Content nav
 * (Live TV, Guide) sits at the top; Settings is pinned to the BOTTOM — the
 * conventional place for it. The brand mark is centered in the same icon column
 * so it lines up with the items.
 *
 * PERFORMANCE: the rail is a FIXED-width overlay (so content never reflows) and
 * the expand is pure opacity/transform — the panel + labels fade/slide in, no
 * width animation. The focused icon gets a white ring + scale (same language as
 * the cards).
 *
 * The rail is a DRAWER: the parent drives `open`. While closed the items are NOT
 * focusable (Norigin skips them), so arrows can't escape content into the rail
 * and app-open lands on content. `open` also drives the expanded visual.
 */

import { useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { color, gap, motion, space } from './tokens';
import { Icon, type IconName } from './Icon';
import { Mark, Wordmark } from './Mark';

/** Collapsed width = the content offset every screen uses. The expanded panel
 *  overlays on top of content (it does not push it). */
export const RAIL_W = 108;
const EXPANDED_W = 340;

/** Fluid/touch counterpart of `RAIL_W` — the bottom `MobileTabBar`'s height
 *  (+ safe-area handled by the bar itself), which every screen reserves at
 *  the BOTTOM instead of at the LEFT when `contentInset`'s `fluid` is true.
 *  56px matches iOS's ~49pt tab bar convention (Android's mandatory
 *  navigationBars inset — 48dp on 3-button-nav devices, confirmed via
 *  `adb shell dumpsys window displays` — is added on top of this by
 *  MobileTabBar itself, same as the iOS home-indicator safe area; it is
 *  real reserved system UI, not part of this app-content height). */
export const TAB_BAR_H = 56;

/** Every content screen anchors itself with `position:fixed` + this rect so
 *  it never sits under the nav — `left: RAIL_W` for the desktop/TV rail, or
 *  `left: 0, bottom: TAB_BAR_H` for the mobile bottom tab bar. Screens call
 *  `contentInset(FLUID)` once (module scope, matching `App.tsx`'s own
 *  `FLUID` constant) instead of hardcoding `RAIL_W` directly. */
export function contentInset(fluid: boolean): { left: number; bottom: number } {
  return fluid ? { left: 0, bottom: TAB_BAR_H } : { left: RAIL_W, bottom: 0 };
}

export type NavRoute = 'discover' | 'tv' | 'movies' | 'series' | 'search' | 'mylist' | 'settings';

interface Item { route: NavRoute; icon: IconName; label: string }

export function NavRail({ active, items, onSelect, open }: {
  active: NavRoute; items: Item[]; onSelect: (r: NavRoute) => void; open: boolean;
}) {
  // The drawer is expanded exactly when it's open (its items are focusable then).
  const expanded = open;

  const top = items.filter((i) => i.route !== 'settings');
  const bottom = items.filter((i) => i.route === 'settings');

  const renderItem = (it: Item, i: number) => (
    <NavItem key={it.route} item={it} active={active === it.route} expanded={expanded} index={i}
      focusable={open} onSelect={() => onSelect(it.route)} focusKey={`nav-${it.route}`} />
  );

  return (
    <div style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 20, pointerEvents: 'none' }}>
      {/* Content scrim — dims the screen when the menu opens (the modal-drawer
          pattern), so labels read clearly over whatever is behind.
          NOTE: explicit top/right/bottom/left — the `inset` shorthand is NOT
          supported on the TV's Chromium ~69 (it would collapse this layer). */}
      <div style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, background: 'rgba(4,5,8,0.5)', opacity: expanded ? 1 : 0, transition: `opacity ${motion.slide}` }} />
      {/* Always-on slim strip behind the icons — a soft vertical gradient for depth
          (top a touch lighter, like the Apple-TV / Prime sidebars). */}
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: RAIL_W, background: 'linear-gradient(to bottom, rgba(16,17,23,0.96), rgba(9,10,15,0.95))', borderRight: `1px solid ${color.border}` }} />
      {/* Drawer panel — SOLID behind the labels (a fade-to-transparent right under
          the text is exactly what made it unreadable); only the last 40px softens
          the edge over content. */}
      <div style={{
        position: 'absolute', left: 0, top: 0, bottom: 0, width: EXPANDED_W,
        background: `linear-gradient(to right, rgba(12,13,18,0.99) 0%, rgba(12,13,18,0.99) ${EXPANDED_W - 40}px, rgba(12,13,18,0) 100%)`,
        opacity: expanded ? 1 : 0, transition: `opacity ${motion.slide}`,
      }} />
      {/* Items column — constrained to the drawer width (not full screen).
          BUG FIX: this must shrink to RAIL_W while collapsed too — otherwise
          this (and its .hq-gy children, which stretch to fill it) stay
          EXPANDED_W-wide and re-create the same invisible click-swallowing
          strip the per-row width fix above was meant to eliminate. */}
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: expanded ? EXPANDED_W : RAIL_W, display: 'flex', flexDirection: 'column', padding: `${space.x3}px 0`, pointerEvents: 'auto' }}>
        {/* Brand: just the mark when collapsed; the full "Tellio" logo slides in
            when the drawer opens (the mark stays put, the wordmark fades in). */}
        <div style={{ display: 'flex', alignItems: 'center', height: 56, marginBottom: space.xl, flexShrink: 0 }}>
          <div style={{ width: RAIL_W, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
            <Mark size={46} />
          </div>
          <span style={{
            opacity: expanded ? 1 : 0, transform: expanded ? 'translateX(0)' : 'translateX(-10px)',
            transition: `opacity ${motion.slide}, transform ${motion.slide}`,
          }}>
            <Wordmark size={27} />
          </span>
        </div>
        <div className="hq-gy" style={{ ...gap(space.sm), display: 'flex', flexDirection: 'column', flex: 1 }}>
          {top.map(renderItem)}
        </div>
        <div className="hq-gy" style={{ ...gap(space.sm), display: 'flex', flexDirection: 'column' }}>
          {bottom.map((it, i) => renderItem(it, top.length + i))}
        </div>
      </div>
    </div>
  );
}

function NavItem({ item, active, expanded, focusable, onSelect, focusKey, index }: {
  item: Item; active: boolean; expanded: boolean; focusable: boolean; onSelect: () => void;
  focusKey: string; index: number;
}) {
  const { ref, focused } = useFocusable({ onEnterPress: onSelect, focusKey, focusable });
  // Two distinct cues (streaming standard): a left ACCENT BAR marks the current
  // section ("you are here"); the WHITE RING + scale marks the focus cursor.
  return (
    <div ref={ref} role="button" tabIndex={-1} onClick={onSelect}
      // `hq-nav-in` plays once on MOUNT — so a late-resolving destination (Movies /
      // Series, which appear once the source's VOD capability loads) glides in
      // instead of popping. Existing items don't remount, so they don't re-animate.
      className="hq-nav-in"
      data-nav="" data-focused={focused ? '' : undefined}
      // BUG FIX: without an explicit width this row stretches to fill the whole
      // EXPANDED_W flex column (default align-items:stretch) even while COLLAPSED,
      // so an invisible 340px-wide hit-box sat on top of page content (this is a
      // `position:fixed` z-index:20 overlay) far beyond the visible RAIL_W icon
      // strip — silently swallowing clicks/taps on any control that happened to
      // render underneath it (e.g. the VOD detail page's "Assistir" button,
      // which redirected to whatever nav row shared its vertical position).
      // Clamping the width to RAIL_W while collapsed keeps the icon clickable
      // but stops it from stealing clicks meant for content to its right.
      style={{ position: 'relative', display: 'flex', alignItems: 'center', height: 64, cursor: 'pointer', width: expanded ? EXPANDED_W : RAIL_W }}>
      {/* Active indicator — a rounded accent bar on the strip's left edge. */}
      <span aria-hidden style={{
        position: 'absolute', left: 0, top: '50%', transform: 'translateY(-50%)',
        width: 4, height: active ? 26 : 0, borderRadius: '0 4px 4px 0',
        background: color.accent, opacity: active ? 1 : 0,
        boxShadow: active ? `0 0 12px ${color.accent}` : undefined,
        transition: `height ${motion.focus}, opacity ${motion.focus}`,
      }} />
      {/* Icon tile, centered in the slim column. */}
      <div style={{ width: RAIL_W, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
        <div style={{
          width: 58, height: 58, borderRadius: 16, display: 'grid', placeItems: 'center',
          background: focused ? FOCUS_TILE : active ? color.surfaceActive : 'transparent',
          color: focused ? '#fff' : (active ? color.accentBright : color.textSec),
          transform: focused ? 'scale(1.06)' : 'scale(1)',
          transition: `transform ${motion.focus}, background ${motion.focus}`,
          willChange: focused ? 'transform' : undefined,
          boxShadow: focused ? '0 0 0 2px #ffffff, 0 10px 26px rgba(0,0,0,0.45)' : undefined,
        }}>
          <Icon name={item.icon} size={29} strokeWidth={1.9} />
        </div>
      </div>
      {/* Label — slides + fades in while the rail is expanded, lightly STAGGERED by
          row for a premium cascade on open (snappy, no stagger, on close). */}
      <span style={{
        fontSize: 24, fontWeight: (focused || active) ? 600 : 500, whiteSpace: 'nowrap',
        color: focused ? '#fff' : (active ? color.accentBright : color.text),
        opacity: expanded ? 1 : 0, transform: expanded ? 'translateX(0)' : 'translateX(-10px)',
        transition: `opacity ${motion.slide}, transform ${motion.slide}`,
        transitionDelay: expanded ? `${Math.min(index, 6) * 25}ms` : '0ms',
      }}>
        {item.label}
      </span>
    </div>
  );
}

// Focused nav tile — a soft accent gradient (depth) under the white focus ring.
const FOCUS_TILE = 'linear-gradient(150deg, rgba(167,139,250,0.28), rgba(139,92,246,0.10))';
