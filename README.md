<p align="center">
  <img src="store-assets/android/feature-graphic-1024x500.png" alt="Tellio" width="640">
</p>

# Tellio

An IPTV player for Android TV and Android phones, built for **big lists**.

Lists with 150,000 items are common, and most of those items are series
episodes. Players that load the whole list as if it were channels freeze or
crash on them. Tellio asks the provider only for what is on screen: the
series list, then the episodes of the series you open. Movies and series are
indexed on the device once a day, so search stays instant.

> **Tellio has no content.** It ships with no channels, lists or links. You use
> your own list, from a provider that has the right to stream what it offers.

## What it does

- **Live TV, movies and series**, with a programme guide, catch-up where the
  provider offers it, "continue watching" and favourites.
- **Series that work**: seasons, episodes, next episode and resume.
- **Set up from your phone.** The TV shows a QR code. Scan it on the same Wi-Fi,
  paste your list link (or type server, user and password on your phone's
  keyboard) and the TV logs in. Typing on a TV remote is no longer needed.
- **Your phone becomes the remote**: arrows, OK, back, play/pause, ±10 s,
  channel ±, volume, and typing into the TV's search.
- **Details from TMDB** (optional, with your own free key): synopsis, cast,
  ratings, trailers, episode photos, actor pages and similar titles, showing
  only what exists in your list. Without a key the app uses the provider's
  data and keeps working.
- **One version per title.** Dubbed, subtitled and 4K copies of the same film
  are grouped into a single card.
- Interface in English, Portuguese, Spanish, French, German, Hindi, Japanese
  and Korean. Adult categories are hidden by default.

## No server

There is no Tellio account and no Tellio server. The app talks straight to your
provider and, if you add a key, to TMDB. Your list (including its password)
stays in the app's private storage on each device and is never written to logs,
error messages or URLs.

The phone page is served by the TV itself, only on your home network and only
while the app is open. The QR code carries a random 256-bit key after the `#`
of the address, which browsers never send. Everything between the phone and the
TV is encrypted with it (XChaCha20-Poly1305). Each code works once, for 10
minutes, and you can remove paired phones in Settings.

One limit to know: the page itself arrives over plain `http` on your LAN.
Someone who only listens to your Wi-Fi reads nothing, but someone who already
controls your network could tamper with the page. Without a server or a
certificate, a web page cannot rule that out.

## Supported lists

Panels that speak the **Xtream Codes API**, which is what most IPTV providers
use (a link like `http://host:port/get.php?username=…&password=…`). Standalone
`.m3u` files are not supported yet.

## Install

Grab the APK from [Releases](../../releases) and install it on your Android TV
or phone (Android 7 or newer). One APK serves both.

On a TV, the easiest way is to sideload with `adb`:

```bash
adb connect <tv-ip>:5555
adb install tellio.apk
```

## Build

You need Node 22 and npm 11. For the APK, also JDK 21 and the Android SDK.

```bash
npm ci
npm run dev:web          # the app in your browser, http://localhost:5173
npm run build:web        # checks, type check, lint, unit tests and the web bundle
```

Android:

```bash
export ANDROID_HOME=/path/to/android-sdk
export JAVA_HOME=/path/to/jdk-21
npm run build:web && npx cap sync android
cd android && ./gradlew assembleDebug
# android/app/build/outputs/apk/debug/app-debug.apk
```

A release build (`npm run build:apk`) needs your own signing key in
`android/app/tellio-release.jks`, with its password in
`android/keystore.properties` as `TELLIO_KEYSTORE_PASSWORD=…`. Both are ignored
by git. Keep a copy somewhere safe: Android only accepts an update signed with
the same key.

To regenerate every icon, banner and launch screen after changing the logo
(`scripts/brand-identity.mjs` and `src/ui/Mark.tsx`), run `npm run build:icons`.

There is also a Samsung Tizen build (`npm run build`). It compiles and passes
the tests, but it is not tested on a TV and cannot use the phone remote,
because Tizen apps cannot open a local server.

## Credits

This product uses the TMDB API but is not endorsed or certified by TMDB.
Each user brings their own TMDB key; the free key is for non-commercial use.

## License

[MIT](LICENSE)
