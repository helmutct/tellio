/**
 * UnifiedBillboard — ONE top hero for every content type. The frame (height, the
 * two-layer scrim, the bottom-left text block) is STABLE; only its interior swaps
 * by `view.kind` and cross-fades (hq-fade-in keyed by content) as focus moves —
 * so scanning channels → movies → series → sports never changes the page's
 * structure, height, or opacity model. Replaces the old ChannelHero ↔ SpotlightHero
 * ↔ LiveHero swap (three components, three heights) that read as three apps.
 *
 * Media region by kind:
 *   - title   : landscape backdrop (or dim portrait poster while enriching)
 *   - channel : a TRANSPARENT hole while the windowed live preview plays in it;
 *               a calm radial + logo "info hero" before the preview commits
 * Bottom-left text: title/logo → one metadata line → a context affordance.
 *
 * Chromium-69 safe: absolute fills, opacity/transform only, no `inset`, no flex gap
 * in the layering.
 */
import type { CSSProperties } from 'react';
import type { Programme, TitleEnrichment } from '../lib/types';
import { type PreviewState, showsWatchPrompt } from '../lib/previewState';
import { seriesSizeLabel } from '../lib/seriesLabel';
import { color, font, fontFluid, gap, radius, space } from './tokens';
import { Icon } from './Icon';
import { Skeleton } from './Skeleton';

export type BillboardView =
  | { kind: 'title'; title: string; enr: TitleEnrichment | null; enrLoading?: boolean; posterFallback: string | null }
  | {
      kind: 'channel'; name: string; logo: string | null; group: string | null;
      now?: Programme; next?: Programme; liveLabel: string;
      previewState: PreviewState; loadingText?: string; watchTitle?: string; watchSub?: string;
    };

/** Cheap quality tag from a channel name ("Globo FHD" → "FHD") — display sugar. */
function qualityTag(name: string): string | null {
  const m = / \b(4K|UHD|FHD|HD|SD)\b/i.exec(' ' + name);
  return m ? m[1].toUpperCase() : null;
}
function hhmm(epoch: number): string {
  return new Date(epoch * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
/** Cor de fundo estável para um título sem imagem. */
function matiz(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0) % 360;
}
export function UnifiedBillboard({ view, height, fluid = false }: { view: BillboardView; height: number; fluid?: boolean }) {
  return (
    <div style={{ position: 'relative', height, overflow: 'hidden' }}>
      {/* MEDIA region — cross-fades on content change (keyed hq-fade-in). */}
      <div key={mediaKey(view)} className="hq-fade-in" style={fill}>
        {view.kind === 'title' && <TitleMedia view={view} />}
        {view.kind === 'channel' && <ChannelMedia view={view} />}
      </div>

      {/* Unified two-layer scrim — title + metadata always legible over any media. */}
      <div style={{ ...fill, background: SCRIM_DOWN }} />
      <div style={{ ...fill, background: SCRIM_LEFT }} />

      {/* TEXT block — also cross-fades on content change. Tighter insets + smaller,
          wrap-friendly type on a phone hero (much less width/height than the TV
          10-foot frame this was originally tuned for). */}
      <div key={`t-${mediaKey(view)}`} className="hq-fade-in" style={fluid ? innerFluid : inner}>
        {view.kind === 'title' && <TitleText view={view} fluid={fluid} />}
        {view.kind === 'channel' && <ChannelText view={view} fluid={fluid} />}
      </div>
    </div>
  );
}

function mediaKey(v: BillboardView): string {
  if (v.kind === 'title') return `ti:${v.enr?.backdrop || v.posterFallback || v.title}`;
  return `ch:${v.name}:${v.previewState}`;
}

// --- title (movie / series) --------------------------------------------------
function TitleMedia({ view }: { view: Extract<BillboardView, { kind: 'title' }> }) {
  const backdrop = view.enr?.backdrop || null;
  if (backdrop) {
    return <div style={{ ...fill, backgroundImage: `url(${backdrop})`, backgroundSize: 'cover', backgroundPosition: 'center 18%', opacity: 0.55 }} />;
  }
  if (view.posterFallback) {
    return <div style={{ ...fill, left: 'auto', width: '52%', backgroundImage: `url(${view.posterFallback})`, backgroundSize: 'cover', backgroundPosition: 'right top', opacity: 0.28 }} />;
  }
  // No art yet (un-enriched) — a title-seeded gradient so the hero reads as a
  // deliberate card, not a flat black scrim; upgrades to the real backdrop in place
  // the moment enrichment lands.
  const hue = matiz(view.title || '?');
  return <div style={{ ...fill, background: `linear-gradient(150deg, hsl(${hue} 40% 22%), hsl(${(hue + 26) % 360} 36% 12%))`, opacity: 0.7 }} />;
}
function TitleText({ view, fluid }: { view: Extract<BillboardView, { kind: 'title' }>; fluid: boolean }) {
  const enr = view.enr;
  const metaBits = [
    enr?.year,
    enr?.rating ? `★ ${enr.rating.toFixed(1)}` : null,
    // Series show their season/episode count where a movie shows its runtime.
    enr?.media_type === 'tv'
      ? seriesSizeLabel(enr.number_of_seasons, enr.number_of_episodes)
      : (enr?.runtime ? `${enr.runtime}m` : null),
    enr?.age_rating,
  ].filter(Boolean) as string[];
  // While enrichment is still in flight (not yet a confirmed no-match), shimmer
  // placeholders stand in for the meta row + synopsis instead of just leaving
  // them absent — otherwise a freshly-focused title with no cached enrichment
  // reads as "that's it, no more details coming" rather than "still loading".
  // Sized to roughly the real content so the swap-in doesn't jump the layout.
  if (view.enrLoading) {
    return (
      <>
        <h1 style={fluid ? titleStyleFluid : titleStyle}>{view.title}</h1>
        <div className="hq-gx" style={{ ...gap(space.md), display: 'flex', alignItems: 'center', marginTop: space.sm }}>
          <Skeleton width={64} height={22} />
          <Skeleton width={54} height={22} />
          <Skeleton width={90} height={22} />
        </div>
        {!fluid && (
        <div style={{ marginTop: space.md, maxWidth: 860 }}>
          <Skeleton width="100%" height={20} style={{ marginBottom: 8 }} />
          <Skeleton width="70%" height={20} />
        </div>
        )}
      </>
    );
  }
  return (
    <>
      <h1 style={fluid ? titleStyleFluid : titleStyle}>{enr?.title || view.title}</h1>
      {(metaBits.length > 0 || (enr?.genres?.length ?? 0) > 0) && (
        <div className="hq-gx" style={fluid ? metaRowFluid : metaRow}>
          {metaBits.map((m, i) => <span key={i} style={metaItem}>{m}</span>)}
          {enr?.genres?.length ? <span style={{ ...metaItem, color: color.textMuted }}>· {enr.genres.slice(0, 3).join(' · ')}</span> : null}
        </div>
      )}
      {enr?.overview ? <p style={fluid ? overviewStyleFluid : overviewStyle}>{enr.overview}</p> : null}
    </>
  );
}

// --- channel -----------------------------------------------------------------
function ChannelMedia({ view }: { view: Extract<BillboardView, { kind: 'channel' }> }) {
  // While the windowed preview plays, the media area is a TRANSPARENT hole (the
  // video shows through). Before it commits, a calm brand radial wash.
  if (view.previewState === 'playing') return null;
  return <div style={{ ...fill, background: 'radial-gradient(1100px 600px at 22% 10%, rgba(139,92,246,0.18), #09090b 60%)' }} />;
}
function ChannelText({ view, fluid }: { view: Extract<BillboardView, { kind: 'channel' }>; fluid: boolean }) {
  const { now, next } = view;
  const quality = qualityTag(view.name);
  const prog = now && now.stop_epoch > now.start_epoch
    ? Math.max(0, Math.min(1, (Date.now() / 1000 - now.start_epoch) / (now.stop_epoch - now.start_epoch)))
    : 0;
  // The logo + name sit TOGETHER in the bottom-left text block — ABOVE the scrims so
  // the logo always reads (rendering it in the media region would be darkened by
  // SCRIM_LEFT). Dropped during a video preview (the picture is the identity then).
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end' }}>
      {view.previewState !== 'playing' && (
        <div style={fluid ? logoBoxFluid : logoBox}>
          {view.logo
            ? <img src={view.logo} alt="" style={{ maxHeight: fluid ? 44 : 96, maxWidth: fluid ? 76 : 150, objectFit: 'contain' }} />
            : <span style={{ color: color.textMuted }}><Icon name="tv" size={fluid ? 28 : 56} /></span>}
        </div>
      )}
      <div style={{ minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <h1 style={{ ...(fluid ? titleStyleFluid : titleStyle), fontSize: fluid ? fontFluid.h2 : font.h1 }}>{view.name}</h1>
        {quality && <span style={chip}>{quality}</span>}
      </div>
      {now ? (
        <>
          <div style={fluid ? nowRowFluid : nowRow}>
            <span style={liveDot} />
            <span style={{ color: color.text, fontWeight: 600 }}>{now.title}</span>
            {next && !fluid && <span style={{ color: color.textMuted, marginLeft: space.md }}>· {hhmm(now.stop_epoch)} {next.title}</span>}
          </div>
          <div style={fluid ? barTrackFluid : barTrack}><div style={{ ...barFill, transform: `scaleX(${prog})` }} /></div>
        </>
      ) : (
        <div style={fluid ? nowRowFluid : nowRow}>
          <span style={liveDot} />
          <span style={{ color: color.textSec }}>{view.liveLabel}</span>
          {view.group && !fluid && <span style={{ color: color.textMuted, marginLeft: space.md, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>· {view.group}</span>}
        </div>
      )}
      {view.previewState === 'loading' && view.loadingText && (
        <div className="hq-gx" style={{ ...gap(space.sm), display: 'flex', alignItems: 'center', marginTop: space.md, color: color.textSec, fontSize: fluid ? fontFluid.label : font.label, fontWeight: 600 }}>
          <span className="hq-breathe" style={{ width: 10, height: 10, borderRadius: 999, background: color.accent }} />
          {view.loadingText}
        </div>
      )}
      {showsWatchPrompt(view.previewState) && view.watchTitle && (
        <div style={{ marginTop: space.md }}>
          <div style={{ fontSize: fluid ? fontFluid.body : font.body, fontWeight: 700, color: color.accentBright }}>{view.watchTitle}</div>
          {view.watchSub && <div style={{ fontSize: fluid ? fontFluid.label : font.label, fontWeight: 500, color: color.textSec, marginTop: space.sm }}>{view.watchSub}</div>}
        </div>
      )}
      </div>
    </div>
  );
}

// --- shared styles (the stable frame) ----------------------------------------
const fill: CSSProperties = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };
const SCRIM_DOWN = 'linear-gradient(to bottom, rgba(9,9,11,0.15) 0%, rgba(9,9,11,0.82) 76%, #09090b 100%)';
const SCRIM_LEFT = 'linear-gradient(to right, rgba(9,9,11,0.92) 0%, rgba(9,9,11,0.35) 52%, transparent 100%)';
const inner: CSSProperties = { position: 'absolute', left: space.x5, right: space.x5, bottom: space.x4, maxWidth: 1100 };
// FLUID (phone/tablet): tighter insets — no 48px margins on a 375px screen — and
// no maxWidth cap (the hero itself is already narrow).
const innerFluid: CSSProperties = { position: 'absolute', left: space.lg, right: space.lg, bottom: space.lg, maxWidth: 'none' };
const titleStyle: CSSProperties = {
  fontSize: font.display, fontWeight: font.wBold, margin: `${space.xs}px 0 0`, lineHeight: 1.04,
  textShadow: '0 2px 28px rgba(0,0,0,0.6)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};
// FLUID title WRAPS (up to 2 lines) instead of ellipsizing on one — a phone hero
// is too narrow for most titles to fit on a single line at any readable size.
const titleStyleFluid: CSSProperties = {
  fontSize: fontFluid.h1, fontWeight: font.wBold, margin: `${space.xs}px 0 0`, lineHeight: 1.12,
  textShadow: '0 2px 28px rgba(0,0,0,0.6)', overflow: 'hidden', display: '-webkit-box',
  WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
};
const metaRow: CSSProperties = { ...gap(space.md), display: 'flex', alignItems: 'center', marginTop: space.sm, fontSize: 22, color: color.textSec };
const metaRowFluid: CSSProperties = { ...gap(space.sm), display: 'flex', alignItems: 'center', marginTop: space.xs, fontSize: fontFluid.label, color: color.textSec };
const metaItem: CSSProperties = { minWidth: 'max-content' };
const overviewStyle: CSSProperties = {
  fontSize: 23, lineHeight: 1.5, color: color.text, marginTop: space.md, maxWidth: 860,
  display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
  textShadow: '0 1px 12px rgba(0,0,0,0.5)',
};
// FLUID: a single clamped line — the shorter hero has much less room to spare.
const overviewStyleFluid: CSSProperties = {
  fontSize: fontFluid.body, lineHeight: 1.4, color: color.text, marginTop: space.sm, maxWidth: 'none',
  display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical', overflow: 'hidden',
  textShadow: '0 1px 12px rgba(0,0,0,0.5)',
};
const nowRow: CSSProperties = { display: 'flex', alignItems: 'center', marginTop: space.md, fontSize: 23 };
const nowRowFluid: CSSProperties = { display: 'flex', alignItems: 'center', marginTop: space.sm, fontSize: fontFluid.label, overflow: 'hidden' };
const liveDot: CSSProperties = { width: 9, height: 9, borderRadius: 999, background: color.live, display: 'inline-block', marginRight: space.sm, flexShrink: 0 };
const barTrack: CSSProperties = { height: 5, background: 'rgba(255,255,255,0.14)', borderRadius: 3, overflow: 'hidden', marginTop: space.sm, maxWidth: 560 };
const barTrackFluid: CSSProperties = { height: 4, background: 'rgba(255,255,255,0.14)', borderRadius: 3, overflow: 'hidden', marginTop: space.xs, maxWidth: 220 };
const barFill: CSSProperties = { height: '100%', width: '100%', background: color.accent, transformOrigin: 'left' };
const logoBox: CSSProperties = {
  width: 168, height: 120, borderRadius: 16, flexShrink: 0, marginRight: space.x3,
  background: 'rgba(20,20,26,0.85)', border: `1px solid ${color.border}`, display: 'grid', placeItems: 'center', overflow: 'hidden',
};
const logoBoxFluid: CSSProperties = {
  width: 92, height: 66, borderRadius: 12, flexShrink: 0, marginRight: space.md,
  background: 'rgba(20,20,26,0.85)', border: `1px solid ${color.border}`, display: 'grid', placeItems: 'center', overflow: 'hidden',
};
const chip: CSSProperties = {
  flexShrink: 0, marginLeft: space.md, padding: '2px 10px', borderRadius: radius.sm,
  fontSize: 16, fontWeight: 700, letterSpacing: 0.5, color: color.accentBright,
  background: 'rgba(139,92,246,0.16)', border: `1px solid ${color.border}`,
};
