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

Big IPTV lists, with tens of thousands of movies and series, freeze many
players. Tellio loads only what's on screen, so it stays fast with any size.

> **Tellio has no content.** You use your own list, from a provider that has
> the right to stream what it offers.

## Features

- **Live TV, movies and series**, with guide, catch-up, "continue watching" and favourites.
- **Xtream Codes or M3U** lists.
- **Set up from your phone**: scan a QR code on the TV and paste your list there.
- **Your phone is the remote**, including typing into search.
- **Posters, cast and trailers from TMDB** (optional, with your own free key).
- **One card per title**: dubbed, subtitled and 4K copies are grouped.
- **8 languages.** No account, no ads, no tracking: your list never leaves the device.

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

Tellio needs Android 7 or newer and isn't in the app stores.

### Android TV and Google TV

1. In the Play Store on the TV, install **Downloader** by AFTVnews (free).
2. Open Downloader, type the code **8612449** and choose **Load**.
3. The first time, the TV blocks the install. Choose **Settings** and turn on
   **Downloader**. If the list is empty, the switch is in
   **Settings › Privacy › Security & restrictions › Unknown sources**.
4. Go back to Downloader, load the code again and choose **Install**.

### Fire TV

1. Install **Downloader** from the Fire TV home screen.
2. In **Settings › My Fire TV › Developer Options**, turn on
   **Install Unknown Apps** for Downloader.
3. Open Downloader, type **8612449**, choose **Load**, then **Install**.

Works on Fire OS 6 to 8. Not tested yet: reports are welcome.

### Phone

Open the [latest release](../../releases/latest) on the phone and tap
**tellio.apk**.

### Updating

Repeat the same steps: the code always gets the newest version, and your list
stays. For automatic updates, add `https://github.com/helmutct/tellio` to
[Obtainium](https://github.com/ImranR98/Obtainium).

<details>
<summary>If something goes wrong</summary>

- **Downloader isn't in the Unknown sources list**: turn on developer mode
  (**Settings › System › About**, press OK on the build number seven times).
  On Fire TV, press OK seven times on the device name in **About**.
- **"App not installed"**: another copy of Tellio, from a different source, is
  already installed. Uninstall it first.
- **Play Protect warns about the app**: choose **More details › Install
  anyway**. Tellio isn't in the Play Store, so Google doesn't know it.
- **Install with adb**: `adb install -r tellio.apk`, using the file from the
  [latest release](../../releases/latest).

</details>

## Add your list

When Tellio opens, the TV shows a QR code. Scan it with your phone and paste
your list there:

- an **Xtream Codes** link or server, username and password, which most
  providers give and which brings the most (guide, catch-up, posters);
- or an **M3U** link.

Stalker (MAC address) portals are not supported.

## Contributing

Contributions are welcome, especially from anyone with a Samsung (Tizen) TV.
[CONTRIBUTING.md](CONTRIBUTING.md) shows how to run the app with a demo list,
build it and test it. Never paste a real list link in an issue.

## Credits and license

This product uses the TMDB API but is not endorsed or certified by TMDB.
Demo content: [Blender Studio](https://studio.blender.org/films/) open movies
(CC BY), public-domain films, and *Pioneer One* (CC BY-NC-SA). Test streams
from Mux and Apple.

Licensed under [GPL-3.0-or-later](LICENSE).
