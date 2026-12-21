/** Canais favoritos, só neste aparelho. A chave é a fonte mais o número do canal. */
import { useEffect, useState } from 'react';
import type { Channel } from './types';

export interface FavoriteChannel {
  source_id: string;
  channel_id: string;
  name: string;
  logo: string | null;
}

const LS_KEY = 'tellio-favorites-v1';
let items: FavoriteChannel[] = load();
let keys = new Set(items.map((f) => favKey(f.source_id, f.channel_id)));
const listeners = new Set<() => void>();

export function favKey(sourceId: string, channelId: string): string { return `${sourceId}::${channelId}`; }
export function channelKeyOf(c: Channel): string { return c.tvg_id || c.name; }

function load(): FavoriteChannel[] {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]') as FavoriteChannel[]; } catch { return []; }
}
function persist(): void {
  try { localStorage.setItem(LS_KEY, JSON.stringify(items)); } catch { /* quota */ }
}
function notify(): void { listeners.forEach((f) => f()); }

export function listFavorites(): FavoriteChannel[] { return items; }
export function isFavorite(sourceId: string, channelId: string): boolean { return keys.has(favKey(sourceId, channelId)); }

export async function addFavorite(sourceId: string, c: Channel): Promise<void> {
  const channelId = channelKeyOf(c);
  const k = favKey(sourceId, channelId);
  if (keys.has(k)) return;
  items = [{ source_id: sourceId, channel_id: channelId, name: c.name, logo: c.logo ?? null }, ...items];
  keys.add(k); persist(); notify();
}

export async function removeFavorite(sourceId: string, channelId: string): Promise<void> {
  const k = favKey(sourceId, channelId);
  if (!keys.has(k)) return;
  items = items.filter((x) => favKey(x.source_id, x.channel_id) !== k); keys.delete(k); persist(); notify();
}

/** Toggle helper for a star control. */
export async function toggleFavorite(sourceId: string, c: Channel): Promise<void> {
  if (isFavorite(sourceId, channelKeyOf(c))) return removeFavorite(sourceId, channelKeyOf(c));
  return addFavorite(sourceId, c);
}

/** Reactive list for the Favoritos rail. */
export function useFavorites(): FavoriteChannel[] {
  const [v, setV] = useState<FavoriteChannel[]>(items);
  useEffect(() => { setV([...items]); const off = () => setV([...items]); listeners.add(off); return () => { listeners.delete(off); }; }, []);
  return v;
}

/** Reactive membership for a star toggle. */
export function useIsFavorite(sourceId: string, channelId: string): boolean {
  const [v, setV] = useState(isFavorite(sourceId, channelId));
  useEffect(() => {
    const sync = () => setV(isFavorite(sourceId, channelId));
    sync(); listeners.add(sync); return () => { listeners.delete(sync); };
  }, [sourceId, channelId]);
  return v;
}
