import { useEffect, useState } from 'react';

/**
 * A reactive viewport-SIZE tier for FLUID (touch mobile) screens — recomputed
 * on every `resize`/`orientationchange`. This is a different axis than
 * `deviceClass.ts`'s `isTouchMobile()`: touch/pointer CAPABILITY is static for
 * a given device and never needs to be re-read at runtime (see that file's own
 * doc), but WIDTH, HEIGHT and ORIENTATION very much do change at runtime —
 * rotating the phone, or resizing a mobile browser window — and until now
 * nothing in the fluid render path reacted to that: `FLUID` screens computed
 * `window.innerWidth` once per render at most, so column counts / hero heights
 * / font sizes never adapted between a small phone portrait and a tablet
 * landscape. Use this hook wherever a FLUID screen needs to branch on more
 * than the binary phone/TV split (grid column counts, hero heights, panel vs
 * bottom-sheet, etc).
 */
export type ViewportTier = 'phone-portrait' | 'phone-landscape' | 'tablet-portrait' | 'tablet-landscape';

export interface ViewportInfo {
  tier: ViewportTier;
  width: number;
  height: number;
  isPhone: boolean;
  isTablet: boolean;
  isPortrait: boolean;
}

// ~600dp is the standard Android/Material phone↔tablet line (also close to
// iOS's own breakpoint between a large phone in landscape and a real tablet).
const TABLET_MIN_SHORT_SIDE = 600;

function computeViewportInfo(): ViewportInfo {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const isPortrait = height >= width;
  const isTablet = Math.min(width, height) >= TABLET_MIN_SHORT_SIDE;
  const tier: ViewportTier = isTablet
    ? (isPortrait ? 'tablet-portrait' : 'tablet-landscape')
    : (isPortrait ? 'phone-portrait' : 'phone-landscape');
  return { tier, width, height, isPhone: !isTablet, isTablet, isPortrait };
}

export function useViewportTier(): ViewportInfo {
  const [info, setInfo] = useState(computeViewportInfo);
  useEffect(() => {
    const sync = () => setInfo(computeViewportInfo());
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
    };
  }, []);
  return info;
}
