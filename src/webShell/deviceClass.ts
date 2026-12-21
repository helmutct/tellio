import { hasTizenAvplay } from '../player/createPlayer';

const DEVICE_CLASS_KEY = 'tellio-device-class';

/** Authoritative Android-TV-vs-phone signal, set ONCE at boot from
 *  `lib/androidTv.ts`'s `detectAndroidTv()` (native `UiModeManager` check),
 *  before any of this module's other exports are first consulted (see
 *  `main.tsx`). `null` on every platform except a native Android build —
 *  Tizen and plain web/PWA browsers are unaffected and keep resolving
 *  through the touch/pointer heuristics below exactly as before. Non-null
 *  short-circuits those heuristics everywhere in this file, because Android
 *  WebViews almost universally report touch capability regardless of
 *  whether the real hardware has a touchscreen (see the native plugin's own
 *  doc comment for why the heuristics alone are unreliable there). */
let androidTvOverride: boolean | null = null;

/** Called once from `main.tsx`'s async bootstrap, before `App`/`WebShellGate`
 *  (and therefore every module-scope `const FLUID = isTouchMobile()`-style
 *  read across the codebase) are evaluated. */
export function setAndroidTvOverride(isTv: boolean | null): void {
  androidTvOverride = isTv;
}

export function readStoredDeviceClass(): 'tv' | 'mobile' | null {
  try {
    const raw = window.localStorage.getItem(DEVICE_CLASS_KEY);
    return raw === 'tv' || raw === 'mobile' ? raw : null;
  } catch {
    return null;
  }
}

/** Persist the user's explicit first-run answer ("Estou numa TV?"). Only
 *  consulted in the genuinely ambiguous zone — see `isDeviceClassAmbiguous` —
 *  so it can never override a live, high-confidence signal (a real mouse, or
 *  a touch device currently held in landscape). */
export function setStoredDeviceClass(cls: 'tv' | 'mobile'): void {
  try { window.localStorage.setItem(DEVICE_CLASS_KEY, cls); } catch { /* quota */ }
}

export function clearStoredDeviceClass(): void {
  try { window.localStorage.removeItem(DEVICE_CLASS_KEY); } catch { /* noop */ }
}

/** A real mouse/trackpad (precise pointer + hover) — a laptop, desktop, or a
 *  2-in-1 with its keyboard attached. Never a phone, tablet, or TV remote. */
export function hasPrecisePointer(): boolean {
  try {
    return window.matchMedia('(pointer: fine)').matches && window.matchMedia('(hover: hover)').matches;
  } catch {
    return false;
  }
}

/** Any touch capability at all — phone, tablet, touch-screen laptop. */
function hasTouch(): boolean {
  try {
    return navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

/** True when THIS device already has its OWN way to type — a real keyboard
 *  (mouse/trackpad implies one's attached) or a touchscreen (which summons
 *  the OS's native IME the instant a text `<input>` is tapped). Used to hide
 *  the Search screen's on-screen D-pad keyboard grid on desktop/phone/tablet
 *  — it exists ONLY for remote-only TV input (old Tizen/Chromium-69 can't
 *  summon its native IME from a web app), so clicking one letter at a time is
 *  pure friction anywhere else. `hasTizenAvplay()` is checked FIRST and wins
 *  outright: some TV browsers misreport `pointer: coarse` for the remote's
 *  D-pad (which would otherwise look like "touch"), so real Tizen hardware
 *  must never be talked out of showing the grid by that false signal. */
export function hasNativeTextInput(): boolean {
  if (androidTvOverride !== null) return !androidTvOverride;
  if (hasTizenAvplay()) return false;
  return hasPrecisePointer() || hasTouch();
}

/** A touch device CURRENTLY held in landscape. Deliberately width-agnostic —
 *  every real phone's landscape width (usually 700-950px) is well under the
 *  1024px the old heuristic required, which made the "rotate to landscape"
 *  prompt impossible to satisfy: phones were already landscape and still got
 *  told to rotate. The Stage canvas (1920×1080) scales to fit ANY viewport
 *  size, so there's no technical floor — only orientation matters here. */
function isTouchLandscape(): boolean {
  return hasTouch() && window.innerWidth > window.innerHeight;
}

/** Large-viewport fallback for browsers with no reliable pointer/touch
 *  signal at all (some smart-TV / set-top-box browsers don't expose
 *  `pointer`/`hover` media features) — real TV resolutions (1280/1920/3840)
 *  comfortably clear this, ordinary phones and tablets never do. */
function isWideViewport(): boolean {
  return window.innerWidth >= 1024;
}

/** True only when NEITHER a precise pointer NOR any touch signal is
 *  detected — the sole remaining case the viewport heuristic can't resolve
 *  with confidence (an unusual embedded/TV browser). This is the ONLY zone
 *  where `readStoredDeviceClass()` is consulted, so a stored answer can
 *  never contradict a live signal and trap a real desktop or a rotated
 *  phone on the portrait-only redirect. */
export function isDeviceClassAmbiguous(): boolean {
  // A native Android build (TV or phone) always has a definitive native
  // answer — never genuinely ambiguous.
  if (androidTvOverride !== null) return false;
  if (hasTizenAvplay()) return false;
  return !hasPrecisePointer() && !hasTouch();
}

/** True for a touch-primary device — phone or tablet, whether inside the
 *  installed Capacitor app (Android) or a plain mobile browser — in EITHER
 *  orientation. This is the one signal that puts the UI into "fluid" layout
 *  mode (see `webShell/Stage.tsx` + `webShell/useFluid.ts`): real responsive
 *  CSS at the device's native resolution, instead of the fixed-scale
 *  1920×1080 TV canvas every other device class renders inside. A real mouse
 *  (`hasPrecisePointer`) or a genuine TV panel always wins over this, so a
 *  laptop's touchscreen or a TV browser misreporting touch never triggers it. */
export function isTouchMobile(): boolean {
  if (androidTvOverride !== null) return !androidTvOverride;
  if (hasTizenAvplay()) return false;
  if (hasPrecisePointer()) return false;
  return hasTouch();
}

export function isBigScreenViewport(): boolean {
  // A native Android build (TV or phone) has a definitive native answer,
  // same priority as the Tizen check right below.
  if (androidTvOverride !== null) return androidTvOverride;

  // A real Tizen panel is unambiguously a TV regardless of viewport/override —
  // this only matters if the web bundle somehow loads on-device (createPlayer
  // already routes to AvplayPlayer either way; this just keeps the UI consistent).
  if (hasTizenAvplay()) return true;

  // High-confidence LIVE signals always win, before any stored override is
  // even consulted: a mouse/trackpad means "desktop" regardless of window
  // size (fixes small windowed browsers being told to "rotate your phone"),
  // and a touch device in landscape means "show the Web TV UI now" regardless
  // of absolute width (fixes real phones being told to rotate while already
  // rotated — see isTouchLandscape's comment).
  if (hasPrecisePointer()) return true;
  if (isTouchLandscape()) return true;

  const override = readStoredDeviceClass();
  if (override === 'tv') return true;
  if (override === 'mobile') return false;

  return isWideViewport();
}

/**
 * Só um aparelho em que não dá para digitar direito: a Samsung, uma Android TV, ou
 * um navegador que a pessoa declarou ser TV. Quem tem mouse ou toque nunca é TV.
 */
export function isRealTv(): boolean {
  if (androidTvOverride !== null) return androidTvOverride;
  if (hasTizenAvplay()) return true;
  if (!isDeviceClassAmbiguous()) return false;
  return readStoredDeviceClass() === 'tv';
}

/**
 * True only for a genuine "this is a normal browser tab/window" experience —
 * the plain PWA on phone/desktop/tablet, or (since it ships the IDENTICAL
 * `build:web` bundle — there is no separate "android" build-time platform
 * constant, see `env.d.ts`) the Android Capacitor app running on a PHONE.
 * False for Tizen AND for a real Android TV/Google TV box, even though both
 * also resolve `__TELLIO_PLATFORM__ === 'web'` at build time.
 *
 * USE THIS — never a bare `__TELLIO_PLATFORM__ === 'web'`/`IS_WEB` check —
 * for anything that assumes real-browser affordances a TV genuinely does not
 * have: the Web Share API, a URL/address bar the user could paste a link
 * into, "open this in a new tab", copy-link-to-clipboard as a meaningful
 * action, etc. A bare `IS_WEB` check silently also matches Android TV,
 * because Android ships the same bundle as the phone/desktop web build.
 *
 * Found missing in 3 separate places on 2026-07-22, all the same mistake:
 * `PairScreen`'s "Continue on this device" button (showed on a friend's real
 * Android TV, where it's meaningless — no tab to continue in), and
 * `ShareButton`'s two call sites (`TitleScreen`/`ActorScreen`) — the
 * component's own doc comment correctly reasoned "no address bar on Tizen"
 * but used `IS_WEB` alone, which doesn't exclude Android TV the same way.
 * Consolidated here so future features only have ONE place to get this
 * right, instead of re-deriving the same `IS_WEB && !isRealTv()` logic (or
 * forgetting the second half) at each new call site.
 */
export function isBrowserWeb(): boolean {
  return __TELLIO_PLATFORM__ === 'web' && !isRealTv();
}

/**
 * True for a device it makes sense to hand off TO a phone from — a real TV
 * (Tizen/Android TV) or a desktop/laptop with a mouse/trackpad. False for a
 * phone or tablet itself, in EITHER orientation.
 *
 * Deliberately NOT `isBigScreenViewport()`: that helper's `isTouchLandscape()`
 * branch exists for a different question ("should the big-screen Web TV UI
 * show now instead of the portrait-only redirect?") and returns `true` for a
 * touch device simply held in landscape — which is exactly wrong here. Found
 * 2026-07-22: `browserVideo.ts`'s codec-failure fallback ("this browser can't
 * decode this stream — scan with your phone instead") used
 * `isBigScreenViewport()`, so a phone/tablet playing a channel while ALREADY
 * in landscape (the normal way to watch video) saw a QR code offering to open
 * the same stream on... itself. Use this helper for any "can't play here,
 * continue on your phone" affordance instead.
 */
export function canHandOffToPhone(): boolean {
  return !isTouchMobile();
}

export function subscribeDeviceClass(cb: (isBigScreen: boolean) => void): () => void {
  const notify = () => cb(isBigScreenViewport());
  window.addEventListener('resize', notify);
  window.addEventListener('orientationchange', notify);
  return () => {
    window.removeEventListener('resize', notify);
    window.removeEventListener('orientationchange', notify);
  };
}
