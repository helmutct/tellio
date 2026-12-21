/** The Tellio mark — a screen with "play" in front of two stacked ones, on the
 *  violet rounded square. Same art as `scripts/brand-identity.mjs`, which
 *  generates every icon. Used across nav, pairing, settings. */
import { color, gap } from './tokens';

export function Mark({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" fill="none" aria-hidden>
      <rect width="512" height="512" rx="112" fill={color.accent} />
      <g transform="translate(256 256) scale(0.78) translate(-256 -258)">
        <rect x="150" y="104" width="232" height="60" rx="30" fill="white" opacity="0.35" />
        <rect x="118" y="138" width="296" height="60" rx="30" fill="white" opacity="0.6" />
        <rect x="84" y="176" width="344" height="236" rx="60" fill="white" />
        <path d="M226 246 L226 346 L310 296 Z" fill={color.accentCta} stroke={color.accentCta} strokeWidth="22" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/** The "Tellio" wordmark — "Tell" medium-white + "io" bold-accent (Inter). */
export function Wordmark({ size = 30, withMark = false, markSize }: {
  size?: number; withMark?: boolean; markSize?: number;
}) {
  return (
    <span className="hq-gx" style={{ ...gap(12), display: 'inline-flex', alignItems: 'center' }}>
      {withMark && <Mark size={markSize ?? Math.round(size * 1.3)} />}
      <span style={{ fontSize: size, letterSpacing: -0.5, lineHeight: 1 }}>
        <span style={{ fontWeight: 500, color: color.text }}>Tell</span>
        <span style={{ fontWeight: 700, color: color.accentBright }}>io</span>
      </span>
    </span>
  );
}
