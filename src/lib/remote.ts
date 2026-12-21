/**
 * TV remote handling. Registers the non-default keys we need with Tizen's
 * `tvinputdevice` (volume/power stay platform-handled) and exposes a tiny
 * keyCode → action map + a React hook so screens can handle Back / colour /
 * media / number keys consistently. The whole app is fully operable on the
 * D-pad alone; voice + phone companion are optional layers on top.
 */

import { useEffect } from 'react';

interface TvInputDevice {
  registerKey(name: string): void;
  registerKeys?(names: string[]): void;
}
interface TizenApplication { exit(): void }
declare global {
  interface Window {
    tizen?: {
      tvinputdevice?: TvInputDevice;
      application?: { getCurrentApplication?: () => TizenApplication };
    };
  }
}

// Tizen TV remote key codes (the ones not delivered by default need registering).
export const KEY = {
  LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, SPACE: 32,
  BACK: 10009, // Tizen RETURN
  RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406,
  PLAY: 415, PAUSE: 19, STOP: 413, PLAYPAUSE: 10252, FF: 417, RW: 412,
  CH_UP: 427, CH_DOWN: 428,
  NEXT: 10233, // MediaTrackNext
  PREV: 10232, // MediaTrackPrevious
  N0: 48, N9: 57,
} as const;

// Registering a key CLAIMS it from the platform: Tizen then delivers it to
// this app instead of handling it itself. So registering a key nothing handles
// is strictly worse than not registering it — the press is swallowed rather
// than falling through to the TV's own behaviour.
//
// That is what digits '0'-'9' did here until 2026-08-04. They were registered
// and there was a complete, correct `makeChannelNumberBuffer()` to consume
// them — with ZERO call sites in the entire repo. Direct channel-number entry
// therefore did nothing at all on a real remote, while still taking the keys.
//
// Re-adding them requires the FEATURE, not just the registration, and that is
// blocked on data neither IPTV path currently keeps: `m3u_parser.py` reads
// `tvg-chno-id` as an alias for `tvg_id` but never `tvg-chno` itself, and
// `xtream.py` drops the panel's `num`. Both discard the channel number at
// parse time, so there is nothing for a typed number to select. Wire that
// through first (parser → model → API → `Channel` → a number index), then an
// on-screen digit overlay, then register these again.
const REGISTER = [
  'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue',
  'MediaPlay', 'MediaPause', 'MediaStop', 'MediaPlayPause',
  'ChannelUp', 'ChannelDown',
];

let registered = false;

/** Call once at app start. No-op off-device. */
export function registerRemoteKeys(): void {
  if (registered) return;
  registered = true;
  const dev = window.tizen?.tvinputdevice;
  if (!dev) return;
  try {
    if (dev.registerKeys) dev.registerKeys(REGISTER);
    else REGISTER.forEach((k) => dev.registerKey(k));
  } catch { /* some keys unsupported on older models — ignore */ }
}

/** As teclas de mídia do Android chegam pelo nome; as da Samsung, pelo número. */
const PELO_NOME: Record<string, number> = {
  Escape: KEY.BACK, GoBack: KEY.BACK, MediaPlayPause: KEY.PLAYPAUSE, MediaPlay: KEY.PLAY, MediaPause: KEY.PAUSE,
  MediaStop: KEY.STOP, MediaFastForward: KEY.FF, MediaRewind: KEY.RW, MediaTrackNext: KEY.NEXT, MediaTrackPrevious: KEY.PREV, ChannelUp: KEY.CH_UP, ChannelDown: KEY.CH_DOWN,
  ColorF0Red: KEY.RED, ColorF1Green: KEY.GREEN, ColorF2Yellow: KEY.YELLOW, ColorF3Blue: KEY.BLUE,
};
export const teclaDe = (e: KeyboardEvent): number => PELO_NOME[e.key] ?? e.keyCode;

/** Finge uma tecla da Samsung, para o Voltar do Android seguir o mesmo caminho. */
export function apertar(codigo: number): void {
  for (const tipo of ['keydown', 'keyup']) {
    const e = new KeyboardEvent(tipo, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'keyCode', { value: codigo });
    window.dispatchEvent(e);
  }
}

/**
 * Há quanto tempo a tecla atual está segurada. A WebView do Android repete o
 * `keydown` mas NÃO marca `repeat` (visto na Xiaomi), então a conta é nossa: uma
 * repetição é a mesma tecla de novo sem ter sido solta. O prazo protege de um
 * `keyup` que se perca: 700 ms até a primeira repetição, 250 entre as seguintes.
 */
export class Segurando {
  private codigo = -1; private inicio = 0; private ultimo = 0; private solta = true; private vezes = 0;
  /** 0 num toque novo; senão, ms desde que a tecla desceu. */
  ms = 0;
  /** ms desde o evento anterior da mesma tecla. */
  desdeAnterior = 0;
  desceu(codigo: number, agora: number, repeat = false): void {
    const perto = agora - this.ultimo < (this.vezes ? 250 : 700);
    if (repeat || (codigo === this.codigo && !this.solta && perto)) {
      this.vezes += 1; this.desdeAnterior = agora - this.ultimo; this.ms = Math.max(1, agora - this.inicio);
    } else { this.vezes = 0; this.desdeAnterior = 0; this.ms = 0; this.inicio = agora; }
    this.codigo = codigo; this.ultimo = agora; this.solta = false;
  }
  subiu(): void { this.solta = true; }
}
export const segurando = new Segurando();
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('keydown', (e) => segurando.desceu(teclaDe(e), performance.now(), e.repeat), true);
  window.addEventListener('keyup', () => segurando.subiu(), true);
}

/** Subscribe to keydown for the lifetime of a component. Return true from the
 *  handler to mark the key handled (we always preventDefault for known keys). */
export function useRemoteKey(handler: (keyCode: number, e: KeyboardEvent) => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      handler(teclaDe(e), e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handler]);
}

/** True when the nav-rail drawer currently holds focus. Screens use this to
 *  avoid stealing focus back to their content on a data refresh while the user
 *  is navigating the open menu. */
export function railHasFocus(): boolean {
  return !!document.querySelector('[data-nav][data-focused]');
}

// `makeChannelNumberBuffer()` lived here and was deleted 2026-08-04: complete,
// correct, and called from nowhere. See the REGISTER comment above for what
// direct channel-number entry actually needs before it can come back — it is a
// backend/data change, not a UI one. Recover it from git if that work starts.
