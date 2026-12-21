/**
 * Single source of truth for every client-side cache key + the cleanup helpers.
 *
 * Why this exists: cache key strings used to be scattered literals across ~12
 * files, and a version bump (`-v1` → `-v2`) never deleted the old key — so dead
 * keys accumulated, consuming the TV's tiny localStorage quota. On a full quota
 * EVERY cache write silently no-ops (every store wraps writes in `catch {}`),
 * degrading the whole app with no error — a nasty, invisible failure mode.
 *
 * INVARIANT (must hold for every cache): a cache may only REORDER, SKIP, or BADGE
 * — it must NEVER be able to make content unplayable, only slower. Learned stores
 * (streamPref feed-reorder, previewPref, playFailures, codec-caps) all obey this:
 * they reorder a chain that still contains every feed, skip a preview, or show a
 * retry-able badge. The one historical exception (codec-caps could pre-empt all
 * HEVC forever) is fixed by its TTL + re-test in avplay.ts.
 */

/** Current (live) localStorage key per logical store. Bump the value here on a
 *  schema change AND add the old value to ORPHANED_KEYS so the boot sweep reaps it. */
export const CACHE_KEYS = {
  // Learned / derived caches — regenerable, SAFE to clear.
  codecCaps: 'tellio-codec-caps-v2', // bumped from -v1 (added TTL + re-test)
  chanProfile: 'tellio-chanprofile-v2',
  previewLat: 'tellio-previewlat-v2', // bumped from -v1 (gate now skips only failed-in-cooldown; wipe old sticky 'failed' records)
  playFail: 'tellio-playfail-v1',
  enrich: 'tellio-enrich-v3',
  searchRecents: 'tellio-search-recents',
  // ⚠️ PREFIXO, não uma chave: a vitrine é POR FONTE (`…-head-v1:<source_id>`),
  // então `clearAllCaches` a varre por prefixo (ver SAFE_TO_CLEAR_PREFIXES) em
  // vez de por igualdade. Registrada aqui porque este arquivo é a fonte da
  // verdade — quatro lojas ainda usam literais, e essa dívida não cresce aqui.
  headStore: 'tellio-head-v1',
  // User / account state — PRESERVE across a cache reset.
  /** A lista do provedor, com a senha. Só `provedor/fonte.ts` lê. */
  lista: 'tellio-lista',
  /** A chave do TMDB. Só `provedor/tmdb.ts` lê. */
  tmdb: 'tellio-tmdb',
  /** Celulares autorizados a controlar esta TV. Só `controle/` lê. */
  celulares: 'tellio-celulares',
  locale: 'tellio-locale',
  resume: 'tellio-resume-v1',
  favorites: 'tellio-favorites-v1',
  mylist: 'tellio-mylist-v1',
  reminders: 'tellio-reminders-v1',
  recentChannels: 'tellio-recent-channels-v1',
  adultBrowse: 'tellio-adult-browse',
  adultSearch: 'tellio-adult-search',
  // Dev-only.
  mock: 'tellio-mock',
} as const;

/** The IndexedDB database holding cached channel lists (channelCache.ts). */
export const IDB_NAME = 'tellio';

/** Dead keys from past version bumps — deleted once by the boot sweep. */
export const ORPHANED_KEYS: string[] = [
  'tellio-codec-caps-v1',
  'tellio-chanprofile-v1',
  'tellio-enrich-v1', 'tellio-enrich-v2',
  'tellio-previewlat-v1',
  'tellio-epg-v1', 'tellio-livenow-v1', 'tellio-episodes-v1',
  'tellio-tokens', 'tellio-pending-pair',
];

/** Regenerable caches a "reset app data" should clear (derived from network /
 *  re-learned). EXCLUDES all user/account state. */
const SAFE_TO_CLEAR: string[] = [
  CACHE_KEYS.codecCaps,
  CACHE_KEYS.chanProfile,
  CACHE_KEYS.previewLat,
  CACHE_KEYS.playFail,
  CACHE_KEYS.enrich,
  CACHE_KEYS.searchRecents,
];

/** Stores whose keys carry a SUFFIX (one entry per source), cleared by prefix.
 *  Sem isto a vitrine sobreviveria a um "reset app data" — e um registro órfão
 *  de uma fonte REMOVIDA ficaria consumindo a quota para sempre, que é
 *  exatamente o problema que este arquivo existe para não repetir. */
const SAFE_TO_CLEAR_PREFIXES: string[] = [
  CACHE_KEYS.headStore,
];

const SWEEP_MARKER = 'tellio-sweep-version';
// Bump when ORPHANED_KEYS grows so the one-time sweep re-runs for existing users.
const SWEEP_VERSION = '4';

/** Delete known orphaned keys once per sweep-version (reclaims quota). Cheap +
 *  idempotent; call once at boot before loading sources. */
export function sweepOrphans(): void {
  try {
    if (localStorage.getItem(SWEEP_MARKER) === SWEEP_VERSION) return;
    for (const k of ORPHANED_KEYS) {
      try { localStorage.removeItem(k); } catch { /* ignore */ }
    }
    localStorage.setItem(SWEEP_MARKER, SWEEP_VERSION);
  } catch { /* localStorage unavailable — nothing to sweep */ }
}

/** Clear regenerable caches + the channel IndexedDB, PRESERVING the list,
 *  locale, resume, favorites, my-list, reminders, recents. The safe "reset app
 *  data" — content re-downloads/re-learns, the list stays. */
export function clearAllCaches(): void {
  for (const k of [...SAFE_TO_CLEAR, ...ORPHANED_KEYS]) {
    try { localStorage.removeItem(k); } catch { /* ignore */ }
  }
  // Coleta as chaves ANTES de remover: `localStorage.key(i)` reindexa a cada
  // remoção, então apagar dentro da varredura pularia entradas.
  try {
    const porPrefixo: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && SAFE_TO_CLEAR_PREFIXES.some((p) => k.startsWith(p))) porPrefixo.push(k);
    }
    for (const k of porPrefixo) localStorage.removeItem(k);
  } catch { /* ignore */ }
  try { indexedDB.deleteDatabase(IDB_NAME); } catch { /* ignore */ }
}
