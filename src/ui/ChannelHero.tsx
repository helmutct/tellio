/**
 * ChannelHero — the live-channel "info preview" billboard. When you focus a
 * channel (Home / Live), this fills instantly with the channel's logo + name +
 * Now/Next + a progress bar — the "preview before you enter" the channel. It is
 * ALWAYS the solid, opaque billboard (full-page experience): no transparency
 * tricks. When a channel has no guide data it still reads richly — group/category
 * + a quality chip (HD/4K) + a calm "Ao vivo" — never a bare name.
 *
 * Chromium-69 safe: absolute fills, no `inset`, no flex `gap`.
 */
import type { CSSProperties } from 'react';
import type { Programme } from '../lib/types';
import { color, font, radius, space } from './tokens';
import { Icon } from './Icon';

/** Cheap quality tag derived from the channel name ("Globo FHD" → "FHD"). Pure
 *  display sugar so a no-EPG hero still has texture; never affects logic. */
function qualityTag(name: string): string | null {
  const m = / \b(4K|UHD|FHD|HD|SD)\b/i.exec(' ' + name);
  return m ? m[1].toUpperCase() : null;
}

export function ChannelHero({ name, logo, group, now, next, liveLabel, height, videoPreview }: {
  name: string;
  logo?: string | null;
  group?: string | null;
  now?: Programme;
  next?: Programme;
  liveLabel: string;
  height: number;
  /** A full-screen live preview is playing BEHIND the page — render transparent
   *  (drop the radial bg + logo box) so the video shows, keeping the title +
   *  Now/Next over the bottom scrim. */
  videoPreview?: boolean;
}) {
  const prog = now && now.stop_epoch > now.start_epoch
    ? Math.max(0, Math.min(1, (Date.now() / 1000 - now.start_epoch) / (now.stop_epoch - now.start_epoch)))
    : 0;
  const quality = qualityTag(name);
  return (
    <div style={{ position: 'relative', height, overflow: 'hidden' }}>
      {!videoPreview && <div style={{ ...fill, background: 'radial-gradient(1100px 600px at 22% 10%, rgba(139,92,246,0.18), #09090b 60%)' }} />}
      {/* Bottom scrim keeps the Now/Next text legible. */}
      <div style={{ ...fill, top: 'auto', height: '55%', background: SCRIM }} />
      <div style={inner}>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          {!videoPreview && (
          <div style={logoBox}>
            {logo
              ? <img src={logo} alt="" style={{ maxHeight: 96, maxWidth: 150, objectFit: 'contain' }} />
              : <span style={{ color: color.textMuted }}><Icon name="tv" size={56} /></span>}
          </div>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <h1 style={{ ...titleStyle, fontSize: videoPreview ? 34 : font.h1 }}>{name}</h1>
              {quality && <span style={chip}>{quality}</span>}
            </div>
            {now ? (
              <>
                <div style={{ ...nowRow, fontSize: videoPreview ? 19 : 23, marginTop: videoPreview ? 6 : space.md }}>
                  <span style={dot} />
                  <span style={{ color: color.text, fontWeight: 600 }}>{now.title}</span>
                  {next && <span style={{ color: color.textMuted, marginLeft: space.md }}>· {fmt(now.stop_epoch)} {next.title}</span>}
                </div>
                <div style={barTrack}><div style={{ ...barFill, transform: `scaleX(${prog})` }} /></div>
              </>
            ) : (
              // No guide data for this channel — still informative: group + live.
              <div style={{ ...nowRow, fontSize: videoPreview ? 19 : 23, marginTop: videoPreview ? 6 : space.md }}>
                <span style={dot} />
                <span style={{ color: color.textSec }}>{liveLabel}</span>
                {group && <span style={{ color: color.textMuted, marginLeft: space.md, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>· {group}</span>}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function fmt(epoch: number): string {
  return new Date(epoch * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

const fill: CSSProperties = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };
const SCRIM = 'linear-gradient(to bottom, rgba(9,9,11,0.1) 0%, rgba(9,9,11,0.75) 80%, #09090b 100%)';
const inner: CSSProperties = { position: 'absolute', left: space.x5, right: space.x5, bottom: space.x4, maxWidth: 1100 };
const logoBox: CSSProperties = {
  width: 168, height: 120, borderRadius: 16, background: 'rgba(20,20,26,0.85)', border: `1px solid ${color.border}`,
  display: 'grid', placeItems: 'center', flexShrink: 0, marginRight: space.x3, overflow: 'hidden',
};
const titleStyle: CSSProperties = {
  fontSize: font.h1, fontWeight: font.wBold, margin: 0, lineHeight: 1.05,
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textShadow: '0 2px 20px rgba(0,0,0,0.55)',
};
const chip: CSSProperties = {
  flexShrink: 0, marginLeft: space.md, padding: '2px 10px', borderRadius: radius.sm,
  fontSize: 16, fontWeight: 700, letterSpacing: 0.5, color: color.accentBright,
  background: 'rgba(139,92,246,0.16)', border: `1px solid ${color.border}`,
};
const dot: CSSProperties = { width: 9, height: 9, borderRadius: 999, background: color.live, display: 'inline-block', marginRight: space.sm };
const nowRow: CSSProperties = { display: 'flex', alignItems: 'center', marginTop: space.md, fontSize: 23 };
const barTrack: CSSProperties = { height: 5, background: 'rgba(255,255,255,0.14)', borderRadius: 3, overflow: 'hidden', marginTop: space.sm, maxWidth: 560 };
const barFill: CSSProperties = { height: '100%', width: '100%', background: color.accent, transformOrigin: 'left' };
