# Tellio — a TV, o telefone e o navegador

Guia de plataforma e modelo de entrada deste app, para quem (pessoa ou agente)
for mexer no código.

**Não há servidor.** O app fala direto com o provedor IPTV da pessoa
(`src/lib/provedor/`) e, se houver chave, com o TMDB. O celular vira controle por
um servidor pequeno dentro do app da TV (`src/lib/controle/`, `src/controle/` é a
página que ela entrega). `semServidor.test.ts` proíbe endereço de nuvem no código.

Tellio ships from ONE codebase to genuinely different device shapes, each
with its OWN input model. Every navigation/UX decision in `src/` must
route through the runtime helpers in `webShell/deviceClass.ts` — never a
bare build-time flag or a hardcoded CSS breakpoint — because the same bundle
(`build:web`) runs on a phone, a desktop browser, AND inside the Android
Capacitor app on either a phone or a real TV.

| Platform | Input | Detection | QR code? | On-screen keyboard? | Notes |
|---|---|---|---|---|---|
| **Tizen TV** (Samsung, native build) | Remote control only (D-pad + OK/Back) | `hasTizenAvplay()` — always wins first | **Yes** — pairing + "open on your phone" fallbacks. No keyboard/mouse to type a login/URL on the TV itself. | **Yes** — `hasNativeTextInput()` is false; the D-pad grid keyboard in Search exists only because there's no way to summon a native IME. | Own build (`npm run build`), own platform constant — never confused with the `web` bundle. |
| **Android TV / Google TV** (installed APK, real TV hardware) | Remote control (D-pad) | Native `UiModeManager` check (`lib/androidTv.ts` → `setAndroidTvOverride(true)`), NOT touch/pointer heuristics — Android WebViews report touch capability almost universally, real hardware or not | **Yes**, same as Tizen | **Yes**, same as Tizen | Ships the IDENTICAL `web` bundle as the phone APK/PWA — `isRealTv()`/`isBrowserWeb()` are what tell it apart from a phone, never `__TELLIO_PLATFORM__`. |
| **Android phone/tablet** (installed APK) | Touch + gestures | `setAndroidTvOverride(false)` (native signal) | **No** — the phone IS the device, scanning a code that opens on itself is a dead end | **No** — the OS's own IME pops up on any `<input>` tap | Same `web` bundle as TV. |
| **Desktop/laptop browser** (web/PWA) | Mouse/trackpad + real keyboard | `hasPrecisePointer()` (`pointer: fine` + `hover: hover`) | **No** | **No** | Highest-confidence signal in the whole system — a real pointer always wins over stored overrides and touch heuristics. |
| **Phone/tablet browser** (web/PWA, not installed) | Touch + gestures, any orientation | `hasTouch()` (`maxTouchPoints`/`pointer: coarse`), width-agnostic — a phone already in landscape must not be told to rotate | **No** | **No** | Identical rules to the Android APK phone case — same code path, `androidTvOverride` just stays `null` here. |

**Golden rules for any new feature:**
1. Never gate a "real browser" affordance (Web Share, address bar, "open in a
   new tab", copy-link) on a bare `__TELLIO_PLATFORM__ === 'web'`/`IS_WEB`
   check — that's ALSO true on a real Android TV. Use `isBrowserWeb()`.
2. Never gate a "hand off to your phone" affordance (QR code, "scan to
   continue") on `isBigScreenViewport()` — its `isTouchLandscape()` branch
   returns `true` for a phone simply held in landscape (the normal way to
   watch video), which shows a phone a QR code pointing at itself. Use
   `canHandOffToPhone()` (`!isTouchMobile()`) instead.
3. A lista tem usuário e senha: nunca em log, mensagem de erro, URL da página ou
   teste. Endereço de vídeo é montado só na hora de tocar.
4. The on-screen D-pad keyboard (Search) exists ONLY for `!hasNativeTextInput()`
   (Tizen or a TV-classified browser) — never show it on desktop/phone/tablet,
   they all have their own way to type already.
5. For anything that varies by SIZE (not just phone-vs-TV), reach for
   `useViewportTier()` (phone/tablet × portrait/landscape, reactive to
   resize/rotation) instead of a one-off `window.innerWidth` breakpoint —
   `isTouchMobile()`/`isRealTv()` are static capability checks, not a live
   layout size.
6. A release carries exactly two assets: `tellio.apk` and `tellio.apk.sha256`.
   The README's install steps, Downloader and Obtainium all use
   `releases/latest/download/tellio.apk`, so the name never carries a version,
   and a second APK makes Obtainium ask which one to install.
