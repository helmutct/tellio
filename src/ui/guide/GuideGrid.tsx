/**
 * GuideGrid — the full EPG time-grid (channels × time), the *secondary* "Guide"
 * view opened on demand (GREEN) from the TV page. No windowed preview here — it's
 * the dense schedule: scroll time with Left/Right (columns stay time-aligned via a
 * shared scrollX), channels with Up/Down; OK tunes the now block, Remind on future,
 * Catch-up replay on past. Rows windowed for the weak panel. One bulk EPG call per
 * visible window. Reuses ui/guide/GuideRow + lib/guide.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { fetchEpgBulk } from '../../lib/api';
import { addReminder, removeReminder, isReminded } from '../../lib/reminders';
import { rowTotal, pxForSec, guideWindow, axisTicks, hhmm } from '../../lib/guide';
import { useAgora } from '../../lib/useAgora';
import type { Channel, Programme } from '../../lib/types';
import { color, font, fontFluid, motion, radius, space } from '../tokens';
import { GuideRow, CH_CELL_W } from './GuideRow';
import { FocusButton } from '../FocusButton';
import { Icon } from '../Icon';
import { EmptyChannelsState } from '../EmptyChannelsState';
import { isPointerDriven } from '../../lib/inputMode';
import { useKeyboardAnchor } from '../../lib/useKeyboardAnchor';
import { useWheelSteps } from '../../lib/useWheelSteps';
import { isTouchMobile } from '../../webShell/deviceClass';

const FLUID = isTouchMobile();
// Side margins: the TV's 40px overscan-safe gutter eats 80px off a ~390px phone
// width for no reason (no overscan risk on a real device screen) — tighter on touch.
const SIDE_M = FLUID ? space.md : space.x5;
const VWIN = 6;
const KEEP_TOP = 2;
const SCROLL_LEAD_PX = 140;

export function GuideGrid({ channels, sourceId, title, emptyLabel, liveLabel, initialRow = 0, onPlay, onCatchup, onClose }: {
  channels: Channel[];
  sourceId?: string;
  title: string;
  emptyLabel: string;
  liveLabel: string;
  /** Row to open focused on — the channel the user was viewing, so GREEN reads as
   *  "this channel's guide" rather than always dumping them at the top. */
  initialRow?: number;
  onPlay: (c: Channel) => void;
  onCatchup: (c: Channel, p: Programme) => void;
  /** Explicit close (the ✕ button below). Remote/keyboard Back already exits via
   *  the app's back-guard ladder, but that key doesn't exist on touch at all —
   *  without a real on-screen affordance, a phone user opening the guide had NO
   *  way out of it whatsoever. Wired to the SAME close path as Back so behaviour
   *  (restoring the channel-list focus, etc.) never diverges between the two. */
  onClose: () => void;
}) {
  const nowSec = useAgora();
  // A janela fica onde abriu: se andasse, os programas mudariam de lugar sob o foco.
  const [win] = useState(() => guideWindow(nowSec));
  const [focusedRow, setFocusedRow] = useState(() => Math.max(0, initialRow));
  const [scrollX, setScrollX] = useState(() => Math.max(0, pxForSec(nowSec - win.start) - SCROLL_LEAD_PX));
  const [epg, setEpg] = useState<Map<string, Programme[]>>(new Map());

  // Anchor the vertical slide to keyboard/remote/wheel-driven focus only —
  // see lib/useKeyboardAnchor.ts. `focusedRow` itself stays live on hover
  // (drives the header's channel name below), only the SCROLL follows it
  // conditionally.
  const scrollAnchorRow = useKeyboardAnchor(focusedRow);
  const start = Math.max(0, scrollAnchorRow - VWIN);
  const end = Math.min(channels.length, scrollAnchorRow + VWIN + 1);
  const scrollRow = Math.max(0, scrollAnchorRow - KEEP_TOP);

  useEffect(() => {
    const ids = channels.slice(start, end).map((c) => c.tvg_id).filter(Boolean) as string[];
    const need = ids.filter((id) => !epg.has(id));
    if (!sourceId || !need.length) return;
    void fetchEpgBulk(sourceId, need, win.start, win.end, (m) => {
      setEpg((prev) => { const next = new Map(prev); m.forEach((v, k) => next.set(k, v)); return next; });
    });
  }, [channels, start, end, sourceId, win.start, win.end]); // eslint-disable-line react-hooks/exhaustive-deps

  // Boot focus: land on the INITIAL channel's row, at its NOW programme, once that
  // row's EPG is in (so "this channel's guide" opens where it's useful, not at the
  // earliest past cell). Falls back to the single "live" block for a no-EPG channel.
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current || !channels.length) return;
    const row = Math.min(Math.max(0, initialRow), channels.length - 1);
    const ch = channels[row];
    const progs = ch?.tvg_id ? epg.get(ch.tvg_id) : undefined;
    if (ch?.tvg_id && progs === undefined) return; // this row's EPG not fetched yet → wait
    booted.current = true;
    let key = `gg${row}-live`;
    if (progs && progs.length) {
      let idx = progs.findIndex((p) => p.start_epoch <= nowSec && nowSec < p.stop_epoch);
      if (idx < 0) idx = progs.findIndex((p) => p.stop_epoch > nowSec); // next upcoming
      if (idx < 0) idx = 0;
      key = `gg${row}-${idx}`;
    }
    requestAnimationFrame(() => setFocus(key));
  }, [channels, epg, initialRow, nowSec]);

  const [focusedProg, setFocusedProg] = useState<Programme | null>(null);
  const onCellFocus = useCallback((rowIndex: number, startSec: number, prog?: Programme) => {
    setFocusedRow(rowIndex);
    setFocusedProg(prog ?? null);
    // Mouse hover updates the header info above (still nice, and harmless —
    // see `scrollAnchorRow`/`start`/`end` above), but must not also drag the
    // time axis sideways just because the cursor crossed a cell that's
    // already on screen. Wheel/keyboard-driven focus changes still should.
    if (isPointerDriven()) return;
    setScrollX(Math.max(0, pxForSec(startSec - win.start) - SCROLL_LEAD_PX));
  }, [win.start]);

  const remind = useCallback((c: Channel, p: Programme) => {
    if (isReminded(c.tvg_id, p.start_epoch)) void removeReminder(c.tvg_id, p.start_epoch);
    else void addReminder({
      source_id: c.source_id || sourceId || '', channel_id: c.tvg_id, stream_id: c.stream_id,
      title: p.title, start_epoch: p.start_epoch, stop_epoch: p.stop_epoch, logo: c.logo,
    });
  }, [sourceId]);

  // Mouse-wheel scroll: this screen is a fixed fullscreen overlay (no page scroll
  // beneath it to fight for), so hijacking wheel here is safe — unlike rails on the
  // Home/Movies pages. Rows aren't virtualized-friendly for hover (only VWIN rows
  // exist in the DOM at all) and off-screen programme blocks can't be reached by
  // hover either, so wheel is the only mouse-only path to the rest of the grid.
  // Vertical wheel (deltaY, the dominant convention) pages channels; horizontal
  // wheel/trackpad swipe (deltaX) pages time, mirroring Left/Right.
  // Only the row axis (a discrete "step") goes through useWheelSteps — the time
  // axis (scrollX) already tracks the raw pixel delta 1:1, so it's naturally
  // proportional to the physical gesture and never builds up a backlog.
  const stepRow = useWheelSteps((steps) => {
    setFocusedRow((r) => Math.max(0, Math.min(channels.length - 1, r + steps)));
  });
  const onWheel = useCallback((e: React.WheelEvent) => {
    const absX = Math.abs(e.deltaX), absY = Math.abs(e.deltaY);
    if (absX > absY && absX > 4) {
      e.preventDefault();
      setScrollX((x) => Math.max(0, x + e.deltaX));
    } else if (absY > 4) {
      e.preventDefault();
      stepRow(e.deltaY, e.timeStamp);
    }
  }, [stepRow]);

  // Touch drag-to-pan (phone/tablet): mouse wheel has no touch equivalent — a
  // swipe fires touchstart/move/end, never `wheel` — so without this, a touch
  // user opening the full grid (GREEN/guide button) got a frozen, unscrollable
  // time-grid. Mirrors onWheel's two axes: horizontal drag pans time 1:1
  // (like scrollX already does for wheel), vertical drag pages channel ROWS
  // (one row per `rowTotal` px dragged — a natural "flick a row" feel, not a
  // pixel-perfect vertical scroll, since rows aren't windowed/free-scrollable
  // here). The axis is locked on the FIRST move past a small deadzone so a
  // slightly-diagonal swipe doesn't drift between panning time and channels.
  const touchRef = useRef<{ x: number; y: number; startScrollX: number; startRow: number; axis: 'x' | 'y' | null } | null>(null);
  const onTouchStart = useCallback((e: React.TouchEvent) => {
    const t = e.touches[0];
    touchRef.current = { x: t.clientX, y: t.clientY, startScrollX: scrollX, startRow: focusedRow, axis: null };
  }, [scrollX, focusedRow]);
  const onTouchMove = useCallback((e: React.TouchEvent) => {
    const st = touchRef.current;
    if (!st) return;
    const t = e.touches[0];
    const dx = st.x - t.clientX, dy = st.y - t.clientY;
    if (!st.axis) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return; // deadzone — not enough to pick an axis yet
      st.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    e.preventDefault();
    if (st.axis === 'x') {
      setScrollX(Math.max(0, st.startScrollX + dx));
    } else {
      const rows = Math.round(dy / rowTotal);
      setFocusedRow(Math.max(0, Math.min(channels.length - 1, st.startRow + rows)));
    }
  }, [channels.length]);
  const onTouchEnd = useCallback(() => { touchRef.current = null; }, []);

  const ticks = useMemo(() => axisTicks(win.start, win.end), [win.start, win.end]);
  // The "now" line x within the scrolling track (hidden when scrolled out of view left).
  const nowX = CH_CELL_W + pxForSec(nowSec - win.start) - scrollX;
  const focusedChannel = channels[Math.min(focusedRow, channels.length - 1)];

  return (
    <div style={root}>
      {/* Header — title + the FOCUSED programme's detail (title · time · one-line
          synopsis). Surfaces `Programme.description`, the Google-TV/YouTube-TV touch. */}
      <div style={header}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.md }}>
          <h1 style={{ fontSize: FLUID ? fontFluid.h3 : font.h3, fontWeight: font.wBold, margin: 0, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</h1>
          {/* Explicit close — the ONLY way out of this full-screen takeover on
              touch (no Back key exists there at all; remote/keyboard Back still
              works via the app's back-guard, unaffected by this button). */}
          <FocusButton focusKey="gg-close" variant="icon" radiusPx={radius.pill} onEnter={onClose}>
            <div style={closeBtn}><Icon name="close" size={20} /></div>
          </FocusButton>
        </div>
        {focusedProg ? (
          <div style={{ marginTop: 6, display: 'flex', alignItems: 'baseline', minWidth: 0 }}>
            <span style={{ fontSize: 24, fontWeight: font.wSemi, color: '#fff', flexShrink: 0 }}>{focusedProg.title}</span>
            <span style={{ fontSize: 19, color: color.live, marginLeft: space.md, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{hhmm(focusedProg.start_epoch)}–{hhmm(focusedProg.stop_epoch)}</span>
            {focusedProg.description && <span style={{ fontSize: 19, color: color.textSec, marginLeft: space.lg, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{focusedProg.description}</span>}
          </div>
        ) : focusedChannel ? (
          <div style={{ marginTop: 6, fontSize: 20, color: color.textSec }}>{focusedChannel.name}</div>
        ) : null}
      </div>
      <div style={ruler}>
        <div style={{ position: 'absolute', top: 0, bottom: 0, left: CH_CELL_W, right: 0, overflow: 'hidden' }}>
          <div style={{ position: 'absolute', top: 0, transform: `translateX(${-scrollX}px)` }}>
            {/* `whiteSpace: 'nowrap'` — `hhmm()` formats with the device locale, which in a
                12-hour locale returns a string with a real space ("4:30 PM"); without
                this the browser was free to wrap it onto a 2nd line, which the fixed
                26px `ruler` height then silently clipped (looked like a cut-off row). */}
            {ticks.map((tk) => (
              <span key={tk} style={{ position: 'absolute', left: pxForSec(tk - win.start), fontSize: 16, color: color.textMuted, whiteSpace: 'nowrap' }}>{hhmm(tk)}</span>
            ))}
          </div>
        </div>
      </div>
      <div style={grid} onWheel={onWheel}
        onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}>
        {/* "Now" line across the whole grid (accent), clipped when scrolled past. */}
        {nowX >= CH_CELL_W && <div style={{ position: 'absolute', top: 0, bottom: 0, left: nowX, width: 2, background: color.accent, opacity: 0.7, zIndex: 3, pointerEvents: 'none' }} />}
        {channels.length === 0 ? (
          <div style={{ display: 'grid', placeItems: 'center', minHeight: 240 }}><EmptyChannelsState label={emptyLabel} /></div>
        ) : (
          <div style={{ transform: `translateY(${-scrollRow * rowTotal}px)`, transition: `transform ${motion.slide}`, willChange: 'transform' }}>
            <div style={{ height: start * rowTotal }} />
            {channels.slice(start, end).map((c, idx) => {
              const i = start + idx;
              return (
                <GuideRow key={(c.tvg_id || c.name) + i} channel={c}
                  programmes={c.tvg_id ? epg.get(c.tvg_id) ?? [] : []} winStart={win.start} nowSec={nowSec}
                  scrollX={scrollX} focusPrefix={`gg${i}`} loaded={!c.tvg_id || epg.has(c.tvg_id)} liveLabel={liveLabel}
                  onCellFocus={(s, p) => onCellFocus(i, s, p)} onTune={() => onPlay(c)}
                  onRemind={(p) => remind(c, p)} onCatchup={(p) => onCatchup(c, p)} />
              );
            })}
            <div style={{ height: (channels.length - end) * rowTotal }} />
          </div>
        )}
      </div>
    </div>
  );
}

const root: React.CSSProperties = {
  // zIndex ABOVE the app shell's NavRail (20) — this is a full-screen modal
  // takeover (like PlayerScreen), not a panel that shares the screen with the
  // side rail/tab bar. At zIndex 5 it always lost to the rail's zIndex:20
  // decorative strip, which visually cut off the header/first channel column
  // on desktop and (worse) left the rail's real click targets reachable UNDER
  // the "open" grid, letting a click silently navigate away without the grid
  // ever closing its own state.
  position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: color.bg,
  display: 'flex', flexDirection: 'column', paddingTop: space.x3, zIndex: 25,
};
const header: React.CSSProperties = {
  flexShrink: 0, margin: `0 ${SIDE_M}px ${space.md}px`, minWidth: 0,
};
const closeBtn: React.CSSProperties = {
  width: 40, height: 40, borderRadius: radius.pill, display: 'grid', placeItems: 'center',
  background: color.surfaceHi, color: color.text, flexShrink: 0,
};
const ruler: React.CSSProperties = { position: 'relative', flexShrink: 0, height: 26, margin: `0 ${SIDE_M}px` };
// `position:relative` so the "now" line can be absolutely placed over the track.
const grid: React.CSSProperties = { position: 'relative', flex: 1, overflow: 'hidden', overscrollBehaviorX: 'contain', padding: `${space.xs}px ${SIDE_M}px ${SIDE_M}px`, touchAction: 'none' };
