/**
 * MobileTabBar — the touch/fluid-mode counterpart to `NavRail`. Phones and
 * tablets get the standard mobile pattern (a fixed bottom bar, tap to
 * switch section, max 5 destinations per platform convention — Apple HIG /
 * Material both cap comfortable bottom nav at 3-5) instead of a D-pad-
 * focused left icon rail: there is no remote, no directional focus cursor,
 * and a left rail permanently eats ~110px of a 360-430px-wide phone screen
 * for no reason a touch user can feel.
 *
 * The item LIST passed in here is deliberately narrower than NavRail's (see
 * App.tsx's `mobileNavItems`): Movies + Series collapse into one tab (no
 * major streaming app — Netflix/Disney+/Max — gives them separate top-level
 * tabs; they're filters within one catalog), and Settings moves inside the
 * "You" screen as a row (same place Netflix/Disney+/Max put Account) instead
 * of its own tab. The TV remote NavRail is unaffected — it has vertical room
 * to spare and keeps every destination as its own rail item.
 */

import type { IconName } from './Icon';
import { Icon } from './Icon';
import { color } from './tokens';
import { TAB_BAR_H, type NavRoute } from './NavRail';

interface Item { route: NavRoute; icon: IconName; label: string; matches?: NavRoute[] }

export function MobileTabBar({ active, items, onSelect }: {
  active: NavRoute; items: Item[]; onSelect: (r: NavRoute) => void;
}) {
  return (
    <div
      style={{
        position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 20,
        display: 'flex',
        // Height is intentionally just TAB_BAR_H, NOT `calc(TAB_BAR_H + inset)`:
        // the box is `content-box` (no global `box-sizing: border-box` reset
        // in this app), so `paddingBottom` below already ADDS the inset on top
        // of this height — the actual rendered box is TAB_BAR_H + inset either
        // way. Adding the inset in BOTH places double-counted it, which was
        // invisible in a mobile browser tab (env(safe-area-inset-bottom) is
        // always 0 there — Android Chrome doesn't expose the gesture/nav bar
        // as a safe-area inset) but very visible in the installed Android app,
        // which Capacitor renders edge-to-edge under the real system nav bar —
        // a genuinely non-zero inset there doubled into ~2x the intended
        // padding, showing as dead space above AND below the icons.
        height: TAB_BAR_H,
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        background: 'rgba(12,13,18,0.98)',
        borderTop: `1px solid ${color.border}`,
        backdropFilter: 'blur(10px)',
      }}
    >
      {items.map((it) => {
        // `matches` lets one tab cover several underlying sections (e.g. a merged
        // "Movies & Series" tab stays highlighted whichever of the two is open) —
        // falls back to a plain route-equality check for every normal tab.
        const isActive = it.matches ? it.matches.includes(active) : active === it.route;
        return (
          <button
            key={it.route}
            type="button"
            onClick={() => onSelect(it.route)}
            style={{
              flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
              justifyContent: 'center', gap: 3, background: 'none', border: 'none',
              color: isActive ? color.accentBright : color.textSec,
              font: 'inherit', cursor: 'pointer', WebkitTapHighlightColor: 'transparent',
            }}
          >
            <Icon name={it.icon} size={22} strokeWidth={isActive ? 2.2 : 1.9} />
            <span style={{ fontSize: 10.5, fontWeight: isActive ? 700 : 500, lineHeight: 1 }}>{it.label}</span>
          </button>
        );
      })}
    </div>
  );
}
