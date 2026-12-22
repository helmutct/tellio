/**
 * GuideRow — ONE channel's line in the time-grid: a sticky channel cell on the
 * left, then a horizontally-scrolled track of programme blocks laid out
 * proportionally (width ∝ duration) on a time scale shared by every row, so the
 * columns stay time-aligned across channels (`scrollX` is owned by the screen and
 * identical for all rows). A channel with no EPG renders a single full-width
 * "live" block — the grid doubles as a channel browser when the guide is sparse.
 *
 * Focus is the proven FocusButton model (each block is focusable): Up/Down moves
 * between channels (spatial-nav lands on the time-aligned block), Left/Right walks
 * a channel's programmes. ⚠️ Nenhum bloco é `edge`: o guia cobre a tela inteira, por
 * cima do menu lateral, e o ◀ da primeira coluna mandava o foco para esse menu
 * escondido — o foco sumia da tela. O Voltar é que fecha o guia.
 */
import { memo } from 'react';
import type { Channel, Programme } from '../../lib/types';
import { GUIDE, pxForSec, slotOf, isReplayable, hhmm, type Slot } from '../../lib/guide';
import { color, radius, space } from '../tokens';
import { FocusButton } from '../FocusButton';
import { Icon } from '../Icon';

export const CH_CELL_W = 188;

interface Props {
  channel: Channel;
  programmes: Programme[];
  winStart: number;
  nowSec: number;
  scrollX: number;
  focusPrefix: string;            // e.g. `g3` → cells `g3-0`, `g3-live`
  loaded: boolean;                // EPG window fetched for this channel yet?
  liveLabel: string;
  onCellFocus: (startSec: number, prog?: Programme) => void;
  onTune: () => void;
  onRemind: (p: Programme) => void;
  onCatchup: (p: Programme) => void;
}

export const GuideRow = memo(function GuideRow({
  channel, programmes, winStart, nowSec, scrollX, focusPrefix, loaded, liveLabel,
  onCellFocus, onTune, onRemind, onCatchup,
}: Props) {
  return (
    <div style={row}>
      {/* Sticky channel identity (stays put while the track scrolls under it). */}
      <div style={chCell}>
        {channel.logo
          ? <img src={channel.logo} alt="" loading="lazy" style={{ maxHeight: 40, maxWidth: 96, objectFit: 'contain' }} />
          : <span style={{ color: color.textMuted }}><Icon name="tv" size={26} /></span>}
        <span style={chName}>{channel.name}</span>
      </div>

      {/* Programme track — clipped; translated by the shared scrollX. */}
      <div style={track}>
        <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, transform: `translateX(${-scrollX}px)`, willChange: 'transform' }}>
          {programmes.length === 0 ? (
            // No guide for this channel → one tunable "live" block spanning the view.
            <ProgrammeBlock focusKey={`${focusPrefix}-live`} left={0} width={LIVE_W}
              title={loaded ? liveLabel : '…'} time="" slot="now"
              onFocus={() => onCellFocus(nowSec)} onEnter={onTune} />
          ) : (
            programmes.map((p, i) => {
              const slot = slotOf(p, nowSec);
              const left = pxForSec(p.start_epoch - winStart);
              // Some IPTV providers' EPG feeds carry OVERLAPPING entries for the
              // same channel (a coarse "block" plus a finer breakdown covering the
              // same window, or plain duplicate/dirty data) — sorted by start_epoch
              // ascending, but not guaranteed non-overlapping. Rendering each
              // block's full nominal duration then let a later (visually on-top)
              // block paint right over an earlier one's title, making both
              // illegible. Cap the width to the gap before the NEXT programme's
              // start so blocks in this row can never visually collide, no matter
              // what the upstream schedule data looks like.
              const next = programmes[i + 1];
              const rawWidth = Math.max(MIN_BLOCK_W, pxForSec(p.stop_epoch - p.start_epoch));
              const width = next ? Math.min(rawWidth, pxForSec(next.start_epoch - p.start_epoch)) : rawWidth;
              const act = slot === 'now' ? onTune
                : slot === 'future' ? () => onRemind(p)
                : isReplayable(channel, p, nowSec) ? () => onCatchup(p) : onTune;
              return (
                <ProgrammeBlock key={`${p.start_epoch}-${i}`} focusKey={`${focusPrefix}-${i}`}
                  left={left} width={width} title={p.title} time={hhmm(p.start_epoch)} slot={slot}
                  progress={slot === 'now' ? prog01(p, nowSec) : 0}
                  onFocus={() => onCellFocus(p.start_epoch, p)} onEnter={act} />
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}, (a, b) =>
  a.channel === b.channel && a.programmes === b.programmes && a.scrollX === b.scrollX
  && a.loaded === b.loaded && a.nowSec === b.nowSec && a.winStart === b.winStart,
);

function ProgrammeBlock({ focusKey, edge, left, width, title, time, slot, progress = 0, onFocus, onEnter }: {
  focusKey: string; edge?: boolean; left: number; width: number; title: string; time: string;
  slot: Slot; progress?: number; onFocus: () => void; onEnter: () => void;
}) {
  return (
    <div style={{ position: 'absolute', top: 0, left, width, height: GUIDE.rowH, padding: '0 3px' }}>
      <FocusButton focusKey={focusKey} variant="card" radiusPx={radius.md} edge={edge} onFocus={onFocus} onEnter={onEnter}>
        <div style={{
          height: GUIDE.rowH - 6, borderRadius: radius.md, padding: `0 ${space.md}px`,
          display: 'flex', flexDirection: 'column', justifyContent: 'center', overflow: 'hidden',
          background: slot === 'past' ? color.bgRaise : color.surfaceHi,
          opacity: slot === 'past' ? 0.55 : 1,
          border: `1px solid ${slot === 'now' ? color.accent : 'transparent'}`,
        }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            {slot === 'now' && <span style={{ width: 7, height: 7, borderRadius: 999, background: color.live, marginRight: 8, flexShrink: 0 }} />}
            {time && <span style={{ fontSize: 17, color: color.textMuted, marginRight: 10, flexShrink: 0 }}>{time}</span>}
            <span style={{ fontSize: 21, color: color.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
          </div>
          {slot === 'now' && progress > 0 && (
            <div style={{ height: 3, background: 'rgba(255,255,255,0.16)', borderRadius: 2, marginTop: 6, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: '100%', background: color.accent, transformOrigin: 'left', transform: `scaleX(${progress})` }} />
            </div>
          )}
        </div>
      </FocusButton>
    </div>
  );
}

function prog01(p: Programme, nowSec: number): number {
  if (p.stop_epoch <= p.start_epoch) return 0;
  return Math.max(0, Math.min(1, (nowSec - p.start_epoch) / (p.stop_epoch - p.start_epoch)));
}

const MIN_BLOCK_W = 120;
const LIVE_W = 520;

const row: React.CSSProperties = {
  position: 'relative', height: GUIDE.rowH, marginBottom: GUIDE.rowGap,
};
const chCell: React.CSSProperties = {
  position: 'absolute', top: 0, left: 0, width: CH_CELL_W, height: GUIDE.rowH, zIndex: 2,
  display: 'flex', flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center',
  padding: `0 ${space.lg}px`, background: color.bg, borderRight: `1px solid ${color.border}`,
};
const chName: React.CSSProperties = {
  fontSize: 18, color: color.textSec, marginTop: 4, maxWidth: CH_CELL_W - 32,
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};
const track: React.CSSProperties = {
  position: 'absolute', top: 0, left: CH_CELL_W, right: 0, height: GUIDE.rowH, overflow: 'hidden',
};
