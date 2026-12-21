/**
 * Play-failure marks — a DEVICE-LOCAL note that a channel's last playback attempt
 * failed, so its card can show a subtle "couldn't play" badge. Never blocks: the
 * user can always retry. Self-clearing, because the cause is usually temporary:
 *  - a successful later play clears it,
 *  - a source refresh past the mark (rotated URLs may be fixed) clears it,
 *  - a TTL clears it (streams come back; codec marks live longer as they're a
 *    per-TV trait until a compatible variant appears).
 *
 * Strictly device-local (NOT account-synced, NOT crowd): a feed dead for this TV
 * on this network may be live elsewhere, and codec support is per-panel. Mirrors
 * the favorites.ts store shape (localStorage mirror + pub/sub + React hooks) and
 * reuses the same `source_id::channel_id` identity (favKey / channelKeyOf).
 */
import { useEffect, useState } from 'react';
import { favKey } from './favorites';

/** Mirrors PlayerErrorCode — the terminal failure class the player surfaced. */
export type FailClass = 'codec' | 'offline' | 'forbidden' | 'unreachable' | 'connection' | 'timeout' | 'generic';

interface PlayFailure { key: string; cls: FailClass; at: number }

const LS_KEY = 'tellio-playfail-v1';
const TTL_MS: Record<FailClass, number> = {
  codec: 24 * 3600_000,     // a per-TV trait — keep the hint longer
  offline: 6 * 3600_000,
  forbidden: 6 * 3600_000,
  unreachable: 6 * 3600_000,
  connection: 2 * 3600_000, // most transient — fades fastest
  timeout: 2 * 3600_000,    // gave up after a bounded retry window — same fast fade as connection
  generic: 6 * 3600_000,
};

let items: PlayFailure[] = prune(load());
let map = new Map(items.map((f) => [f.key, f]));
const listeners = new Set<() => void>();

function load(): PlayFailure[] {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]') as PlayFailure[]; } catch { return []; }
}
function persist(): void {
  try { localStorage.setItem(LS_KEY, JSON.stringify(items)); } catch { /* quota */ }
}
function notify(): void { listeners.forEach((f) => f()); }
function reindex(): void { map = new Map(items.map((f) => [f.key, f])); }

/** Drop expired marks (per-class TTL). Returns the surviving list. */
function prune(list: PlayFailure[], now = Date.now()): PlayFailure[] {
  return list.filter((f) => now - f.at < (TTL_MS[f.cls] ?? TTL_MS.generic));
}

/** The live failure class for a channel, or null (also lazily prunes on read). */
export function failureOf(sourceId: string, channelId: string): FailClass | null {
  const k = favKey(sourceId, channelId);
  const f = map.get(k);
  if (!f) return null;
  if (Date.now() - f.at >= (TTL_MS[f.cls] ?? TTL_MS.generic)) { clearFailure(sourceId, channelId); return null; }
  return f.cls;
}

export function markFailure(sourceId: string, channelId: string, cls: FailClass): void {
  if (!sourceId || !channelId) return;
  const k = favKey(sourceId, channelId);
  items = [{ key: k, cls, at: Date.now() }, ...items.filter((f) => f.key !== k)];
  reindex(); persist(); notify();
}

export function clearFailure(sourceId: string, channelId: string): void {
  const k = favKey(sourceId, channelId);
  if (!map.has(k)) return;
  items = items.filter((f) => f.key !== k);
  reindex(); persist(); notify();
}

/** A source just refreshed (rotated URLs) — drop its marks that predate the
 *  refresh, since the dead links may now be fixed ("fixed on the next refresh"). */
export function reconcileSourceRefresh(sourceId: string, refreshedAtEpochSec: number | null): void {
  if (!refreshedAtEpochSec) return;
  const cutoff = refreshedAtEpochSec * 1000;
  const prefix = `${sourceId}::`;
  const before = items.length;
  items = items.filter((f) => !(f.key.startsWith(prefix) && f.at < cutoff));
  if (items.length !== before) { reindex(); persist(); notify(); }
}

/** Reactive failure class for a single channel card/badge. */
export function usePlayFailure(sourceId: string, channelId: string): FailClass | null {
  const [v, setV] = useState<FailClass | null>(failureOf(sourceId, channelId));
  useEffect(() => {
    const sync = () => setV(failureOf(sourceId, channelId));
    sync(); listeners.add(sync); return () => { listeners.delete(sync); };
  }, [sourceId, channelId]);
  return v;
}
