/**
 * ProgramResultRow — one "Programação" search result: a programme airing on
 * one of the user's channels, found by matching its TITLE (not the channel's
 * name — that's the separate "Canais" group). The INTERNAL layout is
 * deliberately NOT a poster/logo tile like the Channels/Movies/Series groups:
 * those answer "which thing do I want", this answers "when/where is it on" —
 * so the PROGRAMME TITLE leads (it's what matched the query), with the
 * channel + time as context below, exactly the inverse emphasis of a normal
 * channel row (see ChannelList.tsx's `Row`, which leads with the channel
 * name). Confirming always tunes the channel — a programme isn't
 * independently playable, it's "what's on channel X", so jumping to X
 * (live-now) or (upcoming, so at least arriving already on the right
 * channel) is the only sensible action.
 *
 * FIXED-WIDTH CARD (not full-bleed): even though the internal content reads
 * as a "row" (logo + text, not a big poster), the outer box has a fixed
 * width so it wraps in the SAME flex-wrap grid as Canais/Filmes/Séries
 * (`SearchScreen.tsx`'s `grid`/`cell`) instead of stacking as one full-width
 * column. A single-column list wastes most of a wide/desktop screen — the
 * exact complaint that led to this change (see plan.md). Wrapping into 2-5
 * columns depending on available width keeps the "row" reading (unlike a
 * poster) while using space as efficiently as the other three sections.
 */
import { memo } from 'react';
import type { Channel, Programme } from '../../lib/types';
import { hhmm } from '../../lib/guide';
import { color, radius, space } from '../tokens';
import { FocusButton } from '../FocusButton';
import { ChannelLogo } from '../ChannelLogo';
import { useT } from '../../lib/i18n';

export const ProgramResultRow = memo(function ProgramResultRow({
  programme, channel, nowSec, focusKey, scrollOnFocus, width, onFocus, onEnter,
}: {
  programme: Programme;
  /** null when the channel it airs on didn't come back in this source's channel
   *  list (rare — a dropped/renamed channel between the EPG blob and the live
   *  channel list); the row still renders with a generic fallback so a stale
   *  match never looks like a crash. */
  channel: Channel | null;
  nowSec: number;
  focusKey: string;
  scrollOnFocus?: boolean;
  /** Optional width override (defaults to CARD_W=420) — a fluid/phone results
   *  grid needs this far narrower than the TV's fixed 420px, which is wider
   *  than most phone viewports outright (a genuine overflow, not just dense). */
  width?: number;
  onFocus?: () => void;
  onEnter: () => void;
}) {
  const t = useT();
  const live = programme.start_epoch <= nowSec && nowSec < programme.stop_epoch;
  const prog = live && programme.stop_epoch > programme.start_epoch
    ? Math.max(0, Math.min(1, (nowSec - programme.start_epoch) / (programme.stop_epoch - programme.start_epoch)))
    : 0;

  // "às 20:00" today, "amanhã, às 08:00" if the start falls on a different
  // calendar day (the only other case possible inside a ≤24h search window).
  const startDate = new Date(programme.start_epoch * 1000);
  const nowDate = new Date(nowSec * 1000);
  const sameDay = startDate.getFullYear() === nowDate.getFullYear()
    && startDate.getMonth() === nowDate.getMonth() && startDate.getDate() === nowDate.getDate();
  const whenLabel = live
    ? `${hhmm(programme.start_epoch)} – ${hhmm(programme.stop_epoch)}`
    : t(sameDay ? 'search.at' : 'search.atTomorrow', { time: hhmm(programme.start_epoch) });

  return (
    <FocusButton focusKey={focusKey} variant="row" radiusPx={radius.md} scrollOnFocus={scrollOnFocus} onFocus={onFocus} onEnter={onEnter}>
      <div style={{ ...rowBox, width: width ?? CARD_W }}>
        <div style={logoBox}>
          <ChannelLogo name={channel?.name || ''} logo={channel?.logo} size={40} radiusPx={8} />
        </div>
        <div style={{ flex: 1, minWidth: 0, marginLeft: space.md }}>
          <div style={titleLine}>{programme.title}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 3, minWidth: 0 }}>
            {live && <span style={liveDot} />}
            {live && <span style={liveBadge}>{t('epg.liveNow')}</span>}
            <span style={metaText}>{channel?.name}</span>
            <span style={{ ...metaText, color: color.textMuted, flexShrink: 0 }}>· {whenLabel}</span>
          </div>
          {live && (
            <div style={{ height: 3, background: 'rgba(255,255,255,0.14)', borderRadius: 2, marginTop: 5, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: '100%', background: color.accent, transformOrigin: 'left', transform: `scaleX(${prog})` }} />
            </div>
          )}
        </div>
      </div>
    </FocusButton>
  );
}, (a, b) =>
  a.programme === b.programme && a.channel === b.channel && a.focusKey === b.focusKey
  && a.scrollOnFocus === b.scrollOnFocus && a.width === b.width,
);

// Fixed width (not full-bleed) — see the file doc comment: this makes the card
// wrap in SearchScreen's flex-wrap grid alongside Canais/Filmes/Séries instead
// of stacking as one full-width column, so wide/desktop screens fill with
// several columns of results instead of wasting space either side of a
// narrow list.
export const CARD_W = 420;
export const ROW_H = 76;
const rowBox: React.CSSProperties = {
  width: CARD_W, height: ROW_H, display: 'flex', alignItems: 'center', padding: `0 ${space.md}px`,
  borderRadius: radius.md, background: color.surface,
};
const logoBox: React.CSSProperties = {
  width: 66, height: 44, borderRadius: 8, background: color.bgRaise, display: 'grid', placeItems: 'center', flexShrink: 0, overflow: 'hidden',
};
const titleLine: React.CSSProperties = {
  fontSize: 22, fontWeight: 600, color: color.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};
const metaText: React.CSSProperties = {
  fontSize: 17, color: color.textSec, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0,
};
const liveDot: React.CSSProperties = { width: 6, height: 6, borderRadius: 999, background: color.live, flexShrink: 0 };
const liveBadge: React.CSSProperties = {
  fontSize: 14, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase', color: color.live, flexShrink: 0,
};
