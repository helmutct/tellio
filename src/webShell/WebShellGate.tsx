import { useEffect, useState } from 'react';
import { App } from '../App';
import { DeviceClassPrompt } from './DeviceClassPrompt';
import { isBigScreenViewport, isDeviceClassAmbiguous, isTouchMobile, subscribeDeviceClass } from './deviceClass';
import { registerWebServiceWorker } from './registerServiceWorker';
import { Stage } from './Stage';

/** Web-build-only root. Hooks always run (never conditioned on
 *  __TELLIO_PLATFORM__) so this stays lint-clean under rules-of-hooks; the
 *  Tizen build never renders this component at all (main.tsx picks <App/>
 *  directly), so the extra state/effect here costs it nothing. */
export function WebShellGate() {
  const [bigScreen, setBigScreen] = useState(() => isBigScreenViewport());
  // Pointer/touch capability doesn't change at runtime (unlike orientation),
  // so this only needs to be computed once per page load.
  const [ambiguous] = useState(() => isDeviceClassAmbiguous());
  // A real phone/tablet — installed Android app OR a mobile browser tab —
  // ALWAYS gets the fluid, responsive layout in BOTH orientations: never the
  // TV-canvas letterbox, never the "rotate your phone" redirect (there is no
  // separate "portal" to send a native-app user to, and forcing one
  // orientation on a handheld device is exactly the bad pattern being fixed
  // here). A native Android TV build is NOT touch-mobile — `isTouchMobile()`
  // already resolves that correctly via the native `androidTvOverride` (see
  // deviceClass.ts + lib/androidTv.ts), so this is now the ONLY signal
  // driving the fluid-vs-TV-canvas choice. (A separate `hasAndroidNativePlayer()`
  // check used to live here too, forcing `fluid` for ANY native Android
  // build including real TV hardware — that was the root cause of Android TV
  // getting the phone/PWA layout instead of the TV canvas; removed.)
  const [touchMobile] = useState(isTouchMobile);

  useEffect(() => {
    registerWebServiceWorker();
    return subscribeDeviceClass(setBigScreen);
  }, []);

  if (__TELLIO_PLATFORM__ !== 'web') return <App />;

  if (touchMobile) return <Stage fluid><App /></Stage>;

  // Below this point the device has a real mouse (bigScreen is always true
  // for that — see isBigScreenViewport) OR is genuinely ambiguous (no mouse,
  // no touch signal at all — an unusual embedded/TV browser, or a testing
  // tool that under-reports pointer capabilities). There is deliberately NO
  // "please rotate your device" gate here (or anywhere in this app): a
  // narrow/ambiguous viewport just gets the same fluid mobile layout a real
  // touch phone gets, never a blocking prompt that assumes one orientation.
  return (
    <>
      {bigScreen ? <Stage><App /></Stage> : <Stage fluid><App /></Stage>}
      {/* Only shown in the genuinely ambiguous zone (no mouse, no touch
          detected at all). A device with a real pointer or touch is never
          asked: the live signal in isBigScreenViewport already answers it
          correctly. This is a small dismissible banner, not a blocking
          gate — see DeviceClassPrompt's own doc comment. */}
      {ambiguous && <DeviceClassPrompt currentlyBigScreen={bigScreen} onChange={setBigScreen} />}
    </>
  );
}
