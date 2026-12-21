/**
 * ChannelResultRow — one "Canais" search result. Deliberately a ROW (logo +
 * name), not a poster/logo TILE like Filmes/Séries — this is exactly what the
 * live-TV channel list itself looks like (`ChannelList.tsx`'s `Row`), so a
 * channel found via search reads as "the same list, filtered", not a
 * completely different kind of result. Search doesn't load per-channel EPG
 * (unlike the live TV screen), so there's no real "on now" title here — the
 * dot + `liveLabel` fallback text mirrors exactly what `ChannelList.tsx`
 * already shows for a channel with no EPG data for its current slot.
 *
 * FIXED-WIDTH CARD (not full-bleed), same reasoning as `ProgramResultRow`:
 * the outer box has an explicit width so it wraps in SearchScreen's flex-wrap
 * grid — a full-bleed column would waste most of a wide/desktop screen.
 */
import { memo } from 'react';
import type { Channel } from '../../lib/types';
import { color, radius, space } from '../tokens';
import { FocusButton } from '../FocusButton';
import { ChannelLogo } from '../ChannelLogo';

export const CARD_W = 420;
export const ROW_H = 76;

export const ChannelResultRow = memo(function ChannelResultRow({
  channel, liveLabel, focusKey, scrollOnFocus, width, onFocus, onEnter,
}: {
  channel: Channel;
  liveLabel: string;
  focusKey: string;
  scrollOnFocus?: boolean;
  /** Optional width override — a fluid/phone results grid needs this far
   *  narrower than the TV's fixed CARD_W. */
  width?: number;
  onFocus?: () => void;
  onEnter: () => void;
}) {
  return (
    <FocusButton focusKey={focusKey} variant="row" radiusPx={radius.md} scrollOnFocus={scrollOnFocus} onFocus={onFocus} onEnter={onEnter}>
      <div style={{ ...rowBox, width: width ?? CARD_W }}>
        <div style={logoBox}>
          <ChannelLogo name={channel.name} logo={channel.logo} size={40} radiusPx={8} />
        </div>
        <div style={{ flex: 1, minWidth: 0, marginLeft: space.md }}>
          <div style={titleLine}>{channel.name}</div>
          <div style={{ display: 'flex', alignItems: 'center', marginTop: 3, minWidth: 0 }}>
            <span style={{ ...dot, background: color.live }} />
            <span style={metaText}>{liveLabel}</span>
          </div>
        </div>
      </div>
    </FocusButton>
  );
}, (a, b) =>
  a.channel === b.channel && a.focusKey === b.focusKey
  && a.scrollOnFocus === b.scrollOnFocus && a.width === b.width && a.liveLabel === b.liveLabel,
);

const rowBox: React.CSSProperties = {
  height: ROW_H, display: 'flex', alignItems: 'center', padding: `0 ${space.md}px`,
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
const dot: React.CSSProperties = { width: 6, height: 6, borderRadius: 999, marginRight: 7, flexShrink: 0 };
