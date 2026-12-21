/**
 * Stub de `browserVideo.ts` para o build TIZEN — e a razão dele é medida.
 *
 * O QUE ISTO ECONOMIZA
 * ====================
 * `browserVideo.ts` importa `hls.js` e `dashjs` estaticamente. Medido nos dois
 * sentidos, construindo o bundle do Tizen com e sem ele:
 *
 *     COM browserVideo ... 2.030 KB  (gzip 620 KB)
 *     SEM browserVideo ....  618 KB  (gzip 194 KB)
 *
 * **1.412 KB — 70% do bundle — de JavaScript que a TV parseia, compila e nunca
 * executa.** `createPlayer` verifica `hasTizenAvplay()` PRIMEIRO e devolve
 * `AvplayPlayer`; o motor de browser é inalcançável num painel Samsung.
 *
 * ⚠️ E NUM TIZEN ISSO SAI CARO DUAS VEZES. O `vite.config.ts` inlina tudo num
 * único `index.html` (obrigatório: um `<script src>` externo é buscado com CORS
 * e falha na origem opaca do widget empacotado). Não há code-splitting nem cache
 * de módulo entre aberturas — o Chromium ~69 da TV recompila o arquivo inteiro
 * TODA vez que o app abre.
 *
 * ⚠️ POR QUE UM ALIAS E NÃO UM `import()` DINÂMICO: com
 * `inlineDynamicImports: true` — que o Tizen exige pelo mesmo motivo de CORS —
 * um import dinâmico é dobrado de volta no mesmo arquivo. Ele adiaria a
 * EXECUÇÃO, nunca o download nem a compilação. Só uma substituição em tempo de
 * build tira o código do bundle.
 *
 * ⚠️ O CONSTRUTOR NÃO LANÇA, E ISSO É DELIBERADO — a primeira versão lançava e
 * teria sido pior que o problema.
 *
 * `createPlayer()` roda em `App.tsx` dentro de um inicializador de `useState`,
 * no primeiro render. O `PlayerErrorBoundary` cobre só a subárvore do player,
 * bem abaixo — um throw na construção acontece FORA dele, e o próprio
 * comentário daquele boundary descreve o resultado: *"React desmontaria a
 * árvore INTEIRA para uma tela em branco"*. O app não abriria.
 *
 * O caminho que chega aqui é `hasTizenAvplay()` devolver false num painel
 * Samsung — ou seja, `webapis.js` não carregou. Antes deste stub isso degradava
 * para o motor de browser: a reprodução provavelmente falharia por CORS, mas o
 * app abria e navegava. Trocar isso por uma tela preta seria transformar uma
 * falha de REPRODUÇÃO numa falha de INICIALIZAÇÃO.
 *
 * Então: construir é silencioso, USAR lança. O erro continua nomeado e no lugar
 * onde a causa é óbvia — só não derruba o que ainda funciona.
 */
import type { MediaEnvelope } from '../lib/types';
import type { AspectMode, PlayerCallbacks, TrackOption, TvPlayer } from './TvPlayer';

const _MSG = 'BrowserVideoPlayer não existe no build Tizen: a TV usa AVPlay. '
  + 'Se este erro apareceu, `hasTizenAvplay()` devolveu false num painel Samsung.';

export class BrowserVideoPlayer implements TvPlayer {
  constructor(_cb: PlayerCallbacks) { /* ver o comentário: construir NÃO lança */ }

  mount(_width?: number, _height?: number): void { throw new Error(_MSG); }
  setDisplayRect(_x: number, _y: number, _w: number, _h: number): void { throw new Error(_MSG); }
  play(
    _envelope: MediaEnvelope,
    _startAt?: number,
    _rect?: [number, number, number, number],
    _preview?: boolean,
  ): void { throw new Error(_MSG); }
  pause(): void { throw new Error(_MSG); }
  resume(): void { throw new Error(_MSG); }
  isPaused(): boolean { throw new Error(_MSG); }
  stop(): void { throw new Error(_MSG); }
  seek(_ms: number): void { throw new Error(_MSG); }
  restart(): void { throw new Error(_MSG); }
  retry(): void { throw new Error(_MSG); }
  durationMs(): number { throw new Error(_MSG); }
  audioTracks(): Array<{ index: number; label: string }> { throw new Error(_MSG); }
  tracks(): { audio: TrackOption[]; text: TrackOption[] } { throw new Error(_MSG); }
  setAudioTrack(_index: number): void { throw new Error(_MSG); }
  setTextTrack(_index: number): void { throw new Error(_MSG); }
  disableSubtitles(): void { throw new Error(_MSG); }
  setAspect(_mode: AspectMode): void { throw new Error(_MSG); }
  destroy(): void { throw new Error(_MSG); }
}
