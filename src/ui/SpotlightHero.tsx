/**
 * SpotlightHero — the cinematic title billboard shared by the Home page and the
 * Movies/Series browse spotlight. Renders a featured title on its landscape
 * backdrop with year · ★ · runtime · genres and a short synopsis (Netflix/Apple-
 * TV billboard), gracefully degrading to a dim portrait poster while enrichment
 * resolves or when no backdrop exists.
 *
 * It fills its parent and insets its own text, so a caller only has to give it a
 * full-width box + a height: the Home page wraps it to break the page padding
 * (full-bleed); the browse page drops it into the pinned region above the rails.
 * `children` is the optional call-to-action (Home's Play button); the browse
 * spotlight passes none.
 *
 * All layering is plain opacity/absolute fills (Chromium-69 safe — no `inset`).
 */
import type { CSSProperties, ReactNode } from 'react';
import type { TitleEnrichment } from '../lib/types';
import { color, font, gap, space } from './tokens';

export function SpotlightHero({ eyebrow, title, enr, posterFallback, height, children }: {
  eyebrow?: string;
  title: string;
  enr: TitleEnrichment | null;
  /** Portrait poster — shown dim (right side) while enriching or if no backdrop. */
  posterFallback?: string | null;
  height: number;
  children?: ReactNode;
}) {
  const backdrop = enr?.backdrop || null;
  const metaBits = [
    enr?.year,
    enr?.rating ? `★ ${enr.rating.toFixed(1)}` : null,
    enr?.runtime ? `${enr.runtime}m` : null,
    enr?.age_rating,
  ].filter(Boolean) as string[];

  return (
    <div style={{ position: 'relative', height, overflow: 'hidden' }}>
      {backdrop ? (
        <div key={backdrop} className="hq-fade-in" style={{ ...fill, backgroundImage: `url(${backdrop})`, backgroundSize: 'cover', backgroundPosition: 'center 18%', opacity: 0.55 }} />
      ) : posterFallback ? (
        <div style={{ ...fill, left: 'auto', width: '52%', backgroundImage: `url(${posterFallback})`, backgroundSize: 'cover', backgroundPosition: 'right top', opacity: 0.28 }} />
      ) : null}
      <div style={{ ...fill, background: SCRIM_DOWN }} />
      <div style={{ ...fill, background: SCRIM_LEFT }} />

      <div style={inner}>
        {eyebrow ? <div style={eyebrowStyle}>{eyebrow}</div> : null}
        <h1 style={titleStyle}>{enr?.title || title}</h1>
        {(metaBits.length > 0 || (enr?.genres?.length ?? 0) > 0) && (
          <div className="hq-gx" style={{ ...gap(space.md), display: 'flex', alignItems: 'center', marginTop: space.sm, fontSize: 22, color: color.textSec }}>
            {metaBits.map((m, i) => <span key={i}>{m}</span>)}
            {enr?.genres?.length ? <span style={{ color: color.textMuted }}>· {enr.genres.slice(0, 3).join(' · ')}</span> : null}
          </div>
        )}
        {enr?.overview ? <p style={overviewStyle}>{enr.overview}</p> : null}
        {children ? <div style={{ marginTop: space.xl }}>{children}</div> : null}
      </div>
    </div>
  );
}

const fill: CSSProperties = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };
const SCRIM_DOWN = 'linear-gradient(to bottom, rgba(9,9,11,0.15) 0%, rgba(9,9,11,0.82) 76%, #09090b 100%)';
const SCRIM_LEFT = 'linear-gradient(to right, rgba(9,9,11,0.92) 0%, rgba(9,9,11,0.35) 52%, transparent 100%)';

const inner: CSSProperties = {
  position: 'absolute', left: space.x5, right: space.x5, bottom: space.x4, maxWidth: 980,
};
const eyebrowStyle: CSSProperties = {
  fontSize: 20, color: color.accentBright, fontWeight: 600, letterSpacing: 0.5,
};
const titleStyle: CSSProperties = {
  fontSize: font.display, fontWeight: font.wBold, margin: `${space.xs}px 0 0`, lineHeight: 1.04,
  textShadow: '0 2px 28px rgba(0,0,0,0.6)',
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};
const overviewStyle: CSSProperties = {
  fontSize: 23, lineHeight: 1.5, color: color.text, marginTop: space.md, maxWidth: 860,
  display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
  textShadow: '0 1px 12px rgba(0,0,0,0.5)',
};
