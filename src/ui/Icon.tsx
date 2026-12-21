/**
 * Icon — a small inline-SVG icon set (no icon-font / network). Stroke-based,
 * `currentColor` so callers control color via the parent. 24px grid.
 */

export type IconName =
  | 'tv' | 'guide' | 'settings' | 'search' | 'play' | 'check' | 'retry'
  | 'offline' | 'chevronLeft' | 'chevronRight' | 'phone' | 'logout' | 'globe'
  | 'home' | 'film' | 'series' | 'star' | 'starFilled' | 'user' | 'trash' | 'plus' | 'bookmark'
  | 'bell' | 'bellFilled' | 'trophy' | 'share' | 'close' | 'mic'
  // Player controls
  | 'pause' | 'rewind' | 'forward' | 'next' | 'before' | 'subtitle' | 'audio' | 'aspect';

const PATHS: Record<IconName, JSX.Element> = {
  home: <><path d="M4 11l8-6.5 8 6.5M6 9.5V20h12V9.5" strokeLinecap="round" strokeLinejoin="round" /></>,
  film: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M3 15h18M8 4v16M16 4v16" /></>,
  series: <><rect x="3" y="6.5" width="18" height="12" rx="2" /><path d="M8 3.5l4 3 4-3" strokeLinecap="round" strokeLinejoin="round" /></>,
  star: <><path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 17l-5.3 2.6 1-5.8-4.2-4.1 5.9-.9z" strokeLinejoin="round" /></>,
  mic: <><rect x="9" y="2.5" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" strokeLinecap="round" /></>,
  user: <><circle cx="12" cy="8" r="3.6" /><path d="M5.5 20a6.5 6.5 0 0 1 13 0" strokeLinecap="round" /></>,
  tv: <><rect x="2.5" y="4.5" width="19" height="13" rx="2" /><path d="M8 21h8M12 17.5V21" strokeLinecap="round" /></>,
  guide: <><rect x="3" y="4.5" width="18" height="16" rx="2" /><path d="M3 9h18M8 4.5v16" strokeLinecap="round" /></>,
  settings: <><circle cx="12" cy="12" r="3.2" /><path d="M12 2.5v3M12 18.5v3M21.5 12h-3M5.5 12h-3M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1M18.4 18.4l-2.1-2.1M7.7 7.7L5.6 5.6" strokeLinecap="round" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" strokeLinecap="round" /></>,
  play: <><path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none" strokeLinejoin="round" /></>,
  check: <><path d="M5 12.5l4.5 4.5L19 7" strokeLinecap="round" strokeLinejoin="round" /></>,
  retry: <><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4" strokeLinecap="round" strokeLinejoin="round" /></>,
  offline: <><path d="M3 3l18 18M8.5 16.4a5 5 0 0 1 7 0M5 12.5a10 10 0 0 1 4-2.6M19 12.5a10 10 0 0 0-4.5-2.7M12 20h.01" strokeLinecap="round" /></>,
  chevronLeft: <><path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" /></>,
  chevronRight: <><path d="M9 5l7 7-7 7" strokeLinecap="round" strokeLinejoin="round" /></>,
  phone: <><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18.5h2" strokeLinecap="round" /></>,
  logout: <><path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15M10 12h9M16 8.5L19.5 12 16 15.5" strokeLinecap="round" strokeLinejoin="round" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>,
  trash: <><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" strokeLinecap="round" strokeLinejoin="round" /></>,
  plus: <><path d="M12 5v14M5 12h14" strokeLinecap="round" /></>,
  bookmark: <><path d="M6 4h12v16l-6-4-6 4z" strokeLinejoin="round" strokeLinecap="round" /></>,
  starFilled: <><path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 17l-5.3 2.6 1-5.8-4.2-4.1 5.9-.9z" fill="currentColor" strokeLinejoin="round" /></>,
  bell: <><path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6M10 20a2 2 0 0 0 4 0" strokeLinecap="round" strokeLinejoin="round" /></>,
  bellFilled: <><path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6z" fill="currentColor" strokeLinejoin="round" /><path d="M10 20a2 2 0 0 0 4 0" strokeLinecap="round" /></>,
  trophy: <><path d="M7 4h10v4a5 5 0 0 1-10 0V4zM7 6H4.5v1.5A3 3 0 0 0 7 10.4M17 6h2.5v1.5A3 3 0 0 1 17 10.4M9.5 13.5h5M12 13v3.5M8.5 20.5h7" strokeLinecap="round" strokeLinejoin="round" /></>,
  share: <><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="M8.2 10.8l7.6-4.6M8.2 13.2l7.6 4.6" strokeLinecap="round" /></>,
  close: <><path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" /></>,
  // Player controls (filled transport glyphs; stroke for the rest).
  pause: <><path d="M8 5h3v14H8zM13 5h3v14h-3z" fill="currentColor" stroke="none" /></>,
  rewind: <><path d="M11 6L4 12l7 6zM20 6l-7 6 7 6z" fill="currentColor" stroke="none" /></>,
  forward: <><path d="M13 6l7 6-7 6zM4 6l7 6-7 6z" fill="currentColor" stroke="none" /></>,
  before: <><path d="M19 5.5L9 12l10 6.5zM4.5 5.5h3v13h-3z" fill="currentColor" stroke="none" /></>,
  next: <><path d="M5 5.5l10 6.5-10 6.5zM16.5 5.5h3v13h-3z" fill="currentColor" stroke="none" /></>,
  subtitle: <><rect x="2.5" y="5" width="19" height="14" rx="3" /><path d="M9.5 10.2a2.2 2.2 0 1 0 0 3.6M16 10.2a2.2 2.2 0 1 0 0 3.6" strokeLinecap="round" /></>,
  audio: <><path d="M4 9h3l4-3.5v13L7 15H4zM15.5 9.5a3.5 3.5 0 0 1 0 5M18.5 7a7 7 0 0 1 0 10" strokeLinecap="round" strokeLinejoin="round" /></>,
  aspect: <><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" strokeLinecap="round" strokeLinejoin="round" /></>,
};

export function Icon({ name, size = 28, strokeWidth = 1.7, style }: {
  name: IconName; size?: number; strokeWidth?: number; style?: React.CSSProperties;
}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={strokeWidth} aria-hidden style={style}>
      {PATHS[name]}
    </svg>
  );
}
