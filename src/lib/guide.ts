/**
 * Pure helpers for the TV time-grid guide — all the time-window / programme-layout
 * math, with NO rendering and NO side effects (kept testable + reusable, separate
 * from the components in ui/guide/*). A "guide" is channels (rows) × a continuous
 * time axis (proportional: a programme's width ∝ its duration), windowed so only
 * what's on screen is mounted.
 */
import type { Channel, Programme } from './types';

export type Slot = 'past' | 'now' | 'future';

/** Visual scale + geometry the grid + helpers agree on. */
export const GUIDE = {
  pxPerMin: 6, // 30-min programme = 180px — legible on a 10-foot screen
  rowH: 92,
  rowGap: 8,
  /** Time span the guide spans: 2h of catch-up behind + 12h ahead. */
  pastHours: 2,
  futureHours: 12,
  slotMin: 30, // tick spacing on the time axis
} as const;

export const rowTotal = GUIDE.rowH + GUIDE.rowGap;
export const pxForSec = (s: number): number => (s / 60) * GUIDE.pxPerMin;

/** The guide's absolute time window [start,end] in epoch seconds, now-anchored. */
export function guideWindow(nowSec: number): { start: number; end: number } {
  const slot = GUIDE.slotMin * 60;
  const start = Math.floor((nowSec - GUIDE.pastHours * 3600) / slot) * slot; // align to slot
  const end = start + (GUIDE.pastHours + GUIDE.futureHours) * 3600;
  return { start, end };
}

/** Past / now / future for a programme relative to `nowSec`. */
export function slotOf(p: Programme, nowSec: number): Slot {
  if (nowSec >= p.stop_epoch) return 'past';
  if (nowSec < p.start_epoch) return 'future';
  return 'now';
}

/** now / next / later for a channel's (sorted) programmes — the preview pane text. */
export function nowNextLater(progs: Programme[], nowSec: number): {
  now?: Programme; next?: Programme; later?: Programme;
} {
  const upcoming = progs.filter((p) => p.stop_epoch > nowSec).sort((a, b) => a.start_epoch - b.start_epoch);
  const now = upcoming.find((p) => p.start_epoch <= nowSec);
  const rest = upcoming.filter((p) => p.start_epoch > nowSec);
  return { now, next: rest[0], later: rest[1] };
}

/** A channel's schedule from `now` forward: the live programme first, then the
 *  upcoming ones — each carrying its own clock time. This is the "TV guide with
 *  times" a viewer expects (a real schedule), vs the thin now/next/later trio. */
export function upcomingSchedule(progs: Programme[], nowSec: number, limit = 7): Programme[] {
  return progs
    .filter((p) => p.stop_epoch > nowSec)
    .sort((a, b) => a.start_epoch - b.start_epoch)
    .slice(0, limit);
}

/** Slot tick marks (epoch seconds) across the window for the time axis. */
export function axisTicks(winStart: number, winEnd: number): number[] {
  const slot = GUIDE.slotMin * 60;
  const ticks: number[] = [];
  for (let t = winStart; t <= winEnd; t += slot) ticks.push(t);
  return ticks;
}

/** HH:MM in the user's locale (24h-friendly via toLocaleTimeString). */
export function hhmm(epochSec: number): string {
  return new Date(epochSec * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Some channels carry no per-programme EPG because they ARE one looping thing —
 *  `[24H] PAGODE`, `FUNK 24/7`, a FAST single-movie loop. For those, derive a clean
 *  "now playing" label from the channel name itself — deterministic, no EPG, no LLM,
 *  no network — so the panel reads as intentional, not broken. Returns null when the
 *  name carries no such single-content marker (a normal channel that just has no
 *  guide → the honest "your provider sends no schedule" copy shows instead). This is
 *  cosmetic display cleanup, not a source-parsing strategy: on a source whose markers
 *  differ it simply returns null and we fall back to the honest copy. */
export function synthNowPlaying(name: string): string | null {
  if (!name) return null;
  const marker = /\[\s*24\s*h\s*\]|\b(?:24\s*h(?:oras?|rs?)?|24\s*\/\s*7|fast)\b/i;
  if (!marker.test(name)) return null;
  const s = name
    .replace(/\[\s*24\s*h\s*\]/gi, ' ')
    .replace(/\b(?:24\s*h(?:oras?|rs?)?|24\s*\/\s*7|fast)\b/gi, ' ')
    .replace(/\b(?:h\.?26[45]|hevc|fhd|uhd|hd\+?|sd|4k|8k|2160p?|1080p?|720p?|480p?)\b/gi, ' ')
    .replace(/[[\]|•·]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return s.length >= 2 ? s : null;
}

/** Catch-up replayability for a past programme (provider archive window). */
export function isReplayable(c: Channel, p: Programme, nowSec: number): boolean {
  if (!c.tv_archive || !c.stream_id) return false;
  const days = Math.min(c.tv_archive_days || 1, 7);
  return slotOf(p, nowSec) === 'past' && p.start_epoch >= nowSec - days * 86400;
}
