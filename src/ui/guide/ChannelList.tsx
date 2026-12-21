/**
 * ChannelList — the spine of the IPTV "TV" page: a vertical, windowed list of
 * channels (the proven pattern in TiviMate / OTT Navigator / IPTV Smarters). Each
 * row shows the channel + what's on NOW (+ a progress bar) and a ★ when favourited.
 * Focusing a row drives the windowed preview + the now/next panel; OK watches it
 * full-screen. Only rows near focus mount (the weak panel can't hold 2000 rows).
 *
 * SCROLL: a REAL native `overflow-y: auto` container, not custom JS wheel/touch
 * handling. Native scroll runs on the browser's COMPOSITOR thread — it stays
 * buttery smooth even while the main thread is busy (e.g. hls.js tearing down
 * and rebuilding the preview player on every channel switch), which is exactly
 * what no amount of clever JS wheel-accumulator tuning could ever guarantee (5
 * rounds of that approach all still glitched under main-thread jank). Rows are
 * virtualized from the container's REAL `scrollTop` (read via a passive,
 * rAF-throttled `onScroll`), not from `focusedRow` — so free mouse/trackpad
 * scrolling never touches React state on every pixel. Only once scrolling
 * SETTLES (SETTLE_MS after the last scroll event) do we report the centred row
 * up via `onFocusRow`, driving the preview/EPG exactly like resting on a row
 * used to. Keyboard/remote nav is unaffected (Norigin still calls `onFocus` on
 * the newly focused row instantly); when THAT is what changed `focusedRow` (not
 * our own scroll-settle), we imperatively `scrollTo({behavior:'smooth'})` to
 * bring it into view — the one remaining "scripted" scroll, matching every
 * other screen in the app.
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { Channel, Programme } from '../../lib/types';
import { nowNextLater } from '../../lib/guide';
import { color, radius, space } from '../tokens';
import { FocusButton } from '../FocusButton';
import { Icon } from '../Icon';
import { ChannelLogo } from '../ChannelLogo';
import { usePlayFailure } from '../../lib/playFailures';
import { channelKeyOf } from '../../lib/favorites';
import { isPointerDriven } from '../../lib/inputMode';

const ROW_H = 76;
const ROW_GAP = 6;
const ROW_TOTAL = ROW_H + ROW_GAP;
const WIN = 8;
const KEEP_TOP = 3;
// How long to wait, after the user stops scrolling, before treating the
// centred row as "rested on" (reports it via onFocusRow → preview/EPG). Short
// enough to feel responsive, long enough that a fast scroll-by doesn't spam
// focus changes for rows merely passed through — mirrors how KEEP_TOP worked
// before, just driven by real scroll position instead of notch-count.
const SETTLE_MS = 120;

export function ChannelList({
  channels, epg, nowSec, isFav, focusedRow, focusPrefix, liveLabel, onFocusRow, onPlay, onToggleFav,
}: {
  channels: Channel[];
  epg: Map<string, Programme[]>;
  nowSec: number;
  isFav: (c: Channel) => boolean;
  focusedRow: number;
  focusPrefix: string;
  liveLabel: string;
  onFocusRow: (index: number, c: Channel) => void;
  onPlay: (c: Channel) => void;
  /** Touch-only affordance: makes each row's ★ a real tap target that adds/
   *  removes THAT channel from favourites, instead of merely showing whether
   *  it's already one. Omitted on desktop/TV (Tv.tsx's non-FLUID branch passes
   *  nothing here) — that path keeps its own top favourite button + remote
   *  RED-key shortcut, which reference a "currently focused" channel concept
   *  touch has no equivalent of. See Tv.tsx's FLUID branch for the rationale. */
  onToggleFav?: (c: Channel) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(() => Math.max(0, focusedRow - KEEP_TOP) * ROW_TOTAL);
  const rafRef = useRef<number | null>(null);
  const settleRef = useRef<number | null>(null);
  // The row WE most recently reported via onFocusRow from a scroll settle —
  // lets the sync-effect below tell "focusedRow changed because we just
  // reported it" (already scrolled there, no-op) apart from "focusedRow
  // changed because keyboard/remote nav moved elsewhere" (needs scrollTo).
  const lastReportedRow = useRef(focusedRow);

  // Mount only: physically seat the real DOM scrollTop at the initial row
  // (e.g. a restored channel deep in the list) — the `scrollTop` state above
  // only drives which rows render, it doesn't move the actual scrollable div.
  useEffect(() => {
    const el = containerRef.current;
    if (el) el.scrollTop = Math.max(0, focusedRow - KEEP_TOP) * ROW_TOTAL;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const anchorRow = Math.max(0, Math.min(channels.length - 1, Math.round(scrollTop / ROW_TOTAL) + KEEP_TOP));
  const start = Math.max(0, anchorRow - WIN);
  const end = Math.min(channels.length, anchorRow + WIN + 1);

  const onScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    // Window recompute: cheap, but still rAF-throttled so a flick doesn't
    // queue more than one state update per frame.
    if (rafRef.current == null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const cur = containerRef.current;
        if (cur) setScrollTop(cur.scrollTop);
      });
    }
    // Focus/preview commit: only once scrolling rests.
    if (settleRef.current != null) clearTimeout(settleRef.current);
    settleRef.current = window.setTimeout(() => {
      settleRef.current = null;
      const cur = containerRef.current;
      if (!cur) return;
      const row = Math.max(0, Math.min(channels.length - 1, Math.round(cur.scrollTop / ROW_TOTAL) + KEEP_TOP));
      if (row !== lastReportedRow.current) {
        lastReportedRow.current = row;
        onFocusRow(row, channels[row]);
      }
    }, SETTLE_MS);
  };

  useEffect(() => () => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    if (settleRef.current != null) clearTimeout(settleRef.current);
  }, []);

  // Keyboard/remote-driven focus change (or a category reset to row 0) → the
  // container itself must catch up. Skip when `focusedRow` just mirrors what
  // WE reported a moment ago from a scroll settle (native scroll already put
  // it there — calling scrollTo again would just fight/re-trigger scroll), AND
  // skip whenever the CURRENT input is pointer-driven — belt-and-suspenders
  // against `focusedRow`'s upstream anchor (Tv.tsx's `scrollAnchorRow`) lagging
  // a beat behind our own settle report (e.g. a stray mouse move during the
  // settle window): we must NEVER programmatically scroll while the user might
  // still be mid-scroll themselves, or we'd yank the list backwards under them.
  useEffect(() => {
    if (lastReportedRow.current === focusedRow) return;
    lastReportedRow.current = focusedRow;
    if (isPointerDriven()) return;
    const el = containerRef.current;
    if (!el) return;
    const targetTop = Math.max(0, focusedRow - KEEP_TOP) * ROW_TOTAL;
    el.scrollTo({ top: targetTop, behavior: 'smooth' });
  }, [focusedRow]);

  const rows = useMemo(() => channels.slice(start, end), [channels, start, end]);

  return (
    <div
      ref={containerRef}
      onScroll={onScroll}
      style={{ height: '100%', overflowY: 'auto', overflowX: 'hidden', scrollSnapType: 'y proximity', overflowAnchor: 'none' }}
    >
      <div style={{ height: start * ROW_TOTAL }} />
      {rows.map((c, idx) => {
        const i = start + idx;
        const now = c.tvg_id ? nowNextLater(epg.get(c.tvg_id) ?? [], nowSec).now : undefined;
        return (
          <Row key={(c.tvg_id || c.name) + i} channel={c} now={now} nowSec={nowSec}
            fav={isFav(c)} liveLabel={liveLabel} focusKey={`${focusPrefix}-${i}`}
            onFocus={() => onFocusRow(i, c)} onEnter={() => onPlay(c)}
            onToggleFav={onToggleFav ? () => onToggleFav(c) : undefined} />
        );
      })}
      <div style={{ height: (channels.length - end) * ROW_TOTAL }} />
    </div>
  );
}

const Row = memo(function Row({ channel, now, nowSec, fav, liveLabel, focusKey, onFocus, onEnter, onToggleFav }: {
  channel: Channel; now?: Programme; nowSec: number; fav: boolean; liveLabel: string;
  focusKey: string; onFocus: () => void; onEnter: () => void; onToggleFav?: () => void;
}) {
  const prog = now && now.stop_epoch > now.start_epoch
    ? Math.max(0, Math.min(1, (nowSec - now.start_epoch) / (now.stop_epoch - now.start_epoch))) : 0;
  // Device-local "last attempt failed" mark (self-clearing) — informational only.
  const failed = usePlayFailure(channel.source_id || '', channelKeyOf(channel));
  const live = !!now;
  return (
    <div style={{ height: ROW_H, marginBottom: ROW_GAP, scrollSnapAlign: 'start' }}>
      <FocusButton focusKey={focusKey} variant="row" radiusPx={radius.md} onFocus={onFocus} onEnter={onEnter}>
        <div style={{
          height: ROW_H, display: 'flex', alignItems: 'center', padding: `0 ${space.md}px`,
          borderRadius: radius.md, background: color.surface,
        }}>
          <div style={logoBox}>
            <ChannelLogo name={channel.name} logo={channel.logo} size={40} radiusPx={8} />
          </div>
          <div style={{ flex: 1, minWidth: 0, marginLeft: space.md }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <span style={{ fontSize: 22, fontWeight: 600, color: color.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{channel.name}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', marginTop: 3 }}>
              <span style={{ width: 6, height: 6, borderRadius: 999, background: color.live, marginRight: 7, flexShrink: 0 }} />
              <span style={{ fontSize: 17, color: color.textSec, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{live ? now!.title : liveLabel}</span>
            </div>
            {now && (
              <div style={{ height: 3, background: 'rgba(255,255,255,0.14)', borderRadius: 2, marginTop: 5, overflow: 'hidden', maxWidth: 360 }}>
                <div style={{ height: '100%', width: '100%', background: color.accent, transformOrigin: 'left', transform: `scaleX(${prog})` }} />
              </div>
            )}
          </div>
          {/* Right affordance cluster — each only when true. Small, muted, consistent. */}
          <div style={{ display: 'flex', alignItems: 'center', marginLeft: space.sm, flexShrink: 0 }}>
            {failed && (
              <span aria-hidden style={{ width: 20, height: 20, borderRadius: 999, display: 'grid', placeItems: 'center', background: 'rgba(245,158,11,0.5)', color: '#fff', fontSize: 14, fontWeight: 800, lineHeight: 1, marginLeft: 6 }}>!</span>
            )}
            {channel.tv_archive && <span style={{ color: color.textMuted, marginLeft: 8 }}><Icon name="retry" size={16} /></span>}
            {/* On touch (onToggleFav given — see ChannelList's own doc comment), the
                ★ becomes a REAL tap target: the direct, in-content way apps like
                Spotify/Apple Music let you favourite a row without leaving the list,
                rather than requiring you to start playback first. `stopPropagation`
                keeps a tap here from ALSO bubbling into the row's own onClick (which
                would start playing the channel — FocusButton's outer div binds
                onClick=onEnter). On desktop/TV (no onToggleFav) it's unchanged: a
                plain, non-interactive indicator shown only when already a favourite. */}
            {onToggleFav ? (
              <button
                type="button"
                aria-label={fav ? 'Remove from favorites' : 'Add to favorites'}
                onClick={(e) => { e.stopPropagation(); onToggleFav(); }}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  width: 36, height: 36, marginLeft: 4, marginRight: -6, flexShrink: 0,
                  background: 'none', border: 'none', color: fav ? color.warn : color.textMuted,
                  WebkitTapHighlightColor: 'transparent', cursor: 'pointer',
                }}
              >
                <Icon name={fav ? 'starFilled' : 'star'} size={20} />
              </button>
            ) : (
              fav && <span style={{ color: color.warn, marginLeft: 8 }}><Icon name="starFilled" size={18} /></span>
            )}
          </div>
        </div>
      </FocusButton>
    </div>
  );
}, (a, b) => a.channel === b.channel && a.now === b.now && a.fav === b.fav && a.focusKey === b.focusKey);

const logoBox: React.CSSProperties = {
  width: 66, height: 44, borderRadius: 8, background: color.bgRaise, display: 'grid', placeItems: 'center', flexShrink: 0, overflow: 'hidden',
};
