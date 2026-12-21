/**
 * Lembretes de programa. Ficam neste aparelho e avisam só com o app aberto.
 * A chave é o canal mais o horário de início.
 */
import { useEffect, useState } from 'react';

export interface Reminder {
  source_id: string;
  channel_id: string;
  stream_id?: string | null;
  title: string;
  start_epoch: number;
  stop_epoch: number;
  logo?: string | null;
}

const LS_KEY = 'tellio-reminders-v1';
let items: Reminder[] = load();
let keys = new Set(items.map((r) => reminderKey(r.channel_id, r.start_epoch)));
const listeners = new Set<() => void>();

export function reminderKey(channelId: string, startEpoch: number): string { return `${channelId}@${startEpoch}`; }

function load(): Reminder[] {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]') as Reminder[]; } catch { return []; }
}
function persist(): void { try { localStorage.setItem(LS_KEY, JSON.stringify(items)); } catch { /* quota */ } }
function prune(): void {                              // drop reminders whose programme already ended
  const cut = Math.floor(Date.now() / 1000) - 1800;
  const before = items.length;
  items = items.filter((r) => r.stop_epoch > cut);
  if (items.length !== before) { keys = new Set(items.map((r) => reminderKey(r.channel_id, r.start_epoch))); persist(); }
}
function notify(): void { listeners.forEach((f) => f()); }

export function listReminders(): Reminder[] { prune(); return items; }
export function isReminded(channelId: string, startEpoch: number): boolean { return keys.has(reminderKey(channelId, startEpoch)); }

export async function addReminder(r: Reminder): Promise<void> {
  const k = reminderKey(r.channel_id, r.start_epoch);
  if (keys.has(k)) return;
  items = [r, ...items]; keys.add(k); persist(); notify();
}

export async function removeReminder(channelId: string, startEpoch: number): Promise<void> {
  const k = reminderKey(channelId, startEpoch);
  if (!keys.has(k)) return;
  items = items.filter((x) => reminderKey(x.channel_id, x.start_epoch) !== k); keys.delete(k); persist(); notify();
}

/** Reactive upcoming list (for the Próximos rail + the nudge poller). */
export function useReminders(): Reminder[] {
  const [v, setV] = useState<Reminder[]>(listReminders());
  useEffect(() => { setV([...listReminders()]); const off = () => setV([...listReminders()]); listeners.add(off); return () => { listeners.delete(off); }; }, []);
  return v;
}

/** Reactive membership for a programme's reminder toggle. */
export function useIsReminded(channelId: string, startEpoch: number): boolean {
  const [v, setV] = useState(isReminded(channelId, startEpoch));
  useEffect(() => {
    const sync = () => setV(isReminded(channelId, startEpoch));
    sync(); listeners.add(sync); return () => { listeners.delete(sync); };
  }, [channelId, startEpoch]);
  return v;
}
