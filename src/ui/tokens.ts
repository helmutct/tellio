/**
 * Design tokens — the single source of truth for the TV app's look, matched to
 * the Tellio brand: violet accent #8B5CF6, surfaces #09090B→#232326, Inter,
 * the stacked-screens mark (`Mark.tsx`). Mirrored as CSS variables in global.css. 10-foot tuned.
 * All motion elsewhere is GPU-safe (transform/opacity only) for the Tizen 5.5
 * (Chromium ~69) panel.
 */

import type { CSSProperties } from 'react';

export const color = {
  // Backgrounds (brand surface ladder)
  bg: '#09090B',
  bgRaise: '#111113',
  bgGradient: 'radial-gradient(1300px 760px at 50% -12%, rgba(139,92,246,0.12), #09090B 56%)',
  // Surfaces
  surface: '#111113',
  surfaceHi: '#1A1A1E',
  surfaceElevated: '#232326',
  surfaceActive: 'rgba(139,92,246,0.16)',
  // Brand accent (the Tellio violet)
  accent: '#8B5CF6',
  accentBright: '#A78BFA',
  accentCta: '#7C3AED',
  // Text
  text: '#ffffff',
  textSec: '#9CA3AF',
  textMuted: '#6B7280',
  textFaint: '#4B5563',
  // Status
  live: '#34D399',
  warn: '#FBBF24',
  error: '#F87171',
  errorBg: 'rgba(248,113,113,0.12)',
  // Lines
  border: '#1E1E22',
  borderHi: '#2A2A2E',
} as const;

export const space = {
  xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, x3: 32, x4: 40, x5: 48, x6: 64, x7: 80, x8: 96,
} as const;

/** Overscan-safe page margins. */
export const safe = { x: 80, y: 56 } as const;

export const radius = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 } as const;

/** The TV's Chromium ~69 has no flexbox `gap`, so we emulate it with an owl
 *  selector (`.hq-gx`/`.hq-gy` in global.css) reading a `--g` custom property.
 *  Spread this into a flex element's inline style and add the matching class:
 *  `<div className="hq-gx" style={{ ...gap(space.lg), display:'flex' }}>`. */
export const gap = (px: number): CSSProperties => ({ ['--g' as string]: `${px}px` } as CSSProperties);

export const font = {
  family: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  // 10-foot type scale (px @ the 1920×1080 canvas). The viewport meta pins layout to
  // 1920 and the panel maps it to the physical display — on a 1080p panel that is 1:1
  // (NO downscale), so these px are what the couch sees. Grounded in Google-TV/Leanback
  // (body ≥ 14sp ≈ 28px; absolute floor 12sp ≈ 24px), BBC GEL 10-foot, Apple-TV/webOS
  // (favour medium/semibold — TV anti-aliasing eats weight 400), and WCAG.
  //  • title  → the FOCUSED-item primary line (channel name, schedule title)
  //  • body   → the reading floor: what's-on-now, overview, metadata (weight 500+)
  //  • label  → secondary affordances (loading/sub copy); the absolute readable floor
  //  • caption→ eyebrows/chips/LIVE badge ONLY (uppercase + spaced), never prose
  display: 70, h1: 56, h2: 42, h3: 34, title: 32, body: 28, label: 24, caption: 20,
  wBold: 800, wSemi: 600, wMed: 500, wReg: 400,
} as const;

// Line-height by intent — pair with `font.*`. Big single-line titles run tight;
// multi-line prose runs relaxed for couch legibility.
export const lh = { tight: 1.1, snug: 1.25, normal: 1.35, relaxed: 1.5 } as const;

/** Fluid (phone/tablet) type scale — CSS `clamp()` strings so text reflows
 *  smoothly with the viewport (375px phone → 1366px tablet landscape)
 *  instead of the TV's fixed 10-foot px values above. ONLY use these in
 *  `FLUID` render paths (see `webShell/Stage.tsx`): the TV canvas renders
 *  inside `ScaledCanvas`'s `transform: scale()`, where `vw` measures the
 *  UNSCALED real viewport and would double-apply the scale — `font.*`
 *  (fixed px) is correct there and must stay untouched. */
export const fontFluid = {
  display: 'clamp(30px, 5vw + 14px, 52px)',
  h1: 'clamp(24px, 4vw + 12px, 40px)',
  h2: 'clamp(20px, 3.2vw + 10px, 32px)',
  h3: 'clamp(18px, 2.4vw + 10px, 26px)',
  title: 'clamp(17px, 2vw + 9px, 24px)',
  body: 'clamp(15px, 1.4vw + 9px, 19px)',
  label: 'clamp(13px, 1.1vw + 8px, 16px)',
  caption: 'clamp(11px, 0.8vw + 7px, 14px)',
} as const;

// CONTRAST POLICY (10-foot + WCAG): over a solid surface, primary text = `color.text`
// (#fff, 19.9:1), dimmest text = `color.textSec` (7.84:1). `color.textMuted` (4.12:1)
// and `color.textFaint` (2.63:1) are DECORATION only (hairlines, dots) — never used
// for text at body/label role. Any text over LIVE VIDEO must sit on a scrim.

export const motion = {
  focus: '100ms cubic-bezier(.2,0,0,1)',   // snappy — focus must track the remote
  slide: '200ms cubic-bezier(.4,0,.2,1)',  // smooth rail/row slide (transform)
  route: '300ms cubic-bezier(0,0,.2,1)',
  // The billboard interior (channel video / movie backdrop / sports crest) cross-
  // fades on this curve as focus moves between cards — calm, never a hard cut.
  crossfade: '260ms ease',
  ease: 'cubic-bezier(.4,0,.2,1)',
} as const;

export const shadow = {
  card: '0 8px 28px rgba(0,0,0,0.45)',
  pop: '0 20px 60px rgba(0,0,0,0.55)',
  // Brand signature glow.
  glow: '0 0 0 3px #8B5CF6, 0 0 44px rgba(139,92,246,0.45)',
} as const;
