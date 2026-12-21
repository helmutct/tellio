/**
 * build-icons.mjs — single source of truth for every rasterized brand asset
 * this project ships: Android launcher icons (legacy + adaptive, all 5
 * densities), the Android TV/Google TV banner, PWA/web icons (regular +
 * maskable + Apple touch icon + favicon), and Play Store listing images
 * (hi-res icon + feature graphic).
 *
 * Master art lives in `icon.svg` (the exact brand mark from `src/ui/Mark.tsx`,
 * full-bleed brand gradient + the stacked-screens glyph) — every
 * output below is rasterized straight from vector, so nothing is ever
 * upscaled/blurry and every density is pixel-exact.
 *
 * Design decisions (why things look the way they do):
 *  - Android ADAPTIVE icon background is a FLAT color (`#3B82F6`, the
 *    gradient's midtone), not a gradient PNG — this is Google's own
 *    recommendation: launchers may pan/zoom/mask the background layer
 *    independently of the foreground (parallax on some OEM launchers,
 *    circular/squircle/rounded-square masks on others), and a busy gradient
 *    can look wrong or seasick when that happens. A flat color is always safe.
 *  - Adaptive FOREGROUND is the glyph alone, transparent background, at the
 *    SAME position/scale already used in `icon.svg`/`Mark.tsx` (translate
 *    256,256 → scale 0.78) — its bounding box (≈55% canvas width, ≈44%
 *    height) already sits inside Android's 66%-diameter safe-zone circle, so
 *    no extra shrinking was needed (verified by rendering + visual check).
 *  - The TV banner BAKES IN the wordmark (not just the glyph) — Android TV
 *    banners are shown on the home-screen row with no OS-drawn title text
 *    overlay, so per Google TV's own asset guidance the banner art itself
 *    must carry the app name or the row looks unlabeled.
 *  - PWA "maskable" icons keep all content inside an 80%-radius safe zone
 *    (the maskable-icon spec's safe zone) with the flat brand color filling
 *    all the way to the edge — Android/Chrome may crop a maskable icon to
 *    ANY shape (circle, squircle, teardrop), so content outside that zone
 *    can get clipped.
 *  - The Apple touch icon is fully OPAQUE (iOS renders transparent pixels as
 *    solid BLACK, never as "see-through") and ships with NO baked-in rounded
 *    corners — iOS applies its own corner mask.
 *
 * Run: `node scripts/build-icons.mjs` (also wired into `npm run build:icons`).
 * Requires `sharp` (devDependency) — rasterizes SVG via libvips/librsvg, so
 * output is crisp at any target size with zero external CLI tools needed.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { identity, gradientStops, WORDMARK } from './brand-identity.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

// Brand tokens (kept in sync with src/ui/tokens.ts's `color.accent` family and
// the icon.svg / Mark.tsx gradient stops — NOT imported directly since this
// script runs standalone under plain Node, outside the Vite/TS toolchain).
// A identidade (cor, glifo, nome) vem de um lugar só: `brand-identity.mjs`.
const ID = identity();
const STOPS = gradientStops();
const [W1, W2] = WORDMARK;
const BRAND_MID = ID.solid;
const BRAND_DARK = '#09090b'; // app background (matches manifest/meta theme-color)

// The glyph alone (no background), same position/scale as icon.svg's <g>, on
// a transparent canvas — used for the Android adaptive-icon foreground layer.
function glyphSvg(size) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <g transform="translate(256 256) scale(0.78) translate(-250 -256)">
${ID.glyph}
  </g>
</svg>`);
}

// Full-bleed brand icon (gradient + glyph) — legacy (pre-API-26) launcher
// icons, PWA icons, favicons, Play Store hi-res icon. Identical art to
// icon.svg, just parameterized by output size for crisp direct rasterization.
function fullIconSvg(size) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
      ${STOPS}
    </linearGradient>
    <radialGradient id="hi" cx="0.32" cy="0.04" r="0.95">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.24"/>
      <stop offset="0.6" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
    <filter id="sh" x="-25%" y="-25%" width="150%" height="150%">
      <feDropShadow dx="0" dy="7" stdDeviation="11" flood-color="#2e1065" flood-opacity="0.38"/>
    </filter>
  </defs>
  <rect width="512" height="512" fill="url(#bg)"/>
  <rect width="512" height="512" fill="url(#hi)"/>
  <g filter="url(#sh)" transform="translate(256 256) scale(0.78) translate(-250 -256)">
${ID.glyph}
  </g>
</svg>`);
}

// Same full-bleed art, but ROUNDED (rx=112 of 512, matching Mark.tsx's own
// `<rect rx="112">`) — for surfaces that DON'T apply their own corner mask
// (Apple touch icon; some PWA install surfaces on Android/desktop Chrome).
function roundedIconSvg(size) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
      ${STOPS}
    </linearGradient>
    <clipPath id="clip"><rect width="512" height="512" rx="112"/></clipPath>
  </defs>
  <g clip-path="url(#clip)">
    <rect width="512" height="512" fill="url(#bg)"/>
  </g>
  <g transform="translate(256 256) scale(0.78) translate(-250 -256)">
${ID.glyph}
  </g>
</svg>`);
}

// Maskable PWA icon: brand color fills the ENTIRE canvas (no rounded corners —
// the OS supplies the mask shape), glyph shrunk to fit the 80%-safe-zone the
// maskable-icon spec guarantees is never cropped.
function maskableIconSvg(size) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
      ${STOPS}
    </linearGradient>
  </defs>
  <rect width="512" height="512" fill="url(#bg)"/>
  <g transform="translate(256 256) scale(0.55) translate(-250 -256)">
${ID.glyph}
  </g>
</svg>`);
}

// Android TV / Google TV banner (320x180) — bakes in the wordmark since the
// leanback home-row does not overlay a title on top of the banner art.
function tvBannerSvg() {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="320" y2="180" gradientUnits="userSpaceOnUse">
      ${STOPS}
    </linearGradient>
  </defs>
  <rect width="320" height="180" fill="url(#bg)"/>
  <g transform="translate(58 90) scale(0.155) translate(-250 -256)">
${ID.glyph}
  </g>
  <text x="108" y="${ID.subtitle ? 88 : 99}" font-family="Helvetica, Arial, sans-serif" font-size="30" font-weight="500" fill="#ffffff">${W1}<tspan font-weight="700">${W2}</tspan></text>
  ${ID.subtitle ? `<text x="108" y="118" font-family="Helvetica, Arial, sans-serif" font-size="22" font-weight="500" fill="#ffffff" opacity="0.92">${ID.subtitle}</text>` : ''}
</svg>`);
}

// Play Store feature graphic (1024x500) — wide banner shown at the top of the
// store listing. Same brand gradient + glyph + wordmark, larger canvas.
function featureGraphicSvg() {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" viewBox="0 0 1024 500">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1024" y2="500" gradientUnits="userSpaceOnUse">
      ${STOPS}
    </linearGradient>
  </defs>
  <rect width="1024" height="500" fill="url(#bg)"/>
  <g transform="translate(430 250) scale(0.62) translate(-250 -256)">
${ID.glyph}
  </g>
  <text x="580" y="${ID.subtitle ? 248 : 272}" font-family="Helvetica, Arial, sans-serif" font-size="72" font-weight="500" fill="#ffffff">${W1}<tspan font-weight="700">${W2}</tspan></text>
  ${ID.subtitle ? `<text x="580" y="320" font-family="Helvetica, Arial, sans-serif" font-size="52" font-weight="500" fill="#ffffff" opacity="0.92">${ID.subtitle}</text>` : ''}
</svg>`);
}

// Splash / big logo: the near-black app background, the mark and the name
// under it. Used for the Android launch screen (portrait and landscape, every
// density) and for the 1920×1080 logo the Samsung store asks for.
function splashSvg(w, h) {
  const m = Math.round(Math.min(w, h) * 0.22);  // mark size
  const fs = Math.round(m * 0.42);              // wordmark size
  const top = Math.round(h / 2 - (m + fs * 1.4) / 2);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
      ${STOPS}
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.42" r="0.6">
      <stop offset="0" stop-color="${BRAND_MID}" stop-opacity="0.22"/>
      <stop offset="1" stop-color="${BRAND_MID}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="${BRAND_DARK}"/>
  <rect width="${w}" height="${h}" fill="url(#glow)"/>
  <svg x="${(w - m) / 2}" y="${top}" width="${m}" height="${m}" viewBox="0 0 512 512">
    <rect width="512" height="512" rx="112" fill="url(#bg)"/>
    <g transform="translate(256 256) scale(0.78) translate(-250 -256)">
${ID.glyph}
    </g>
  </svg>
  <text x="${w / 2}" y="${top + m + fs * 1.35}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="${fs}" font-weight="500" fill="#ffffff">${W1}<tspan font-weight="700" fill="#C4B5FD">${W2}</tspan></text>
</svg>`);
}

async function toPng(svgBuf, outPath, size) {
  mkdirSync(dirname(outPath), { recursive: true });
  await sharp(svgBuf, { density: 384 }).resize(size, size).png().toFile(outPath);
}
async function toPngWH(svgBuf, outPath, w, h) {
  mkdirSync(dirname(outPath), { recursive: true });
  await sharp(svgBuf, { density: 384 }).resize(w, h).png().toFile(outPath);
}

const ANDROID_RES = join(root, 'android/app/src/main/res');
// Density → legacy icon px, adaptive foreground px (108dp canvas per density).
const DENSITIES = {
  mdpi: { legacy: 48, fg: 108 },
  hdpi: { legacy: 72, fg: 162 },
  xhdpi: { legacy: 96, fg: 216 },
  xxhdpi: { legacy: 144, fg: 324 },
  xxxhdpi: { legacy: 192, fg: 432 },
};

async function main() {
  // --- Android legacy + adaptive launcher icons, all 5 densities ---------
  for (const [density, { legacy, fg }] of Object.entries(DENSITIES)) {
    const dir = join(ANDROID_RES, `mipmap-${density}`);
    await toPng(fullIconSvg(legacy), join(dir, 'ic_launcher.png'), legacy);
    await toPng(fullIconSvg(legacy), join(dir, 'ic_launcher_round.png'), legacy);
    await toPng(glyphSvg(fg), join(dir, 'ic_launcher_foreground.png'), fg);
  }
  // Adaptive-icon background: flat brand color (see module docstring for why
  // not a gradient PNG) — already referenced by mipmap-anydpi-v26/*.xml.
  writeFileSync(
    join(ANDROID_RES, 'values/ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BRAND_MID}</color>\n</resources>\n`,
  );
  console.log('[build-icons] ✓ Android launcher icons (5 densities × legacy+round+adaptive-fg)');

  // --- Android TV / Google TV banner --------------------------------------
  await toPngWH(tvBannerSvg(), join(ANDROID_RES, 'drawable-nodpi/tv_banner.png'), 320, 180);
  console.log('[build-icons] ✓ TV banner (320×180, drawable-nodpi)');

  // --- PWA / web icons -----------------------------------------------------
  const pub = join(root, 'public-web');
  await toPng(fullIconSvg(512), join(pub, 'icon.png'), 512); // unchanged content, re-rasterized for parity
  await toPng(fullIconSvg(192), join(pub, 'icon-192.png'), 192);
  await toPng(maskableIconSvg(512), join(pub, 'icon-maskable-512.png'), 512);
  await toPng(maskableIconSvg(192), join(pub, 'icon-maskable-192.png'), 192);
  await toPng(roundedIconSvg(180), join(pub, 'apple-touch-icon.png'), 180);
  await toPng(fullIconSvg(32), join(pub, 'favicon-32.png'), 32);
  await toPng(fullIconSvg(16), join(pub, 'favicon-16.png'), 16);
  console.log('[build-icons] ✓ PWA/web icons (regular, maskable, apple-touch, favicons)');

  // --- Play Store listing assets ------------------------------------------
  const store = join(root, 'store-assets/android');
  await toPng(fullIconSvg(512), join(store, 'play-icon-512.png'), 512);
  await toPngWH(featureGraphicSvg(), join(store, 'feature-graphic-1024x500.png'), 1024, 500);
  await toPngWH(tvBannerSvg(), join(store, 'tv-banner-320x180.png'), 320, 180);
  console.log('[build-icons] ✓ Play Store listing assets (hi-res icon, feature graphic, TV banner copy)');

  // --- Master SVGs (the files a person opens to see the logo) -------------
  writeFileSync(join(root, 'icon.svg'), fullIconSvg(512));
  writeFileSync(join(root, 'public-web/icon.svg'), fullIconSvg(512));

  // --- Android launch screen, portrait and landscape, every density -------
  const SPLASH = {
    '': [480, 320],
    'land-mdpi': [480, 320], 'land-hdpi': [800, 480], 'land-xhdpi': [1280, 720], 'land-xxhdpi': [1600, 960], 'land-xxxhdpi': [1920, 1280],
    'port-mdpi': [320, 480], 'port-hdpi': [480, 800], 'port-xhdpi': [720, 1280], 'port-xxhdpi': [960, 1600], 'port-xxxhdpi': [1280, 1920],
  };
  for (const [q, [w, h]] of Object.entries(SPLASH)) {
    await toPngWH(splashSvg(w, h), join(ANDROID_RES, q ? `drawable-${q}` : 'drawable', 'splash.png'), w, h);
  }
  console.log('[build-icons] ✓ Android launch screens (11)');

  // --- Samsung store (the Tizen build is kept, not shipped) ---------------
  const tz = join(root, 'store-assets');
  await toPng(fullIconSvg(512), join(tz, 'icon-512x512.png'), 512);
  await sharp(fullIconSvg(423), { density: 384 }).resize(423, 423)
    .extend({ left: 44, right: 45, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toFile(join(tz, 'icon-512x423.png'));
  await toPngWH(splashSvg(1920, 1080), join(tz, 'logo-1920x1080.png'), 1920, 1080);
  console.log('[build-icons] ✓ Samsung store assets');

  console.log('[build-icons] done.');
}

main().catch((e) => { console.error(e); process.exit(1); });
