/**
 * VOD resume state (this TV). Where you left off in a movie, plus a "watched"
 * flag so a title finished to the end starts over instead of resuming 30s before
 * the credits. LIVE content is never tracked (there's no "position" on a live
 * edge). Local-only for now (localStorage); a backend sync for cross-device
 * resume is a clean follow-up.
 */

import { lerLista } from './provedor/fonte';

const KEY = 'tellio-resume-v1';
const MAX_ENTRIES = 200;          // cap so localStorage can't grow unbounded
const MIN_RESUME_MS = 30_000;     // ignore the first 30s — not worth resuming
const WATCHED_RATIO = 0.9;        // ≥90% played = "fully watched" → start over

/** Enough to render a "Continue watching" card + replay it (the play handle). */
export interface ResumeMeta {
  title: string;
  poster?: string | null;
  sourceId: string;
  playId: string;            // streamId (movie) or episodeId (series)
  kind: 'movie' | 'series';
  ext?: string | null;
  // Series only — the episode this entry points at, so a Continue card can read
  // "S2 · E5" instead of the bare series name (two in-progress episodes of the same
  // show would otherwise collide as identical cards).
  season?: number | null;
  episode?: number | null;
  /** A série do episódio, para emendar no próximo ao retomar. */
  seriesId?: string | null;
}
interface Entry { p: number; d: number; t: number; w?: boolean; m?: ResumeMeta } // pos, dur, updatedAt, watched, meta
type Store = Record<string, Entry>;

export interface ResumeListItem { key: string; pos: number; dur: number; meta: ResumeMeta }

function load(): Store {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Store; } catch { return {}; }
}
function persist(s: Store): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* quota / private mode */ }
}

/** Position to resume at, or null (watched, too early, or unknown). */
export function getResume(mediaKey: string): number | null {
  if (!mediaKey) return null;
  const e = load()[mediaKey];
  if (!e || e.w) return null;
  if (e.p < MIN_RESUME_MS) return null;
  if (e.d > 0 && e.p / e.d >= WATCHED_RATIO) return null;
  return e.p;
}

/** Save progress. Auto-marks "watched" once past the threshold. PRESERVES the
 *  replay meta (`m`) that rememberMedia set — without this, the first 10-second
 *  save wiped it and the title vanished from "Continue watching" (listResumable
 *  requires `m`). */
export function saveProgress(mediaKey: string, posMs: number, durMs: number): void {
  if (!mediaKey || posMs <= 0) return;
  const s = load();
  const prev = s[mediaKey];
  const watched = durMs > 0 && posMs / durMs >= WATCHED_RATIO;
  s[mediaKey] = { p: Math.floor(posMs), d: Math.floor(durMs), t: Date.now(), w: watched, m: prev?.m };
  const keys = Object.keys(s);
  if (keys.length > MAX_ENTRIES) {
    keys.sort((a, b) => s[a].t - s[b].t)
      .slice(0, keys.length - MAX_ENTRIES)
      .forEach((k) => delete s[k]);
  }
  persist(s);
}

/** Fractional progress (0..1) for an IN-PROGRESS title, or null when it hasn't
 *  started, is already watched, or has an unknown duration. Powers the thin
 *  progress bars on episode rows + Continue cards. */
export function progressRatio(mediaKey: string): number | null {
  if (!mediaKey) return null;
  const e = load()[mediaKey];
  if (!e || e.w) return null;
  if (e.d <= 0 || e.p <= 0) return null;
  const r = e.p / e.d;
  if (r <= 0 || r >= WATCHED_RATIO) return null;
  return r;
}

/** Forget a title entirely — the "Remove from Continue watching" action. */
export function removeResume(mediaKey: string): void {
  if (!mediaKey) return;
  const s = load();
  if (s[mediaKey]) { delete s[mediaKey]; persist(s); }
}

/** True when this title was finished (reached ≥ WATCHED_RATIO or hit the end) — so
 *  the detail page shows "Watch again" instead of "Watch", the streaming standard
 *  (Netflix/Apple/Prime mark a title watched ~90-95% in, leaving the credits). */
export function isWatched(mediaKey: string): boolean {
  if (!mediaKey) return false;
  const e = load()[mediaKey];
  if (!e) return false;
  return e.w === true || (e.d > 0 && e.p / e.d >= WATCHED_RATIO);
}

/** Mark a title fully watched (reached the end) so it won't resume next time. */
export function markWatched(mediaKey: string): void {
  if (!mediaKey) return;
  const s = load();
  const e = s[mediaKey] || { p: 0, d: 0, t: 0 };
  e.w = true; e.t = Date.now();
  s[mediaKey] = e;
  persist(s);
}

/** Attach replay metadata to a media key at play time, so "Continue watching" can
 *  show a poster + title and replay the user's own copy. */
export function rememberMedia(mediaKey: string, meta: ResumeMeta): void {
  if (!mediaKey) return;
  const s = load();
  const e = s[mediaKey] || { p: 0, d: 0, t: Date.now() };
  e.m = meta; e.t = Date.now();
  s[mediaKey] = e;
  persist(s);
}

/** Resumable titles (have replay meta, not finished, past the 30s floor), newest
 *  first — the Home "Continue watching" rail. */
/** Só o que toca com a lista atual; o de outra volta se ela voltar. */
export function listResumable(limit = 20): ResumeListItem[] {
  const s = load(), fonte = lerLista()?.id;
  const out: ResumeListItem[] = [];
  for (const [key, e] of Object.entries(s)) {
    if (!e.m || e.w || (fonte && e.m.sourceId !== fonte)) continue;
    if (e.p < MIN_RESUME_MS) continue;
    if (e.d > 0 && e.p / e.d >= WATCHED_RATIO) continue;
    out.push({ key, pos: e.p, dur: e.d, meta: e.m });
  }
  out.sort((a, b) => (s[b.key].t - s[a.key].t));
  return out.slice(0, limit);
}
