/**
 * FocusButton — the app's D-pad-focusable primitive (wraps Norigin's
 * useFocusable). The signature TV-UX touch lives here: a focused item scales up
 * and gains an accent ring + glow.
 *
 * PERFORMANCE: only `transform` (scale) and `opacity` animate — both run on the
 * compositor, so it stays smooth on the 2020 Tizen panel. The glow/ring is a
 * PRE-RENDERED box-shadow on an overlay layer whose OPACITY toggles on focus; we
 * never animate box-shadow itself (that repaints every frame and janks weak GPUs).
 */

import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { useFocusable, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { motion, radius } from './tokens';
import { isPointerDriven, wasRealPointerMoveRecent } from '../lib/inputMode';

// 'bloco' é um bloco de TEXTO que recebe foco só para ser lido (a sinopse longa):
// ganha o anel, mas não cresce — texto que aumenta 4% treme e perde a nitidez.
type Variant = 'card' | 'row' | 'chip' | 'icon' | 'plain' | 'bloco';
const SCALE: Record<Variant, number> = { card: 1.09, row: 1.03, chip: 1.05, icon: 1.12, plain: 1.04, bloco: 1 };

export function FocusButton({
  onEnter,
  children,
  style,
  focusKey,
  onFocus,
  scrollOnFocus,
  edge,
  variant = 'plain',
  radiusPx = radius.md,
  focavel = true,
}: {
  onEnter: () => void;
  children: ReactNode;
  style?: CSSProperties;
  focusKey?: string;
  onFocus?: () => void;
  /** When focused, scroll this element into view inside its scroll container.
   *  Required for grids/rails taller/wider than the screen (Norigin won't scroll). */
  scrollOnFocus?: boolean;
  /** Mark a left-edge item: pressing Left here hands focus to the nav rail
   *  (the app shell reads `data-edge` to make the rail D-pad-reachable). */
  edge?: boolean;
  variant?: Variant;
  radiusPx?: number;
  /** false: o D-pad passa por cima (continua clicável com o dedo ou o mouse). */
  focavel?: boolean;
}) {
  const { ref, focused } = useFocusable({ onEnterPress: onEnter, onFocus, focusKey, focusable: focavel });

  useEffect(() => {
    if (!scrollOnFocus || !focused) return;
    // Skip when the focus change was mouse-hover-driven: hovering only ever
    // reaches items already on screen (see lib/inputMode.ts), so forcing a
    // scroll here just yanks the page while the user is simply moving the
    // cursor. Keyboard/remote-driven focus still needs this — it can land on
    // an item outside the visible area.
    if (isPointerDriven()) return;
    const el = ref.current as HTMLElement | null;
    // `block:'center'` (not 'nearest'): on the TV's Chromium ~69, 'nearest' often
    // no-ops inside a position:fixed overflow container once the target is below
    // the fold, so the page wouldn't scroll down (Settings couldn't reach its
    // lower rows). Centering reliably scrolls the focused item into view; for a
    // single-row horizontal user (tabs/chips) the vertical center is a no-op.
    try { el?.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch { /* old webview */ }
  }, [focused, scrollOnFocus, ref]);

  // Mouse hover = focus (the streaming-web standard: Netflix/Prime cards light up
  // under the cursor, not just under the D-pad cursor). This is the ONLY thing
  // missing to make every FocusButton — every card/chip/row in the app, on every
  // screen — respond to a mouse exactly like it already responds to a remote,
  // reusing the SAME focus ring/scale visuals with no new code path. Touch has no
  // hover event (browsers never fire it on tap), so this is purely additive for
  // mouse/trackpad and never fires on TV remote or touch interaction.
  //
  // Guarded against a scroll-induced PHANTOM mouseenter: while scrolling a rail
  // with the trackpad, cards move under a stationary cursor and the browser
  // fires a real `mouseenter` with no accompanying `pointermove` — see
  // lib/inputMode.ts's "SCROLL-INDUCED PHANTOM HOVER" note. `wasRealPointerMoveRecent()`
  // tells genuine cursor motion apart from that case.
  const onMouseEnter = focusKey ? () => { if (wasRealPointerMoveRecent()) void setFocus(focusKey); } : undefined;

  return (
    <div
      ref={ref}
      role="button"
      tabIndex={-1}
      onClick={onEnter}
      onMouseEnter={onMouseEnter}
      data-focused={focused ? '' : undefined}
      data-edge={edge ? '' : undefined}
      style={{
        position: 'relative',
        // Raise the focused item above its siblings so its scale + ring paint ON
        // TOP of the neighbouring cards. Without this, the next card (later in the
        // DOM) paints over the focused card's right edge and "eats" the border.
        zIndex: focused ? 3 : undefined,
        borderRadius: radiusPx,
        transform: focused ? `scale(${SCALE[variant]})` : 'scale(1)',
        transformOrigin: 'center',
        transition: `transform ${motion.focus}`,
        // Promote ONLY the focused item to its own compositor layer so the scale
        // is a cheap GPU composite, not a per-frame repaint — the difference
        // between snappy and sluggish on the weak panel. Cleared when unfocused
        // so we never hold 300+ layers (one per channel card) at once.
        willChange: focused ? 'transform' : undefined,
        // Focus ring: a crisp WHITE box-shadow ring — the streaming-TV standard
        // (Netflix/Prime/YouTube TV). White reads as a neutral "cursor" over any
        // card art; a saturated brand-blue ring looked like a heavy box. box-shadow
        // (not `outline`) so it follows border-radius on the TV's Chromium ~69; a
        // 1px dark inset seats it cleanly against bright/scaled cards. No blur, and
        // painted once into the focused layer (will-change below) → stays smooth.
        boxShadow: focused ? '0 0 0 3px #ffffff' : undefined,
        cursor: 'pointer',
        ...style,
      }}
    >
      {children}
    </div>
  );
}
