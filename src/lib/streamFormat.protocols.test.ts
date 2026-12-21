/**
 * Protocolos que nenhum motor toca queimavam a escada de recuperação inteira.
 *
 * O DEFEITO
 * =========
 * O servidor aceita QUALQUER esquema no ingest — verificado: um M3U com
 * `rtmp`, `rtsp`, `udp`, `srt` e `mms` teve os 6 canais aceitos e gravados. O
 * cliente filtrava só `rtmp`/`rtmps`. Resultado, por esquema:
 *
 *   rtmp://              -> `src` ficava VAZIO: o canal não tocava e nada explicava
 *   rtsp/udp/srt/mms://  -> ia ao player, falhava nos TRÊS motores, queimava a
 *                           escada, e — como ao vivo nunca termina em erro —
 *                           reconectava a cada 12s INDEFINIDAMENTE
 *
 * O segundo é o pior: carregando eterno, CPU e bateria gastas, num protocolo
 * que nenhum motor jamais suportará. E o relay não salva — o `stream_proxy` é
 * um reescritor de manifesto HTTP(S), "never a transcoder".
 *
 * ⚠️ ESTE DEFEITO É INVISÍVEL NA FONTE DO FUNDADOR. Os 2.228 canais dela são
 * 100% `http://` — medido. Corrigi-lo não melhora nada no que foi medido; serve
 * às fontes que ele não tem. É o oposto de overfit, e por isso a lista é de
 * PROTOCOLOS, nunca de fontes.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

// ⚠️ TESTA `streamFormat`, NÃO `api.ts`. O filtro morava em `api.ts`, que puxa
// `auth`/`config` e portanto `window`, `localStorage` e `document` já no import —
// impossível de carregar num harness de `node:test` sem simular meio navegador.
// `streamFormat` é o vizinho certo: mesmo domínio (a URL do stream), zero DOM, e
// `api.ts` já o importava. Um teste que precisa de meio navegador para rodar
// acaba testando o andaime.
import { isPlayableUrl } from './streamFormat';

const IMPOSSIVEIS = [
  ['rtmp', 'rtmp://x/live/a'],
  ['rtmps', 'rtmps://x/live/a'],
  ['rtsp', 'rtsp://x/live/a'],
  ['rtp', 'rtp://239.1.1.1:1234'],
  ['udp', 'udp://@239.1.1.1:1234'],
  ['srt', 'srt://x:9000'],
  ['mms', 'mms://x/live/a'],
] as const;

for (const [nome, url] of IMPOSSIVEIS) {
  test(`${nome}:// e recusado antes de virar envelope`, () => {
    assert.equal(isPlayableUrl(url), false, (
      `uma URL ${nome}:// passou pelo filtro — ela falhara nos tres motores e, ` +
      'ao vivo, reconectara para sempre (carregando eterno, CPU e bateria)'
    ));
  });
}

test('http e https continuam passando', () => {
  for (const url of ['http://x/a.m3u8', 'https://x/a.m3u8', 'https://x/live/u/p/1']) {
    assert.equal(isPlayableUrl(url), true,
      `${url} foi descartado — o filtro e de protocolos impossiveis, nao de tudo`);
  }
});

test('a URL do proxy (https) nunca e recusada', () => {
  assert.equal(isPlayableUrl('https://exemplo.test/v1/home/stream?u=z&e=1&f=hls'), true,
    'o relay foi descartado — ele e o ultimo degrau da escada e precisa sobreviver');
});

test('vazio, nulo e indefinido nao sao tocaveis', () => {
  for (const v of ['', null, undefined]) assert.equal(isPlayableUrl(v), false);
});

test('o esquema e case-insensitive', () => {
  assert.equal(isPlayableUrl('RTSP://x/a'), false,
    'um esquema em maiusculas escapou — provedores nao normalizam o M3U');
});

test('\u26a0\ufe0f o esquema so conta no INICIO da URL', () => {
  // ⚠️ ESTE TESTE SUBSTITUI UM QUE NAO TESTAVA NADA, e a mutacao achou.
  // Eu havia usado 'http://x/rtsp-relay/a.m3u8' para provar que a ancora `^`
  // importa — mas essa URL nao tem `://` depois do nome, entao nem SEM a ancora
  // ela casa. O caso real e outro, e ele EXISTE neste app: o relay carrega a
  // URL de origem no query string (`/v1/home/stream?u=...`). Sem a ancora, um
  // canal proxied cuja origem e RTSP seria descartado — e o proxy e justamente
  // o ultimo degrau da escada.
  assert.equal(isPlayableUrl('https://exemplo.test/v1/home/stream?u=rtsp://origem/a'), true,
    'a regex casou no MEIO da URL — o relay que carrega a origem no query ' +
    'string virou inatingivel, quebrando o ultimo degrau da escada');
  assert.equal(isPlayableUrl('rtsp://origem/a'), false,
    'a origem crua continua recusada');
});
