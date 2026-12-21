/**
 * ChannelHero — the right column of the Live-TV page: a cinematic 16:9 preview on
 * top of a rich program-detail panel. Modeled on TiviMate / Google-TV Live / Sky Q:
 * big program art, minimal chrome, everything we know about the now-playing show in
 * ONE place.
 *
 * Two stacked regions inside the (transparent) wrapper the Tv screen sizes:
 *   • PREVIEW (top, fixed 16:9): the ONE transparent "hole" the AVPlay video shows
 *     through while previewing; otherwise a cinematic info-hero (program backdrop →
 *     poster-blur → channel monogram) under a two-layer scrim, with the channel +
 *     now-playing overlaid bottom-left and the loading / "press OK" affordances.
 *   • DETAIL (below, OPAQUE): program title · time+progress · a meta row (★ · year ·
 *     runtime · age · all genres · catch-up days · country/language) · the full
 *     synopsis · "Up next" — each line shown ONLY when we have it (source-agnostic,
 *     never blank). Fixed region so it never reflows as the lazy enrichment lands.
 *
 * Reuses the shared preview-state contract + tokens + ChannelLogo/Badge/Icon/Skeleton.
 */
import { hhmm } from '../../lib/guide';
import type { Channel, Programme } from '../../lib/types';
import type { ProgramEnrich } from '../../lib/api';
import type { PreviewState } from '../../lib/previewState';
import { color, font, fontFluid, lh, radius, space } from '../tokens';
import { Icon } from '../Icon';
import { EmptyChannelsState } from '../EmptyChannelsState';
import { Skeleton } from '../Skeleton';
import { ChannelLogo } from '../ChannelLogo';
import { useT } from '../../lib/i18n';
import { hasTizenAvplay } from '../../player/createPlayer';

function fmtRuntime(m?: number | null): string | null {
  if (!m) return null;
  const h = Math.floor(m / 60), mm = m % 60;
  return h ? `${h}h ${mm}m` : `${mm}m`;
}

function nowProgress(p: Programme | undefined, nowSec: number): number {
  if (!p || p.stop_epoch <= p.start_epoch) return 0;
  return Math.max(0, Math.min(1, (nowSec - p.start_epoch) / (p.stop_epoch - p.start_epoch)));
}

export function ChannelHero({
  channel, previewState, enrich, liveNow, synthNow, schedule, nowSec, previewW, previewH, previewX = 0, onPlay, showDetail = true, fluid = false,
}: {
  channel: Channel | null;
  previewState: PreviewState;
  enrich: ProgramEnrich | null;
  liveNow?: Programme;
  synthNow: string | null;
  schedule: Programme[];
  nowSec: number;
  /** The AVPlay preview rect — top-left `[previewX, 0, previewW, previewH]` (see Tv.tsx). */
  previewW: number;
  previewH: number;
  /** Left offset of the preview rect. Always 0 on real Tizen hardware (AVPlay's video
   *  plane must stay anchored at the screen's true origin — see Tv.tsx); non-zero on
   *  web, where the whole left column shifts right to make room for the collapsed nav
   *  rail, which has no such hardware constraint. */
  previewX?: number;
  /** Retry/confirm play when the preview failed to autoplay (`showWatch` below) —
   *  mouse/touch users have no "OK" key, so the hero itself becomes clickable then;
   *  a no-op the rest of the time (normal browsing never needs this). */
  onPlay?: () => void;
  /** false on fluid/touch mobile: the rich detail panel (synopsis/meta/up-next) is
   *  dropped there to keep the video + channel list above the fold — the preview's
   *  own overlay (channel name + now-playing) is the only info shown. */
  showDetail?: boolean;
  /** True on fluid/touch mobile: the preview overlay (channel name + now-playing)
   *  uses the fluid clamp() type scale instead of the TV's fixed 10-foot font sizes
   *  (32px/28px) — on a ~390px-wide phone hero those overflow/dominate the small box. */
  fluid?: boolean;
}) {
  const t = useT();
  const playing = previewState === 'playing';
  const showWatch = previewState === 'failed' || previewState === 'skipped';

  // The now-playing program, augmented by the lazy TMDB enrichment when it's a
  // movie/series. Prefer the EPG title (exact) but take art/synopsis from enrich.
  const title = enrich?.title || liveNow?.title || synthNow || channel?.name || '';
  const synopsis = enrich?.overview || liveNow?.description || enrich?.description || null;
  const timeLabel = liveNow ? `${hhmm(liveNow.start_epoch)} – ${hhmm(liveNow.stop_epoch)}` : null;
  const progress = liveNow ? nowProgress(liveNow, nowSec) : 0;

  // Meta chips — each only when present (graceful across any source).
  const genres = enrich?.genres ?? [];
  const catchup = channel?.tv_archive
    ? (channel.tv_archive_days ? t('epg.catchupDays', { n: String(channel.tv_archive_days) }) : t('epg.catchup'))
    : null;
  const origin = [channel?.country, channel?.language ? channel.language.toUpperCase() : null]
    .filter(Boolean).join(' · ') || null;

  // Up next — the next couple of programmes after the live one.
  const upNext = schedule.filter((p) => p.start_epoch > nowSec).slice(0, 2);

  // Preview background (only when NOT showing live video): backdrop → poster-blur → monogram.
  const heroBg = !playing && enrich?.backdrop
    ? <div style={{ ...bgFill, backgroundImage: `url(${enrich.backdrop})`, opacity: 0.55 }} />
    : !playing && enrich?.poster
      ? <div style={{ ...bgFill, backgroundImage: `url(${enrich.poster})`, opacity: 0.3, filter: 'blur(28px)', transform: 'scale(1.2)' }} />
      : null;

  const loading = previewState === 'loading';

  return (
    <>
      {/* PREVIEW — the transparent video hole (top-left, origin-anchored); a cinematic
          info-hero when not playing. */}
      <div
        style={{ ...previewBox, left: previewX, width: previewW, height: previewH, cursor: showWatch && onPlay ? 'pointer' : undefined }}
        onClick={showWatch && onPlay ? onPlay : undefined}
      >
        {!playing ? (
          // INFO-HERO: art/monogram under a two-layer scrim (never over live video).
          <>
            <div className="hq-fade-in" key={channel?.tvg_id || channel?.name} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
              {heroBg || <div style={{ ...bgFill, background: 'radial-gradient(900px 620px at 24% 16%, rgba(139,92,246,0.20), #0b0b0f)' }} />}
            </div>
            <div style={scrimDown} />
            <div style={scrimLeftSoft} />
            <div style={previewOverlay}>
              {channel && (
                <div style={{ display: 'flex', alignItems: 'center', marginBottom: space.sm }}>
                  <div className={loading ? 'hq-breathe' : undefined}>
                    <ChannelLogo name={channel.name} logo={channel.logo} size={44} radiusPx={8} />
                  </div>
                  <span style={chLine(fluid)}>{channel.name}</span>
                </div>
              )}
              {(liveNow || synthNow) && (
                <div style={nowLine(fluid)}>
                  <span style={{ width: 8, height: 8, borderRadius: 999, background: color.live, marginRight: 8, flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{liveNow ? liveNow.title : synthNow}</span>
                </div>
              )}
              {showWatch && <div style={watchLine(fluid)}>{hasTizenAvplay() ? t('preview.watch') : t('live.watch')}</div>}
              {loading && (
                <div style={loadLine(fluid)}>
                  <span className="hq-breathe" style={{ width: 10, height: 10, borderRadius: 999, background: color.accent, marginRight: 8 }} />
                  {t('preview.loading')}
                </div>
              )}
            </div>
          </>
        ) : (
          // PLAYING: transparent so the video shows; only a thin channel "bug" over it.
          <>
            <div style={playScrim} />
            <div style={previewOverlay}>
              {channel && (
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  <span style={{ width: 10, height: 10, borderRadius: 999, background: color.live, marginRight: 10, flexShrink: 0 }} />
                  <span style={chLine(fluid)}>{channel.name}</span>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* DETAIL — everything we know about the show, directly below the preview. */}
      {showDetail && (
      <div style={{ ...detailBox, top: previewH, left: previewX, width: previewW }} className="hq-fade-in" key={`d-${channel?.tvg_id || channel?.name}`}>
        {channel ? (
          <>
            <div style={progTitle}>{title || '—'}</div>

            {timeLabel && (
              <div style={{ marginTop: space.sm }}>
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  <span style={{ fontSize: 20, fontWeight: font.wSemi, color: color.live, marginRight: space.md, fontVariantNumeric: 'tabular-nums' }}>{timeLabel}</span>
                  {liveNow && liveNow.start_epoch <= nowSec && nowSec < liveNow.stop_epoch && (
                    <span style={liveTag}>● {t('epg.liveNow')}</span>
                  )}
                </div>
                {progress > 0 && (
                  <div style={progTrack}>
                    <div style={{ height: '100%', width: '100%', background: color.accent, transformOrigin: 'left', transform: `scaleX(${progress})` }} />
                  </div>
                )}
              </div>
            )}

            {/* Meta chips */}
            <div style={metaRow}>
              {enrich?.rating ? <span style={{ ...chip, color: color.accentBright }}>★ {enrich.rating.toFixed(1)}</span> : null}
              {enrich?.year ? <span style={chip}>{enrich.year}</span> : null}
              {fmtRuntime(enrich?.runtime) ? <span style={chip}>{fmtRuntime(enrich?.runtime)}</span> : null}
              {enrich?.age_rating ? <span style={{ ...chip, ...ageChip }}>{enrich.age_rating}</span> : null}
              {genres.map((g) => <span key={g} style={chip}>{g}</span>)}
              {catchup ? <span style={{ ...chip, ...catchupChip }}><Icon name="retry" size={15} /> {catchup}</span> : null}
              {origin ? <span style={{ ...chip, ...originChip }}><Icon name="globe" size={15} /> {origin}</span> : null}
            </div>

            {/* Synopsis (full — never clamped away) */}
            {synopsis
              ? <p style={synopsisText}>{synopsis}</p>
              : (loading ? <div style={{ marginTop: space.lg }}><Skeleton height={20} radiusPx={6} style={{ marginBottom: 10, maxWidth: 760 }} /><Skeleton height={20} radiusPx={6} style={{ maxWidth: 560 }} /></div> : null)}

            {/* Up next */}
            {upNext.length > 0 && (
              <div style={{ marginTop: space.xl }}>
                <div style={upHead}>{t('live.upcoming')}</div>
                {upNext.map((p) => (
                  <div key={p.start_epoch} style={upRow}>
                    <span style={{ width: 62, flexShrink: 0, fontSize: 18, fontWeight: 700, color: color.textMuted, fontVariantNumeric: 'tabular-nums' }}>{hhmm(p.start_epoch)}</span>
                    <span style={{ flex: 1, minWidth: 0, fontSize: 20, color: color.textSec, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title}</span>
                  </div>
                ))}
              </div>
            )}

            {/* No-EPG floor: a one-line channel description so it reads intentional. */}
            {!synopsis && !upNext.length && enrich?.description && !loading && (
              <p style={{ ...synopsisText, color: color.textSec }}>{enrich.description}</p>
            )}
          </>
        ) : (
          <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}><EmptyChannelsState label={t('home.empty')} size="compact" /></div>
        )}
      </div>
      )}
    </>
  );
}

const bgFill: React.CSSProperties = {
  position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
  backgroundSize: 'cover', backgroundPosition: 'center 20%',
};
const previewBox: React.CSSProperties = {
  position: 'absolute', top: 0, left: 0,
  overflow: 'hidden', background: 'transparent',
};
// Bottom scrim only where the overlay text sits (keeps the picture clean up top).
const scrimDown: React.CSSProperties = {
  position: 'absolute', left: 0, right: 0, bottom: 0, height: '62%',
  background: 'linear-gradient(to top, rgba(9,9,11,0.92) 6%, rgba(9,9,11,0.35) 55%, transparent)',
};
const scrimLeftSoft: React.CSSProperties = {
  position: 'absolute', top: 0, bottom: 0, left: 0, width: '55%',
  background: 'linear-gradient(to right, rgba(9,9,11,0.55), transparent)',
};
// Thin bottom scrim behind the channel "bug" while the live video plays — keeps the
// name legible without darkening the picture the way the info-hero scrim does.
const playScrim: React.CSSProperties = {
  position: 'absolute', left: 0, right: 0, bottom: 0, height: '28%',
  background: 'linear-gradient(to top, rgba(0,0,0,0.7), transparent)',
};
const previewOverlay: React.CSSProperties = {
  position: 'absolute', left: space.xl, right: space.xl, bottom: space.lg,
};
// Fluid variants use the clamp() type scale — the TV's fixed 32/28/24px overlay
// text (tuned for a 10-foot canvas) would dominate/overflow a ~390px phone hero.
function chLine(fluid: boolean): React.CSSProperties {
  return {
    fontSize: fluid ? fontFluid.title : font.title, fontWeight: font.wBold, color: '#fff', marginLeft: space.md,
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textShadow: '0 2px 16px rgba(0,0,0,0.6)',
  };
}
function nowLine(fluid: boolean): React.CSSProperties {
  return {
    display: 'flex', alignItems: 'center', fontSize: fluid ? fontFluid.body : font.body, fontWeight: font.wMed, color: '#fff',
    maxWidth: '90%', textShadow: '0 1px 10px rgba(0,0,0,0.6)',
  };
}
function watchLine(fluid: boolean): React.CSSProperties {
  return { fontSize: fluid ? fontFluid.body : font.body, fontWeight: font.wBold, color: color.accentBright, marginTop: space.sm };
}
function loadLine(fluid: boolean): React.CSSProperties {
  return { display: 'flex', alignItems: 'center', fontSize: fluid ? fontFluid.label : font.label, fontWeight: font.wSemi, color: color.textSec, marginTop: space.sm };
}

const detailBox: React.CSSProperties = {
  position: 'absolute', left: 0, bottom: 72,
  padding: `${space.lg}px ${space.xl}px 0`,
  overflow: 'hidden',
  // Explicit opaque fill — needed because html.tv-playing/#root/.hq-stage all go
  // `background: transparent !important` while a preview or full player is mounted
  // (so the video hole behind them can show through — see global.css). That
  // cascade doesn't stop at previewBox (the ONE spot that should stay see-through);
  // this DETAIL region is a plain sibling below the video with no video of its own,
  // so without its own solid background it silently inherited raw browser white
  // instead of the app's dark theme the moment a preview started.
  background: color.bg,
};
const progTitle: React.CSSProperties = {
  fontSize: font.h3, fontWeight: font.wBold, color: '#fff', lineHeight: lh.tight,
  overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as const,
};
const liveTag: React.CSSProperties = { fontSize: 15, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase', color: color.live };
const progTrack: React.CSSProperties = { height: 4, background: 'rgba(255,255,255,0.14)', borderRadius: 2, marginTop: 8, maxWidth: 520, overflow: 'hidden' };
const metaRow: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', marginTop: space.lg };
const chip: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', marginRight: space.sm, marginBottom: space.sm,
  padding: '3px 12px', borderRadius: radius.pill, fontSize: 18, fontWeight: font.wMed,
  color: color.text, background: color.surfaceHi, whiteSpace: 'nowrap',
};
const ageChip: React.CSSProperties = { border: `1px solid ${color.borderHi}`, background: 'transparent', color: color.textSec };
const catchupChip: React.CSSProperties = { color: color.accentBright, background: 'rgba(139,92,246,0.12)' };
const originChip: React.CSSProperties = { color: color.textSec };
const synopsisText: React.CSSProperties = {
  fontSize: font.body, fontWeight: font.wMed, lineHeight: lh.normal, color: '#fff', margin: `${space.md}px 0 0`,
  maxWidth: 900, display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical' as const, overflow: 'hidden',
};
const upHead: React.CSSProperties = {
  fontSize: 15, fontWeight: 700, letterSpacing: 1.2, textTransform: 'uppercase', color: color.textMuted, marginBottom: space.sm,
};
const upRow: React.CSSProperties = { display: 'flex', alignItems: 'center', padding: `${space.xs}px 0` };
