/**
 * PosterCard — a focusable 2:3 movie/series poster tile (the streaming standard).
 * Cheap + memoized so a rail of them stays smooth on the weak panel: only the
 * focused card carries the ring (FocusButton), off-window cards skip the <img>,
 * and the label sits below the art. Used for Movies/Series browse, the owned
 * related rails, and the Home discovery rails.
 */
import { memo, useEffect, useState } from 'react';
import { color, radius, space } from './tokens';
import { FocusButton } from './FocusButton';
import { Icon } from './Icon';
import { placeholderGradient, monogram } from './placeholderArt';
import { usePlayFailure } from '../lib/playFailures';
import { posterNoTamanho } from '../lib/tamanhoDoPoster';
import { isTouchMobile } from '../webShell/deviceClass';

/** Pixels físicos do pôster: na TV o card de 240 vira 240 (canvas 1920 escalado),
 *  no celular ~170 CSS × densidade 3 ≈ 500. Ver lib/tamanhoDoPoster.ts. */
const LARGURA_DO_POSTER = isTouchMobile() ? 500 : 342;

// Premium 10-foot poster sizing: at 1080p the content area (~1668px after the
// nav rail + page padding) shows ~6 of these per row — matching Netflix/Apple TV
// density (large, legible tiles, few simultaneous choices) rather than cramming
// 8+ small ones. 2:3 is the streaming poster standard.
export const POSTER_W = 240;
export const POSTER_H = 360; // 2:3

interface Props {
  poster: string | null;
  title: string;
  subtitle?: string | null;
  focusKey: string;
  /** FLUID-only size override — a fixed 240×360 poster doesn't fit a phone's
   *  grid (see VodScreen's responsive column count). Omit on TV/desktop rails
   *  to keep the tuned 10-foot density unchanged. */
  width?: number;
  height?: number;
  dim?: boolean;
  loadImg?: boolean;
  edge?: boolean;
  /** SafeSearch: adult poster — blurred until this card is focused (reveal-on-
   *  focus, the D-pad-native "borrar"); a small 18+ chip always shows. */
  adult?: boolean;
  /** 0–1 watch progress → a thin accent bar at the foot of the art (Continue
   *  watching). Omit/0 on everything else. */
  progress?: number;
  /** TMDB ★ rating (0–10) → a small chip top-left. Omit/null → no chip. */
  rating?: number | null;
  /** Device-local "last play failed" identity (source + item id) → a subtle "!"
   *  badge so a dead title is flagged, like live channels. Self-clearing on a
   *  later success; omit on cards with no stable source+id. */
  failSourceId?: string;
  failItemId?: string;
  /** Short kind tag ("Série") shown bottom-left so mixed movie+series rails (the Home) are
   *  legible at a glance. Omit on single-kind pages (Movies/Series) where it's redundant. */
  badge?: string;
  /** When focused, scroll into view inside the scroll container — needed for a
   *  vertically-scrolling grid (e.g. Search results) where there's no rail/row
   *  wrapper driving the scroll. Off for rails (GPU-transform) + windowed grids. */
  scrollOnFocus?: boolean;
  onFocus?: () => void;
  onEnter: () => void;
}

export const PosterCard = memo(function PosterCard({
  poster, title, subtitle, focusKey, width, height, dim, loadImg, edge, adult, progress, rating, failSourceId, failItemId, badge, scrollOnFocus, onFocus, onEnter,
}: Props) {
  const w = width ?? POSTER_W;
  const h = height ?? POSTER_H;
  const pct = progress != null && progress > 0 ? Math.min(100, Math.max(4, progress * 100)) : 0;
  // Non-blocking "last attempt failed" mark (device-local, self-clearing) — the
  // title is always still playable on click; this just sets expectations.
  const failed = usePlayFailure(failSourceId || '', failItemId || '');
  // Reveal on focus: dim (= not focused) keeps the blur on; landing on the card
  // lifts it. Never blocks playback — purely a discovery-hygiene veil.
  const veil = adult && dim;
  // Some provider poster CDNs hotlink-block or 403 outside their own app (seen on
  // niche/short-form VOD categories) — a broken <img> would otherwise show as a
  // blank/broken icon forever. Fall back to the same gradient+monogram placeholder
  // used for a missing poster. Reset per-URL so a different card (new poster) gets
  // its own fresh attempt instead of inheriting a sibling's failure.
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => { setImgFailed(false); }, [poster]);
  const showImg = loadImg !== false && poster && !imgFailed;
  return (
    <FocusButton focusKey={focusKey} variant="card" radiusPx={radius.md} edge={edge} scrollOnFocus={scrollOnFocus} onFocus={onFocus} onEnter={onEnter}>
      <div style={{ width: w, opacity: dim ? 0.82 : 1, transition: 'opacity 120ms ease' }}>
        <div style={{
          position: 'relative',
          height: h, borderRadius: radius.md, overflow: 'hidden',
          // Title-seeded gradient BACKGROUND so an un-postered / off-window tile is a
          // legible, distinguishable card (not black); a real poster covers it in place.
          background: placeholderGradient(title, badge), display: 'grid', placeItems: 'center',
        }}>
          {showImg
            ? <img src={posterNoTamanho(poster, LARGURA_DO_POSTER)} alt="" loading="lazy" decoding="async" onError={() => setImgFailed(true)} style={{ width: '100%', height: '100%', objectFit: 'cover', filter: veil ? 'blur(16px)' : 'none', transform: veil ? 'scale(1.1)' : 'none', transition: 'filter 140ms ease' }} />
            : (
              <div style={{ display: 'grid', placeItems: 'center', gap: space.sm, padding: 10, textAlign: 'center' }}>
                <span style={{ fontSize: 54, fontWeight: 800, letterSpacing: 1, color: 'rgba(255,255,255,0.92)', lineHeight: 1 }}>{monogram(title)}</span>
                <span style={{ color: 'rgba(255,255,255,0.45)' }}><Icon name="film" size={26} /></span>
              </div>
            )}
          {adult && (
            <span style={{
              position: 'absolute', top: 8, right: 8, padding: '2px 8px', borderRadius: radius.sm,
              fontSize: 15, fontWeight: 700, color: '#fff', background: 'rgba(190,30,45,0.92)',
            }}>18+</span>
          )}
          {rating != null && rating > 0 && !veil && (
            <span style={{
              position: 'absolute', top: 8, left: 8, display: 'inline-flex', alignItems: 'center', gap: 3,
              padding: '2px 7px', borderRadius: radius.sm, fontSize: 15, fontWeight: 700,
              color: '#FFD24A', background: 'rgba(0,0,0,0.72)',
            }}>★ <span style={{ color: '#fff' }}>{rating.toFixed(1)}</span></span>
          )}
          {badge && !veil && (
            <span style={{
              position: 'absolute', left: 8, bottom: pct > 0 ? 14 : 8, padding: '2px 8px',
              borderRadius: radius.sm, fontSize: 14, fontWeight: 700, letterSpacing: 0.4,
              color: '#fff', background: 'rgba(0,0,0,0.72)', textTransform: 'uppercase',
            }}>{badge}</span>
          )}
          {pct > 0 && (
            <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 6, background: 'rgba(0,0,0,0.55)' }}>
              <div style={{ height: '100%', width: `${pct}%`, background: color.accent }} />
            </div>
          )}
          {failed && (
            <span aria-hidden style={{
              position: 'absolute', bottom: pct > 0 ? 14 : 8, right: 8, width: 22, height: 22, borderRadius: 999,
              display: 'grid', placeItems: 'center', background: 'rgba(245,158,11,0.5)',
              color: '#fff', fontSize: 15, fontWeight: 800, lineHeight: 1,
            }}>!</span>
          )}
        </div>
        <div style={{ padding: `${space.sm}px 2px 0` }}>
          <div style={{ fontSize: Math.max(13, Math.round(22 * (w / POSTER_W))), fontWeight: 600, color: color.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
          {subtitle ? <div style={{ fontSize: Math.max(11, Math.round(19 * (w / POSTER_W))), color: color.textMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{subtitle}</div> : null}
        </div>
      </div>
    </FocusButton>
  );
}, (a, b) =>
  a.poster === b.poster && a.title === b.title && a.subtitle === b.subtitle
  && a.width === b.width && a.height === b.height
  && a.dim === b.dim && a.loadImg === b.loadImg && a.edge === b.edge && a.focusKey === b.focusKey
  && a.adult === b.adult && a.progress === b.progress && a.rating === b.rating
  && a.failSourceId === b.failSourceId && a.failItemId === b.failItemId && a.badge === b.badge
  && a.scrollOnFocus === b.scrollOnFocus,
);
