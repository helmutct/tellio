/** Um guarda-valores em IndexedDB. Falha sempre para "não tenho", nunca com erro. */
import { withTimeout } from '../withTimeout';

const BANCO = 'tellio-dados';
const LOJA = 'kv';
interface Linha<T> { k: string; em: number; v: T }

let aberto: Promise<IDBDatabase | null> | null = null;
function banco(): Promise<IDBDatabase | null> {
  aberto ??= withTimeout(new Promise<IDBDatabase | null>((ok) => {
    try {
      if (typeof indexedDB === 'undefined') { ok(null); return; }
      const r = indexedDB.open(BANCO, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(LOJA, { keyPath: 'k' }); };
      r.onsuccess = () => ok(r.result);
      r.onerror = r.onblocked = () => ok(null);
    } catch { ok(null); }
  }), 4000, null);
  return aberto;
}

async function faz<R>(modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<R>): Promise<R | null> {
  const d = await banco();
  if (!d) return null;
  return new Promise((ok) => {
    try {
      const r = f(d.transaction(LOJA, modo).objectStore(LOJA));
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(null);
    } catch { ok(null); }
  });
}

export async function kvLer<T>(k: string, valeMs = Infinity): Promise<{ em: number; v: T } | null> {
  const l = await faz<Linha<T> | undefined>('readonly', (s) => s.get(k));
  return l && Date.now() - l.em < valeMs ? { em: l.em, v: l.v } : null;
}
export async function kvGravar<T>(k: string, v: T): Promise<void> {
  await faz('readwrite', (s) => s.put({ k, em: Date.now(), v } satisfies Linha<T>));
}
/** Apaga tudo, menos o que é da lista `manter` (a que acabou de ser conferida e já foi lida). */
export async function kvLimpar(manter?: string): Promise<void> {
  if (!manter) { await faz('readwrite', (s) => s.clear()); return; }
  const d = await banco();
  if (!d) return;
  await new Promise<void>((ok) => {
    try {
      const t = d.transaction(LOJA, 'readwrite');
      const c = t.objectStore(LOJA).openCursor();
      c.onsuccess = () => {
        const cur = c.result;
        if (!cur) return;
        if (!String(cur.key).includes(manter)) cur.delete();
        cur.continue();
      };
      t.oncomplete = t.onerror = t.onabort = () => ok();
    } catch { ok(); }
  });
}
