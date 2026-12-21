/**
 * createPlayer — the platform-detecting factory for the TvPlayer.
 *
 * The UI calls this instead of `new ...Player(...)`, so the engine is chosen by the
 * device it's running on. Samsung Tizen uses its native AVPlay engine; standards
 * browsers use `BrowserVideoPlayer` over HTML5 `<video>` + hls.js. Future bridges
 * (webOS / Android / native wrappers) slot in here behind the same `TvPlayer`
 * contract with no UI change.
 */

import type { PlayerCallbacks, TvPlayer } from './TvPlayer';
import { AvplayPlayer } from './avplay';
import { BrowserVideoPlayer } from './browserVideo';
import { AndroidExoPlayer, hasAndroidNativePlayer } from './androidExo';

/** True when Samsung Tizen's native media engine is present. Exported so
 *  webShell/deviceClass.ts can force TV classification if the web bundle is
 *  ever loaded on an actual Tizen panel (belt-and-suspenders — createPlayer
 *  already picks AvplayPlayer in that case regardless of device-class UI). */
export function hasTizenAvplay(): boolean {
  try {
    return !!(window as unknown as { webapis?: { avplay?: unknown } }).webapis?.avplay;
  } catch {
    return false;
  }
}

export function createPlayer(cb: PlayerCallbacks): TvPlayer {
  if (hasTizenAvplay()) return new AvplayPlayer(cb);
  // Android/Google TV shell (Capacitor): native ExoPlayer, same CORS-free
  // reasoning as AvplayPlayer above — checked BEFORE the browser fallback so
  // the Android app never pays the bunny.net relay cost the plain web/PWA
  // build needs. See `androidExo.ts`'s module docstring.
  if (hasAndroidNativePlayer()) return new AndroidExoPlayer(cb);
  return new BrowserVideoPlayer(cb);
}
