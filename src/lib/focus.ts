/**
 * Spatial-navigation focus helpers that paper over Norigin timing on the TV.
 */
import { setFocus, getCurrentFocusKey, doesFocusableExist } from '@noriginmedia/norigin-spatial-navigation';

/**
 * setFocus, retried across frames until focus actually LANDS on `key`.
 *
 * Norigin registers a node's `focusable` flag in a passive `useEffect` (which
 * React runs AFTER paint), but a `requestAnimationFrame` callback runs BEFORE
 * paint. So right after a node flips non-focusable → focusable (e.g. opening the
 * nav drawer), a single setFocus in the next rAF no-ops. Retrying until
 * `getCurrentFocusKey()` confirms the focus took bridges that one-paint gap.
 */
/**
 * @param onLand chamado UMA vez, no frame em que o foco realmente pousou. Quem
 *   marca uma guarda de "já foquei" precisa marcá-la aqui — não no momento em
 *   que a tentativa começa, senão a guarda congela um foco que não aconteceu.
 * @param canStart consultado a CADA frame: devolva `false` para abortar (ex.:
 *   um drawer abriu no meio do retry e agora tem o foco). Consultar só uma vez
 *   antes do primeiro frame não basta — o estado muda durante os 14 frames.
 */
export function focusWhenReady(
  key: string,
  tries = 14,
  onLand?: () => void,
  canStart?: () => boolean,
): void {
  const tick = (n: number) => {
    if (canStart && !canStart()) return;
    if (doesFocusableExist(key)) void setFocus(key);
    if (getCurrentFocusKey() === key) { onLand?.(); return; }
    if (n <= 0) return;
    requestAnimationFrame(() => tick(n - 1));
  };
  requestAnimationFrame(() => tick(tries));
}
