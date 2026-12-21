/**
 * Recently-watched channels — the live-TV analog of "Continue watching":
 * device-local (instant, ephemeral, no backend), newest-first, de-duplicated.
 * A live stream has no resume position, so this is just "channels you watched
 * recently" for fast re-tuning. Stores the whole Channel so the rail can replay
 * without a re-fetch.
 */
import { useEffect, useState } from 'react';
import type { Channel } from './types';
import { isAdult } from './adult';

export interface RecentChannel { source_id: string; channel: Channel; at: number }

const LS_KEY = 'tellio-recent-channels-v1';
const MAX = 20;
let items: RecentChannel[] = load();
const listeners = new Set<() => void>();

function chId(c: Channel): string { return c.tvg_id || c.name; }
function load(): RecentChannel[] {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]') as RecentChannel[]; } catch { return []; }
}
function persist(): void {
  try { localStorage.setItem(LS_KEY, JSON.stringify(items)); } catch { /* quota */ }
}

export function recordRecentChannel(sourceId: string, c: Channel): void {
  if (!c) return;
  // SafeSearch: adult channels are never recorded in Recents (discovery hygiene).
  // They stay fully watchable — this only keeps them out of the passive rail.
  if (isAdult(c.group)) return;
  const key = chId(c);
  items = [{ source_id: sourceId, channel: c, at: Date.now() }, ...items.filter((r) => chId(r.channel) !== key)];
  if (items.length > MAX) items = items.slice(0, MAX);
  persist(); listeners.forEach((f) => f());
}

export function listRecentChannels(): RecentChannel[] { return items; }

export function useRecentChannels(): RecentChannel[] {
  const [v, setV] = useState<RecentChannel[]>(items);
  useEffect(() => { setV([...items]); const off = () => setV([...items]); listeners.add(off); return () => { listeners.delete(off); }; }, []);
  return v;
}
