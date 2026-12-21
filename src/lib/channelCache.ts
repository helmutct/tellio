/**
 * Client-side channel-list cache (IndexedDB) — the big API-cost lever. A source's
 * channel list (often 2-10 MB / thousands of channels) used to be re-downloaded
 * on EVERY cold open + every source switch. Now we cache it per source, keyed by a
 * cheap server VERSION stamp (the source's content hash, falling back to its last
 * refresh time). On open we already fetch the sources list — if the listed stamp
 * matches the cached one, we serve channels from disk and make ZERO channel calls.
 *
 * Correctness: a real refresh always advances the stamp, so we never serve channels
 * past an actual change. IndexedDB (not localStorage) because the payload is large;
 * any failure degrades silently to a network fetch.
 */
import type { Channel } from './types';
import { withTimeout } from './withTimeout';

const DB_NAME = 'tellio';
const STORE = 'channels';
const DB_VERSION = 1;

interface Entry { source_id: string; stamp: string; channels: Channel[] }

// `withTimeout` lived here (Tizen's IndexedDB can hang on a blocked open or a
// wedged transaction, and the cache must NEVER stall the channel load — on
// timeout we treat it as a miss and fetch fresh). It moved to
// `./withTimeout.ts` in 2026-08-04 when the Android TV boot hang turned out to
// be the same shape: a bridge promise that never settles, where a `catch`
// cannot help.

let _dbp: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  if (_dbp) return _dbp;
  _dbp = withTimeout(new Promise<IDBDatabase | null>((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'source_id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  }), 2000, null);
  return _dbp;
}

/** Cached channels for a source IFF the stamp matches; else null (→ fetch fresh).
 *  Time-bounded + fully swallowing: a cache problem can only ever cause a refetch,
 *  never an empty channel list or a stalled load. */
/**
 * ⚠️ A VITRINE: um SEGUNDO registro, com os primeiros canais, lido antes do
 * monolítico.
 *
 * MEDIDO NA TV: ler os 2207 canais custou 3386 ms, 2049 ms e 590 ms em três
 * aberturas — o cache ACERTANDO. É structured clone síncrono, e o custo é o
 * NÚMERO DE OBJETOS: 24 canais custam ~36 ms na mesma máquina. Guardar só os 7
 * campos que o card usa reduziria os bytes em 5× e o tempo em 1,5× apenas — foi
 * medido e descartado.
 *
 * ⚠️ MESMO STORE, CHAVE PREFIXADA — sem bumpar `DB_VERSION`. Um
 * `onupgradeneeded` no único armazenamento que segura os 2207 canais é
 * exatamente a classe de risco que o `withTimeout` acima existe para conter, e o
 * ganho de um store dedicado seria estético. Prefixo é puramente aditivo: uma
 * base existente não tem `head:*`, o `.get()` devolve `undefined`, e tudo
 * degrada para o comportamento de antes.
 *
 * ⚠️ E O `withTimeout` CONTINUA CEGO PARA LENTIDÃO — ele usa `setTimeout`, que
 * não dispara enquanto a thread está bloqueada pelo clone. Isso deixa de
 * importar para a vitrine (48 objetos não bloqueiam por 2 s) e continua
 * importando para o monolítico. A diferença é que agora o bloqueio do grande
 * acontece DEPOIS de a Home estar na tela.
 */
const HEAD_PREFIX = 'head:';

async function lerEntrada(chave: string, stamp: string): Promise<Channel[] | null> {
  if (!stamp) return null;
  try {
    const d = await db();
    if (!d) return null;
    return await withTimeout(new Promise<Channel[] | null>((resolve) => {
      try {
        const tx = d.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(chave);
        req.onsuccess = () => {
          const e = req.result as Entry | undefined;
          resolve(e && e.stamp === stamp ? e.channels : null);
        };
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    }), 2000, null);
  } catch { return null; }
}

async function gravarEntrada(chave: string, stamp: string, channels: Channel[]): Promise<void> {
  if (!stamp) return;
  const d = await db();
  if (!d) return;
  try {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ source_id: chave, stamp, channels } as Entry);
  } catch { /* best-effort */ }
}

export async function getCachedChannels(sourceId: string, stamp: string): Promise<Channel[] | null> {
  return lerEntrada(sourceId, stamp);
}

/** Persist a source's channels under its version stamp (best-effort). */
export async function putCachedChannels(sourceId: string, stamp: string, channels: Channel[]): Promise<void> {
  return gravarEntrada(sourceId, stamp, channels);
}

/** Os primeiros canais da fonte — a leitura rápida que pinta a Home. */
export async function getCachedHead(sourceId: string, stamp: string): Promise<Channel[] | null> {
  return lerEntrada(HEAD_PREFIX + sourceId, stamp);
}

export async function putCachedHead(sourceId: string, stamp: string, channels: Channel[]): Promise<void> {
  return gravarEntrada(HEAD_PREFIX + sourceId, stamp, channels);
}
