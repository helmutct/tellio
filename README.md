<p align="center">
  <img src="store-assets/android/feature-graphic-1024x500.png" alt="Tellio" width="560">
</p>

<p align="center">
  <b>An IPTV player for Android TV and phones, built for big lists.</b><br>
  Free and open source. No account, no activation fee, no ads, no tracking.
</p>

<p align="center">
  <a href="../../releases/latest"><img src="https://img.shields.io/github/v/release/helmutct/tellio?label=download&color=8B5CF6" alt="Download"></a>
  <a href="../../actions/workflows/ci.yml"><img src="https://github.com/helmutct/tellio/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/Android%20TV%20%C2%B7%20phone-Android%207%2B-3DDC84" alt="Android 7+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-blue" alt="GPL-3.0"></a>
</p>

<p align="center">
  <img src="docs/screenshots/home.jpg" alt="Home screen" width="860">
</p>

Lists with 150,000 items are common, and most of those items are series
episodes. Players that load the whole list as if it were channels, like Kodi's
IPTV Simple Client, can freeze on them. Tellio asks the provider only for what is
on screen: the series list, then the episodes of the series you open. Movies
and series are indexed on the device once a day, so search stays instant.

> **Tellio has no content.** It ships with no channels, lists or links. You use
> your own list, from a provider that has the right to stream what it offers.

## Features

- **Live TV, movies and series**, with a programme guide, catch-up where the provider offers it, "continue watching" and favourites.
- **Xtream Codes or M3U.** Paste either link; movies and series in an M3U list get their own screens too.
- **Series that work**: seasons, episodes, next episode and resume.
- **Set up from your phone.** The TV shows a QR code; scan it, paste your list link on the phone, done. No typing with the remote.
- **Your phone is the remote**: arrows, OK, back, play/pause, ±10 s, channel ±, volume, and typing into the TV's search.
- **Details from TMDB**, optional and with your own free key: cast, ratings, trailers, episode photos, actor pages and similar titles, showing only what exists in your list.
- **One card per title.** Dubbed, subtitled and 4K copies of the same film are grouped.
- **8 languages**: English, Portuguese, Spanish, French, German, Hindi, Japanese, Korean. Adult categories are hidden by default.
- **Private by design.** No Tellio server or account: the app talks only to your provider and TMDB, and your list never leaves the device. See [SECURITY.md](SECURITY.md).

<table>
  <tr>
    <td><img src="docs/screenshots/movies.jpg" alt="Movies"></td>
    <td><img src="docs/screenshots/series.jpg" alt="A series"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/guide.jpg" alt="Programme guide"></td>
    <td><img src="docs/screenshots/live.jpg" alt="Live TV on an Android TV"></td>
  </tr>
</table>

<sub>Screenshots use the built-in demo panel: Blender Studio's open movies, public-domain films and the Creative Commons series <i>Pioneer One</i>. Posters from TMDB.</sub>

## Install

Download the APK from [the latest release](../../releases/latest). One APK
serves Android TV and phones (Android 7 or newer).

To get updates automatically, use [Obtainium](https://github.com/ImranR98/Obtainium),
a free app that installs and updates apps straight from their GitHub releases:
in Obtainium, tap **Add App**, paste `https://github.com/helmutct/tellio` and
tap **Add**.

On a TV, the easiest way is to sideload with `adb` from a computer on the same
network (turn on developer options and network debugging on the TV first):

```bash
adb connect <tv-ip>:5555
adb install tellio.apk
```

Tellio takes two kinds of list:

- **An Xtream Codes panel**, which is what most IPTV providers use: a link like
  `http://host:port/get.php?username=…&password=…`, or the server, username and
  password. This gives the most: guide, catch-up and the provider's posters.
- **An M3U list link** (`.m3u`, `.m3u8` or any address that returns one). Live
  channels, movies and series all work: episodes named like `S01E02` are grouped
  into series with seasons. The guide comes from the XMLTV file the list names
  in its `url-tvg` header, gzipped or not. Lists saved in Latin-1 keep their
  accents. If the list's addresses turn out to be from an Xtream panel, Tellio
  uses the panel instead.

Stalker portals (the kind made for MAG set-top boxes, which log in with a MAC address) are not supported.

### Amazon Fire TV

Fire TV sticks and Fire TV smart TVs with Fire OS 6, 7 or 8 (2018 and later) can
install the APK: turn on **Apps from Unknown Sources** for the Downloader app,
then open the APK link from the latest release in Downloader. Older sticks on
Fire OS 5, and the Vega OS sticks sold since late 2025, can't install APKs.
Fire TV is not tested yet; changing the TV volume from the phone may not work
there. Reports are welcome.

## Try it without a list

The repository has a demo panel with legal content, so you can run the app
without an IPTV subscription:

```bash
npm ci
npm run demo        # the demo panel, prints a list link
npm run dev:web     # the app, http://localhost:5173
```

Paste the link the demo prints into the app. The demo also works on a TV or
phone on the same Wi-Fi, using the second link it prints. The same content is
also served as an M3U list with an XMLTV guide, at the third link.

In a desktop browser you can browse every screen, but video plays in the
Android app only.

## Build

You need Node 22 and npm 11. For the APK, also JDK 21 and the Android SDK.

```bash
npm run build:web          # checks, type check, lint, unit tests, web bundle
npx cap sync android
cd android && ./gradlew assembleDebug
# android/app/build/outputs/apk/debug/app-debug.apk
```

A release build (`npm run build:apk`) needs your own signing key in
`android/app/tellio-release.jks`, with its password in
`android/keystore.properties` as `TELLIO_KEYSTORE_PASSWORD=…`. Both are
ignored by git.

### Samsung TVs (Tizen) — help wanted

There is also a Samsung Tizen build (`npm run build`). It compiles and passes
the tests, but it has not run on a Samsung TV since Tellio stopped using a
server. It also lacks the QR set-up and the phone remote, which today exist
only in the Android app, so on Tizen the list is typed with the TV remote.

Samsung only installs apps from outside its store in developer mode, with a
certificate made for that TV, so there is no ready-made `.wgt` to download.
If you have a Samsung TV and the Tizen SDK, try it and open an issue or a pull
request with what you find.

## Contributing

Contributions are welcome. This is a spare-time project, so replies can be
slow. Read [CONTRIBUTING.md](CONTRIBUTING.md) first; the short version: run the
demo, keep the checks green, and **never paste a real list link in an issue**.

## Credits

This product uses the TMDB API but is not endorsed or certified by TMDB.
Each user brings their own TMDB key; the free key is for non-commercial use.

Demo content: [Blender Studio](https://studio.blender.org/films/) open movies
(CC BY), public-domain films, and *Pioneer One* (CC BY-NC-SA). Test streams
from Mux and Apple.

## License

[GPL-3.0-or-later](LICENSE). You can use, study, change and share Tellio; if
you distribute a changed version, its source must be open under the same
license.
