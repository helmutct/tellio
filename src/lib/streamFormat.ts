/**
 * Stream format detection. AVPlay plays HLS / DASH / raw MPEG-TS, but it plays
 * them best when told which one it's getting rather than guessing — wrong guesses
 * are a classic cause of audio-only / black-screen / failed-prepare. We prefer a
 * server-provided hint, then fall back to sniffing the URL path/extension.
 */

import type { StreamFormat } from './types';

/** Resolve the effective format from an optional server hint + the URL. */
export function detectFormat(url: string, hint?: StreamFormat | null): StreamFormat {
  if (hint && hint !== 'unknown') return hint;
  const u = (url || '').toLowerCase().split('?')[0];
  if (u.endsWith('.m3u8') || u.endsWith('.m3u') || u.includes('/hls/')) return 'hls';
  if (u.endsWith('.mpd')) return 'dash';
  if (u.endsWith('.ts')) return 'ts';
  // Xtream live URLs are often extension-less (`/live/u/p/123`) → raw MPEG-TS.
  if (/\/live\/[^/]+\/[^/]+\/\d+$/.test(u)) return 'ts';
  return 'unknown';
}

/** The AVPlay streaming-type string for setStreamingProperty, or null to let
 *  AVPlay auto-detect (raw TS / direct files). */
export function avplayStreamingType(fmt: StreamFormat): 'HLS' | 'DASH' | 'SMOOTH_STREAMING' | null {
  if (fmt === 'hls') return 'HLS';
  if (fmt === 'dash') return 'DASH';
  return null; // ts / direct / unknown → AVPlay handles natively
}

/** Protocolos que NENHUM dos três motores toca — Tizen AVPlay, Android
 *  ExoPlayer e o `<video>`/hls.js do navegador.
 *
 *  ⚠️ ANTES O FILTRO CONHECIA SÓ `rtmp`, e o resto passava. Um `rtsp://`,
 *  `udp://`, `srt://` ou `mms://` chegava ao player, falhava nos três motores e
 *  QUEIMAVA A ESCADA DE RECUPERAÇÃO INTEIRA — e, como ao vivo nunca termina em
 *  erro, reconectava a cada 12s INDEFINIDAMENTE. O usuário via um carregando
 *  eterno, gastando CPU e bateria, sem nunca descobrir o motivo. (O `rtmp`, que
 *  já era filtrado, tinha o outro sintoma: o canal simplesmente não tocava e
 *  nada explicava.)
 *
 *  ⚠️ E O RELAY NÃO SALVA: o `stream_proxy` é um reescritor de manifesto
 *  HTTP(S), "never a transcoder" — RTMP não é resgatável por proxy. É limitação
 *  ESTRUTURAL da plataforma, não bug.
 *
 *  ⚠️ É UMA LISTA DE PROTOCOLOS, NUNCA DE FONTES. Só cresce quando um protocolo
 *  é provadamente impossível nos três motores. E é filtro do CLIENTE, nunca do
 *  ingest: o servidor guarda o que a fonte deu, porque a capacidade é do
 *  dispositivo e um cliente futuro pode tocar o que este não toca. */
const UNPLAYABLE_SCHEMES = /^(?:rtmps?|rtsp|rtp|udp|srt|mms):\/\//i;

/** Esta URL pode chegar a algum motor? Falso para os protocolos acima e para
 *  vazio/nulo. */
export function isPlayableUrl(u: string | null | undefined): boolean {
  return !!u && !UNPLAYABLE_SCHEMES.test(u);
}
