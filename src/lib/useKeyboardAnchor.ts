import { useEffect, useState } from 'react';
import { isPointerDriven } from './inputMode';

/**
 * useKeyboardAnchor — mirrors `value`, but SKIPS updates that happen while the
 * most recent input was mouse/trackpad-driven (see lib/inputMode.ts). Use the
 * returned anchor to drive scroll/slide transforms (Rail.tsx/PosterRail.tsx's
 * translateX, Tv.tsx's channel-list translateY, GuideGrid's translateY/X) —
 * NOT the raw focus/column/row state, which should keep tracking `value`
 * directly for anything visual (dim/highlight/hero-preview) that should still
 * update live on hover.
 *
 * Why this is safe: an item can only be hovered by the mouse if it's already
 * rendered and on screen, so a pointer-driven focus change never NEEDS a
 * scroll to reach it — only keyboard/remote focus changes (which can jump to
 * an item outside the visible/virtualized window) do.
 */
export function useKeyboardAnchor(value: number): number {
  const [anchor, setAnchor] = useState(value);
  useEffect(() => {
    if (isPointerDriven()) return;
    setAnchor(value);
  }, [value]);
  return anchor;
}
