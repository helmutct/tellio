/**
 * RailArrow — the mouse-only "next/prev page" affordance for horizontal rails
 * (Netflix / Prime Video / Disney+ convention). Rails scroll by a focus-driven
 * CSS transform (see Rail.tsx / PosterRail.tsx) — great for the D-pad (arrow
 * keys can move focus past the visible window) and for touch (native swipe,
 * added alongside this), but a MOUSE has no way to focus an off-screen card:
 * nothing is hoverable/clickable there. Without this button, any rail longer
 * than one screenful was a hard dead-end for mouse-only desktop users — most
 * of a catalog could be completely unreachable. Only rendered where there IS
 * somewhere to scroll to (hidden at each end), and only visible on hover of the
 * rail (kept out of the way otherwise, like every reference implementation).
 */
import { Icon } from './Icon';

export function RailArrow({ dir, onClick, show }: { dir: 'left' | 'right'; onClick: () => void; show: boolean }) {
  if (!show) return null;
  return (
    <button
      type="button"
      aria-label={dir === 'left' ? 'Previous' : 'Next'}
      onClick={onClick}
      // Prevent the arrow from ever grabbing D-pad/keyboard focus — it's purely
      // a mouse convenience; Tab/remote focus stays on the cards.
      tabIndex={-1}
      style={{
        position: 'absolute', top: 0, bottom: 0, [dir]: 0, width: 72, zIndex: 6,
        display: 'grid', placeItems: 'center', border: 'none', cursor: 'pointer',
        background: dir === 'left'
          ? 'linear-gradient(to right, rgba(6,7,10,0.85), rgba(6,7,10,0))'
          : 'linear-gradient(to left, rgba(6,7,10,0.85), rgba(6,7,10,0))',
        color: '#fff',
      }}
    >
      <Icon name={dir === 'left' ? 'chevronLeft' : 'chevronRight'} size={34} />
    </button>
  );
}
