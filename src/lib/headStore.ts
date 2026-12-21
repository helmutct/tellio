/**
 * A vitrine em localStorage — um SEGUNDO lugar para os mesmos ≤48 canais que
 * `channelCache.ts` já guarda sob `head:*` no IndexedDB.
 *
 * Medido na TV: o IndexedDB leva 2001 ms para ler 48 canais; aqui são 7 ms.
 */
import { CACHE_KEYS } from './cacheRegistry';
import type { Channel } from './types';

/** Teto EM BYTES, não em contagem de objetos. `cacheRegistry.ts:6` avisa da
 *  "tiny localStorage quota" da TV, e um `Channel` não tem tamanho fixo: a
 *  fonte real tem canais com muitas `reservas`. 48 canais medidos deram ~39 KB;
 *  120 KB por fonte é folga de 3× sem chegar perto do limite típico de 5 MB. */
const TETO_BYTES = 120 * 1024;

interface Registro { stamp: string; canais: Channel[] }

function chave(sourceId: string): string {
  return `${CACHE_KEYS.headStore}:${sourceId}`;
}

/** A vitrine de uma fonte, IFF o stamp bate. Qualquer problema devolve null e o
 *  caminho de hoje (IndexedDB → rede) segue intacto. */
export function lerHeadLocal(sourceId: string, stamp: string): Channel[] | null {
  if (!stamp) return null;
  try {
    const cru = localStorage.getItem(chave(sourceId));
    if (!cru) return null;
    const r = JSON.parse(cru) as Registro;
    return r && r.stamp === stamp && Array.isArray(r.canais) ? r.canais : null;
  } catch { return null; }
}

/** Grava a vitrine. Best-effort em duas camadas: corta pelo teto de bytes antes
 *  de tentar, e engole o `QuotaExceededError` se ainda assim estourar — quota
 *  cheia degrada para o caminho de hoje, nunca quebra a abertura. */
export function gravarHeadLocal(sourceId: string, stamp: string, canais: Channel[]): void {
  if (!stamp || !canais.length) return;
  try {
    let corpo = JSON.stringify({ stamp, canais } as Registro);
    // Corta pelo TAMANHO SERIALIZADO, não por um palpite de quantos cabem: o
    // peso de um canal varia com `reservas`/`logo`, e uma fonte pode ter canais
    // muito mais gordos que a que eu medi.
    let n = canais.length;
    while (corpo.length > TETO_BYTES && n > 1) {
      n = Math.floor(n / 2);
      corpo = JSON.stringify({ stamp, canais: canais.slice(0, n) } as Registro);
    }
    if (corpo.length > TETO_BYTES) return;
    localStorage.setItem(chave(sourceId), corpo);
  } catch { /* quota cheia ou localStorage indisponível — o IndexedDB segue */ }
}
