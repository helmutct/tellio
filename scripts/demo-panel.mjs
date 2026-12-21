#!/usr/bin/env node
/**
 * A demo Xtream Codes panel, so anyone can run Tellio without an IPTV list.
 *
 *   npm run demo                # http://localhost:8899, user "demo", password "demo"
 *   npm run demo -- --port 9000
 *
 * Then, in the app, use the list link printed below (or server address
 * `http://<this computer's IP>:8899`, user `demo`, password `demo`). It listens
 * on every interface, so a TV or phone on the same Wi-Fi can use it too.
 *
 * THE CATALOGUE IS LEGAL TO SHOW: Blender Studio's open movies (Creative
 * Commons Attribution), films in the US public domain, and Pioneer One, a series
 * released under Creative Commons. Posters come from TMDB's image server. Every
 * title PLAYS a public test stream (a Big Buck Bunny or Tears of Steel clip,
 * Apple's test pattern, or a 10-second MP4 clip from test-videos.co.uk), not
 * the film itself: this is a demo of the app, not a source of content.
 *
 * Zero dependencies, plain Node. It answers the ten panel actions the app uses
 * (see `src/lib/provedor/xtream.ts`) and sends CORS headers, so the browser
 * build (`npm run dev:web`) can talk to it.
 *
 * It also serves the same catalogue as a plain M3U list, `/demo.m3u`, with an
 * XMLTV guide (`/epg.xml.gz`). `/demo.m3u?charset=latin1` sends it in
 * Windows-1252 without saying so, the way many real lists do, to test that
 * accents survive.
 */
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { gzipSync } from 'node:zlib';

const arg = process.argv.indexOf('--port');
const PORT = Number(arg > 0 ? process.argv[arg + 1] : process.env.PORT) || 8899;
const USER = 'demo';
const PASS = 'demo';

const IMG = 'https://image.tmdb.org/t/p';
const STREAMS = {
  bunny: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
  steel: 'https://test-streams.mux.dev/tos_ismc/main.m3u8',
  bars: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_ts/master.m3u8',
};
// The M3U list's movies and episodes are files, as in real lists: 10-second MP4 clips.
const FILES = [
  'https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/720/Big_Buck_Bunny_720_10s_1MB.mp4',
  'https://test-videos.co.uk/vids/sintel/mp4/h264/720/Sintel_720_10s_1MB.mp4',
];

const VOD_CATEGORIES = [
  { category_id: '1', category_name: 'Open Movies (Blender Studio)' },
  { category_id: '2', category_name: 'Silent Classics' },
  { category_id: '3', category_name: 'Classic Cinema' },
];

// [title, year, category, TMDB id, poster, backdrop, rating, plot]
const FILMS = [
  ['Big Buck Bunny', 2008, '1', 10378, '/i9jJzvoXET4D9pOkoEwncSdNNER.jpg', '/xtdybjRRZ15mCrPOvEld305myys.jpg', 6.5, 'A gentle giant rabbit takes revenge on three bullying rodents.'],
  ['Sintel', 2010, '1', 45745, '/l98Zns4oQe1BSvbF4hJ8oL6VSf0.jpg', '/msqeiEyIRpPAtrCeRGFNZQ9tkJL.jpg', 7.3, 'A lonely young woman searches the world for the baby dragon she raised.'],
  ['Tears of Steel', 2012, '1', 133701, '/8qy3jRmaHR7f8VZh3iXCqCWfFsH.jpg', '/fOy6SL5Zs2PFcNXwqEPIDPrLB1q.jpg', 5.7, 'In a future Amsterdam, scientists try to save the world from robots by revisiting a breakup.'],
  ['Elephants Dream', 2006, '1', 9761, '/9zROtU9TkpZQrOuEaMAp68FOWLK.jpg', '/9bJDwuhza19HQcYA99FeslLYmUm.jpg', 5.8, 'Two men explore a strange, endless machine, and see it very differently.'],
  ['Cosmos Laundromat', 2015, '1', 358332, '/5ZXi0oitpEgAdoJglFTc5SZF9nt.jpg', '/f2wABsgj2lIR2dkDEfBZX8p4Iyk.jpg', 6.4, 'A suicidal sheep is offered a life-altering deal by a mysterious salesman.'],
  ['Spring', 2019, '1', 593048, '/g5dSJtpoXYCSVx70srSAc3wqNFc.jpg', '/lL04DVOu1b64Xoj1EuWHZdtcfaZ.jpg', 7.6, 'A shepherd girl and her dog face ancient spirits to bring back the spring.'],
  ['Sprite Fright', 2021, '1', 891761, '/AjWJQOogG4Irpff6K49tzrUTb1s.jpg', '/aCMT1okuiKFnyKHdCOez66rJKyT.jpg', 7.7, 'Teenagers on a forest trip meet the tiny creatures who live there.'],
  ['Agent 327: Operation Barbershop', 2017, '1', 457784, '/tSIMZK9XZSIb1dL3iQeTESEZvHw.jpg', '/aupI9kV5CawUp02XWnI2l7Ym9SH.jpg', 6.9, 'A secret agent goes undercover in a barbershop that is more than it seems.'],
  ['Nosferatu', 1922, '2', 653, '/zv7J85D8CC9qYagAEhPM63CIG6j.jpg', '/cA9iGtvjRGJHzDBfrq48l0eyCvA.jpg', 7.6, 'An estate agent travels to the castle of a strange and ancient count.'],
  ['Metropolis', 1927, '2', 19, '/kr9wXRN23zLuWJIelahas1mtnYj.jpg', '/eeMoFKxjjiCi6iep2GEZtSAMYIr.jpg', 8.1, 'In a city of towers above and workers below, a machine takes a human face.'],
  ['The General', 1926, '2', 961, '/4NmV1Wei4LxT2lpjViCAScgCZLq.jpg', '/mzox4HbcV9W42MH2dB1QsdDVGo3.jpg', 7.9, 'A train engineer chases the soldiers who stole his locomotive.'],
  ['Sherlock Jr.', 1924, '2', 992, '/1G9r3rqtbFAQuyWKOZm4Y5J5s7Q.jpg', '/tSipsYTp565LkopntX1lZNLPYHP.jpg', 8.1, 'A projectionist who wants to be a detective dreams himself into the film.'],
  ['The Kid', 1921, '2', 10098, '/v4s4GMYljk7d8YYg13rlWJgoAiO.jpg', '/4H81TyAvjt7WOLXl7km34ZZQGl6.jpg', 8.1, 'The Tramp raises an abandoned child on the streets.'],
  ['The Cabinet of Dr. Caligari', 1920, '2', 234, '/myK9DeIsXWGKgUTZyGXg2IfFk0W.jpg', '/sLq72hBx8Xs2IISVsZJqgjOd31b.jpg', 7.9, 'A hypnotist and his sleepwalker arrive at a village fair, and murders begin.'],
  ['A Trip to the Moon', 1902, '2', 775, '/9o0v5LLFk51nyTBHZSre6OB37n2.jpg', '/g67r1eiQD3ERSEQFCFkSn7TeGw5.jpg', 7.9, 'Astronomers fly to the Moon in a capsule fired from a giant cannon.'],
  ['Safety Last!', 1923, '2', 22596, '/fEt5HWJ32ek8ibef7zSZnA00Jp0.jpg', '/3zo6ZONR4Mth2nWFbQK9dhCWbVz.jpg', 7.7, 'A shop clerk ends up climbing the outside of a skyscraper.'],
  ['Night of the Living Dead', 1968, '3', 10331, '/cnVAhFo8S8tVQL91RKmK53ZoXUD.jpg', '/5KtmBSqFtHY3I9t8lgH27Mc0bqY.jpg', 7.6, 'Strangers barricade themselves in a farmhouse as the dead rise.'],
  ['His Girl Friday', 1940, '3', 3085, '/lu86Y9zTPH3neCiUzLzHCEFHf7f.jpg', '/ybbLMVLp4hFzPpZIPtKp15pkTsB.jpg', 7.4, 'An editor tries to win back his star reporter, and ex-wife, with one last story.'],
  ['Charade', 1963, '3', 4808, '/qqaPjC5FQidtKY65jbAKZPiOTaS.jpg', '/1Q1yTxHjadsLMf7yy9xABUH6zaT.jpg', 7.7, 'A widow in Paris is chased by men after the fortune her husband stole.'],
  ['Detour', 1945, '3', 20367, '/gJb9HRAs1V4bA0VKsWpT6mhv2RT.jpg', '/uGOKN4VeCsf249zypWfaAzfTxAB.jpg', 7.2, 'A hitchhiking pianist falls into a trap he cannot get out of.'],
];

const SERIES = {
  series_id: '500', name: 'Pioneer One', year: '2010', category_id: '10', tmdb: 33050,
  cover: `${IMG}/w500/p53wbsukyhJ8TieisoeU1zZr9iA.jpg`, backdrop: `${IMG}/w1280/aMUc1h3nXYZnou7P9HRdJgW2zw2.jpg`, rating: 6.2,
  plot: 'A capsule falls from the sky over Canada, and the man inside says he comes from Mars.',
  episodes: ['Earthfall', 'The Man From Mars', 'Alone in the Night', 'Triangular Diplomacy', 'Sea Change', 'War of the World'],
};

const LIVE_CATEGORIES = [{ category_id: '20', category_name: 'Demo Channels' }];
const CHANNELS = [
  { id: '1001', name: 'Open Movie 24/7', stream: 'bunny' },
  { id: '1002', name: 'Sci-Fi Shorts', stream: 'steel' },
  { id: '1003', name: 'Silent Era', stream: 'bunny' },
  { id: '1004', name: 'Noir Nights', stream: 'steel' },
  { id: '1005', name: 'Animation Lab', stream: 'bunny' },
  { id: '1006', name: 'Classic Comedy', stream: 'steel' },
  { id: '1007', name: 'Cinema Club', stream: 'bunny' },
  { id: '1008', name: 'Test Pattern', stream: 'bars' },
];

const ADDED = Math.floor(Date.UTC(2026, 0, 1) / 1000);
const films = FILMS.map(([name, year, cat, tmdb, poster, backdrop, rating, plot], i) => ({
  stream_id: String(100 + i), name, year: String(year), category_id: cat, tmdb, rating, plot,
  stream_icon: `${IMG}/w500${poster}`, backdrop: `${IMG}/w1280${backdrop}`,
  stream: i % 2 ? 'steel' : 'bunny', added: String(ADDED + i * 86_400),
}));

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

/** Half-hour shows, from two hours ago to ten hours ahead, cycling the film titles. */
function guide(channelIndex) {
  const slot = 30 * 60;
  const now = Math.floor(Date.now() / 1000);
  const start = now - (now % slot) - 4 * slot;
  return Array.from({ length: 24 }, (_, k) => {
    const f = films[(k + channelIndex * 7) % films.length];
    return {
      title: b64(f.name), description: b64(f.plot),
      start_timestamp: String(start + k * slot), stop_timestamp: String(start + (k + 1) * slot),
    };
  });
}

function api(action, q) {
  switch (action) {
    case undefined:
    case '':
      return {
        user_info: { username: USER, auth: 1, status: 'Active', exp_date: String(Math.floor(Date.now() / 1000) + 365 * 86_400), max_connections: '1' },
        server_info: { timezone: 'UTC' },
      };
    case 'get_live_categories': return LIVE_CATEGORIES;
    case 'get_live_streams':
      return CHANNELS.map((c) => ({ stream_id: c.id, name: c.name, category_id: '20', stream_icon: '', epg_channel_id: c.id, tv_archive: 0 }));
    case 'get_vod_categories': return VOD_CATEGORIES;
    case 'get_vod_streams':
      return films.map((f) => ({
        stream_id: f.stream_id, name: f.name, stream_icon: f.stream_icon, category_id: f.category_id,
        rating: f.rating, added: f.added, year: f.year, container_extension: 'm3u8', tmdb: f.tmdb,
      }));
    case 'get_vod_info': {
      const f = films.find((x) => x.stream_id === q.get('vod_id'));
      if (!f) return {};
      return {
        info: { tmdb_id: f.tmdb, plot: f.plot, releasedate: `${f.year}-01-01`, rating: String(f.rating), movie_image: f.stream_icon, backdrop_path: [f.backdrop] },
        movie_data: { stream_id: f.stream_id, name: f.name, container_extension: 'm3u8' },
      };
    }
    case 'get_series_categories': return [{ category_id: '10', category_name: 'Creative Commons Series' }];
    case 'get_series':
      return [{ series_id: SERIES.series_id, name: SERIES.name, cover: SERIES.cover, category_id: '10', rating: SERIES.rating, releaseDate: `${SERIES.year}-06-01`, last_modified: String(ADDED) }];
    case 'get_series_info':
      if (q.get('series_id') !== SERIES.series_id) return {};
      return {
        info: { name: SERIES.name, plot: SERIES.plot, cover: SERIES.cover, backdrop_path: [SERIES.backdrop], tmdb_id: SERIES.tmdb, releaseDate: `${SERIES.year}-06-01`, rating: String(SERIES.rating), genre: 'Drama, Sci-Fi' },
        episodes: { 1: SERIES.episodes.map((title, k) => ({ id: String(5001 + k), episode_num: k + 1, title, season: 1, container_extension: 'm3u8' })) },
      };
    case 'get_short_epg': {
      const i = CHANNELS.findIndex((c) => c.id === q.get('stream_id'));
      return { epg_listings: i < 0 ? [] : guide(i) };
    }
    default: return [];
  }
}

// --- The same catalogue as a plain M3U list ------------------------------------------

const EXTRA_CHANNELS = [
  { id: '1101', name: 'Clássicos do Cinema', stream: 'bunny', group: 'Canais em Português' },
  { id: '1102', name: 'Ação & Aventura', stream: 'steel', group: 'Canais em Português' },
];
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const xmltvTime = (t) => `${new Date(t * 1000).toISOString().replace(/[-:T]/g, '').slice(0, 14)} +0000`;

function m3u(host) {
  const at = `http://${host}`;
  const out = [`#EXTM3U url-tvg="${at}/epg.xml.gz"`];
  CHANNELS.forEach((c) => out.push(`#EXTINF:-1 tvg-id="demo.${c.id}" group-title="Demo Channels",${c.name}`, `${at}/stream/${c.id}.m3u8`));
  // No tvg-id: the guide matches these by name.
  EXTRA_CHANNELS.forEach((c) => out.push(`#EXTINF:-1 group-title="${c.group}",${c.name}`, `${at}/stream/${c.id}.m3u8`));
  films.forEach((f) => {
    const cat = VOD_CATEGORIES.find((x) => x.category_id === f.category_id).category_name;
    out.push(`#EXTINF:-1 tvg-logo="${f.stream_icon}" group-title="${cat}",${f.name} (${f.year})`, `${at}/vod/${f.stream_id}.mp4`);
  });
  SERIES.episodes.forEach((title, k) => out.push(
    `#EXTINF:-1 tvg-logo="${SERIES.cover}" group-title="Creative Commons Series",${SERIES.name} S01E${String(k + 1).padStart(2, '0')} ${title}`,
    `${at}/vod/${5001 + k}.mp4`));
  return `${out.join('\n')}\n`;
}

function xmltv() {
  const all = [...CHANNELS, ...EXTRA_CHANNELS];
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<tv generator-info-name="Tellio demo">'];
  all.forEach((c) => out.push(`<channel id="demo.${c.id}"><display-name>${xml(c.name)}</display-name></channel>`));
  all.forEach((c, i) => guide(i).forEach((p) => out.push(
    `<programme start="${xmltvTime(+p.start_timestamp)}" stop="${xmltvTime(+p.stop_timestamp)}" channel="demo.${c.id}">`
    + `<title>${xml(Buffer.from(p.title, 'base64').toString('utf8'))}</title><desc>${xml(Buffer.from(p.description, 'base64').toString('utf8'))}</desc></programme>`)));
  out.push('</tv>');
  return out.join('\n');
}

/** Which test stream a /live, /movie, /series or /timeshift path plays. */
function streamFor(path) {
  const id = (path.split('/').pop() ?? '').replace(/\.\w+$/, '');
  const ch = [...CHANNELS, ...EXTRA_CHANNELS].find((c) => c.id === id);
  if (ch) return STREAMS[ch.stream];
  const f = films.find((x) => x.stream_id === id);
  if (f) return STREAMS[f.stream];
  return Number(id) % 2 ? STREAMS.steel : STREAMS.bunny;
}

const server = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
  const url = new URL(req.url ?? '/', 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);

  if (url.pathname === '/player_api.php') {
    const ok = url.searchParams.get('username') === USER && url.searchParams.get('password') === PASS;
    const body = ok ? api(url.searchParams.get('action') ?? undefined, url.searchParams) : { user_info: { auth: 0 } };
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    return;
  }
  if (url.pathname === '/demo.m3u') {
    const body = m3u(req.headers.host ?? `localhost:${PORT}`);
    const latin1 = url.searchParams.get('charset') === 'latin1';
    res.writeHead(200, { 'Content-Type': latin1 ? 'audio/x-mpegurl' : 'audio/x-mpegurl; charset=utf-8' })
      .end(latin1 ? Buffer.from(body, 'latin1') : body);
    return;
  }
  if (url.pathname === '/epg.xml.gz') {
    res.writeHead(200, { 'Content-Type': 'application/gzip' }).end(gzipSync(xmltv()));
    return;
  }
  if (/^(stream|vod)$/.test(parts[0] ?? '') && parts.length === 2) {
    const id = Number(parts[1].replace(/\.\w+$/, ''));
    res.writeHead(302, { Location: parts[0] === 'vod' ? FILES[id % 2] : streamFor(url.pathname) }).end();
    return;
  }
  if (/^(live|movie|series|timeshift)$/.test(parts[0] ?? '') && parts[1] === USER && parts[2] === PASS) {
    res.writeHead(302, { Location: streamFor(url.pathname) }).end();
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Tellio demo panel: not found\n');
});

server.listen(PORT, '0.0.0.0', () => {
  const lan = Object.values(networkInterfaces()).flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
  console.log(`Tellio demo panel on port ${PORT}. User "${USER}", password "${PASS}".`);
  console.log(`  this computer: http://localhost:${PORT}/get.php?username=${USER}&password=${PASS}`);
  for (const ip of lan) console.log(`  TV or phone:   http://${ip}:${PORT}/get.php?username=${USER}&password=${PASS}`);
  console.log(`  as an M3U list: http://${lan[0] ?? 'localhost'}:${PORT}/demo.m3u`);
});
