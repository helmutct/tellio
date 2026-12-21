import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

const STAGE_WIDTH = 1920;
const STAGE_HEIGHT = 1080;

function readViewport() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const scale = Math.max(0, Math.min(width / STAGE_WIDTH, height / STAGE_HEIGHT));
  return {
    width,
    height,
    scale,
    left: (width - (STAGE_WIDTH * scale)) / 2,
    top: (height - (STAGE_HEIGHT * scale)) / 2,
  };
}

/** The classic "TV canvas" — fixed 1920×1080 logical space, scaled to fit
 *  ANY viewport (letterboxed). Extracted out of `Stage` so a handful of
 *  screens whose layout geometry is still hardcoded to 1920-space (and, more
 *  importantly, that host a WINDOWED video preview — `Tv.tsx`'s live
 *  preview, `DiscoverScreen`'s billboard) can wrap THEMSELVES in it even
 *  while the outer `Stage` itself runs `fluid` (see below) for every other
 *  screen. It reproduces byte-for-byte the same scale math the outer Stage
 *  used to always apply, so those two screens' existing video-rect
 *  constants (already expressed in 1920×1080 units) keep lining up with the
 *  real `<video>` element exactly as before — zero behavior change for them
 *  until they get their own dedicated fluid/mobile layout in a follow-up
 *  pass. */
export function ScaledCanvas({ children }: { children: ReactNode }) {
  const [viewport, setViewport] = useState(readViewport);

  useEffect(() => {
    const sync = () => setViewport(readViewport());
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
    };
  }, []);

  return (
    <div
      className="hq-canvas"
      style={{
        position: 'absolute',
        left: viewport.left,
        top: viewport.top,
        width: STAGE_WIDTH,
        height: STAGE_HEIGHT,
        overflow: 'hidden',
        transform: `scale(${viewport.scale})`,
        transformOrigin: 'top left',
      }}
    >
      {children}
    </div>
  );
}

/** `fluid`: for touch phones/tablets (see `deviceClass.isTouchMobile`) —
 *  renders children at the device's REAL resolution with no artificial
 *  1920×1080 canvas/transform, so ordinary responsive CSS (flex/grid/%,
 *  media queries) reflows normally in ANY size or orientation instead of
 *  being shrunk/letterboxed to fit a fixed TV-shaped box. Screens that still
 *  need the old 1920-space geometry (see `ScaledCanvas` above) opt back into
 *  it themselves. Every other device class (TV panel, desktop/mouse,
 *  ambiguous TV browsers) is unaffected — `fluid` is always `false` there
 *  and this renders byte-for-byte what it always has. */
export function Stage({ children, fluid = false }: { children: ReactNode; fluid?: boolean }) {
  if (fluid) {
    return (
      <div className="hq-stage hq-stage-fluid" style={{ position: 'fixed', inset: 0, overflow: 'hidden' }}>
        {children}
      </div>
    );
  }

  return (
    <div
      className="hq-stage"
      style={{
        position: 'fixed',
        inset: 0,
        overflow: 'hidden',
      }}
    >
      <ScaledCanvas>{children}</ScaledCanvas>
    </div>
  );
}
