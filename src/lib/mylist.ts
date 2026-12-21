/** Minha lista — o que guardei para ver depois. Fica só neste aparelho. */
import { useEffect, useState } from 'react';
import { lerLista } from './provedor/fonte';

export interface MyListItem {
  item_id: string;
  tmdb_id?: number | null;
  title: string;
  poster?: string | null;
  kind: 'movie' | 'series';
  source_id?: string | null;
  play_id?: string | null;
  ext?: string | null;
  year?: string | null;
  added_at?: number;
}

const LS_KEY = 'tellio-mylist-v1';
let items: MyListItem[] = load();
let ids = new Set(items.map((i) => i.item_id));
const listeners = new Set<() => void>();

function load(): MyListItem[] {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]') as MyListItem[]; } catch { return []; }
}
function persist(): void {
  try { localStorage.setItem(LS_KEY, JSON.stringify(items)); } catch { /* quota */ }
}
function notify(): void { listeners.forEach((f) => f()); }

/** Pela lista, não pelo TMDB: a chave dele é opcional e o id mudaria ao chegar. */
export function myListItemId(it: { source_id?: string | null; play_id?: string | null }): string {
  return `src-${it.source_id || 'x'}-${it.play_id || 'x'}`;
}

export function listMyList(): MyListItem[] { return items; }
export function isInMyList(itemId: string): boolean { return ids.has(itemId); }

export async function addToMyList(it: MyListItem): Promise<void> {
  const id = it.item_id || myListItemId(it);
  if (ids.has(id)) return;
  items = [{ ...it, item_id: id, added_at: Date.now() / 1000 }, ...items];
  ids.add(id); persist(); notify();
}

export async function removeFromMyList(itemId: string): Promise<void> {
  if (!ids.has(itemId)) return;
  items = items.filter((x) => x.item_id !== itemId); ids.delete(itemId); persist(); notify();
}

/** Reactive list for the Home rail + My List screen. */
/** O que guardei desta lista; o de outra volta se ela voltar. */
const daqui = () => { const f = lerLista()?.id; return items.filter((i) => !f || !i.source_id || i.source_id === f); };
export function useMyList(): MyListItem[] {
  const [v, setV] = useState<MyListItem[]>(daqui);
  useEffect(() => { setV(daqui()); const off = () => setV(daqui()); listeners.add(off); return () => { listeners.delete(off); }; }, []);
  return v;
}

/** Reactive membership for the detail-page toggle. */
export function useInMyList(itemId: string | null): boolean {
  const [v, setV] = useState(itemId ? isInMyList(itemId) : false);
  useEffect(() => {
    const sync = () => setV(itemId ? isInMyList(itemId) : false);
    sync(); listeners.add(sync); return () => { listeners.delete(sync); };
  }, [itemId]);
  return v;
}
