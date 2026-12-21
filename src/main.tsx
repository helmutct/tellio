import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { init as initSpatial } from '@noriginmedia/norigin-spatial-navigation';
import { registerRemoteKeys } from './lib/remote';
import { medidaDeFoco } from './lib/medidaDeFoco';
import { detectAndroidTv, precisaConsultarPonteNativa } from './lib/androidTv';
import { setAndroidTvOverride } from './webShell/deviceClass';
import './global.css';

/** DEV-only: run the real engine against a simulated AVPlay (no TV needed). Enabled by
 *  `?mock=1` or `localStorage.tellio-mock='1'`. `import.meta.env.DEV` is statically
 *  false in `vite build`, so this branch + the dev modules are dropped from the .wgt. */
function mockEnabled(): boolean {
  try {
    return new URLSearchParams(location.search).get('mock') === '1'
      || localStorage.getItem('tellio-mock') === '1';
  } catch { return false; }
}

// Boot-stage breadcrumbs: on a locked retail TV we have no console, so each
// step paints a badge (see index.html). If the screen freezes, the last badge
// tells us exactly which step hung. Everything is wrapped so a throw is shown.
declare global {
  interface Window {
    __tellioBootLog?: (m: string) => void;
    __tellioAppReady?: boolean;
    /** Série de marcos da abertura, preenchida pelo badge do index.html.
     *  Só para olhar no aparelho. */
    __tellioBootMarks?: string[];
    /** Armado pelo badge quando `pronto` entra na série — o sinal de que a
     *  abertura terminou. */
    __tellioBootDone?: boolean;
  }
}
const log = (m: string) => { try { window.__tellioBootLog?.(m); } catch { /* noop */ } };

/** Async so the native Android-TV-vs-phone check (`detectAndroidTv` +
 *  `setAndroidTvOverride`, see webShell/deviceClass.ts) can resolve BEFORE
 *  `App`/`WebShellGate` are ever imported. Both modules — and a bunch of
 *  their descendants (Tv.tsx, SearchScreen.tsx, PosterRail.tsx, etc.) — read
 *  deviceClass.ts's `isTouchMobile()`/`isRealTv()`/etc. as module-scope
 *  `const`s evaluated exactly once at first import, so the override has to
 *  land before that first `import()` call, not merely before render.
 *  ⚠️ E O "zero added latency" QUE ESTAVA ESCRITO AQUI ERA FALSO — medido na
 *  TV: 667 ms. A afirmação valia para a DETECÇÃO (que de fato não toca ponte
 *  nativa fora do Android) e não para a ESPERA: `await` numa função `async`
 *  cede a thread, e retomar custa caro numa TV ocupada. Por isso o `await`
 *  agora é condicionado a `precisaConsultarPonteNativa()`. */
async function bootstrap() {
  try {
    log('module exec');

    // Spatial navigation: D-pad drives focus across the UI. shouldFocusDOMNode is
    // OFF: calling native .focus() on every move forces a reflow + a second
    // (browser) scroll on a weak TV — Norigin tracks focus in state and we scroll
    // via FocusButton's scrollIntoView, so native focus only added latency.
    // ⚠️ `throttle` + `throttleKeypresses` NÃO são default (o core inicia com
    // `throttle: 0, throttleKeypresses: false`). Sem eles, segurar a seta no
    // controle faz o Tizen emitir auto-repeat a 5-10 teclas/s, e CADA repetição
    // dispara a cascata inteira de navegação + re-render — a fila cresce mais
    // rápido do que a TV consegue drenar, e a navegação parece travada.
    //
    // 60 ms = teto de ~16 teclas/s, acima do que alguém pressiona
    // deliberadamente: não atrapalha a navegação normal, só corta a fila do
    // auto-repeat. ⚠️ Não aumentar sem testar numa TV real — um valor alto
    // demais faz a navegação parecer LENTA, que é o oposto do objetivo.
    // `layoutAdapter`: a mesma medida da Norigin com ~10× menos leituras de
    // layout — ver lib/medidaDeFoco.ts (eram ~2.500 leituras por tecla na Home).
    initSpatial({
      debug: false,
      visualDebug: false,
      shouldFocusDOMNode: false,
      throttle: 60,
      throttleKeypresses: true,
      layoutAdapter: medidaDeFoco,
    });
    log('spatial init');

    registerRemoteKeys();
    log('keys registered');

    if (import.meta.env.DEV && mockEnabled()) {
      const [{ installMockAvplay }, { installPerfHarness }] = await Promise.all([
        import('./dev/mockNativeAvplay'),
        import('./dev/perfHarness'),
      ]);
      installMockAvplay();   // must run BEFORE App creates its player (App useState)
      installPerfHarness();  // exposes window.__perfHarness for the MCP-driven checks
      log('MOCK AVPlay installed (?mock=1)');
    }

    log('pre-detect');
    // ⚠️ NÃO SUSPENDER QUANDO NÃO HÁ O QUE ESPERAR. E a medição que veio DEPOIS
    // é a parte importante, porque contradiz metade da conclusão.
    //
    // Este intervalo custava 668-935 ms. Instrumentei os dois lados do `await`:
    // `detectAndroidTv` sai no MESMO milissegundo em que entra (em Tizen não
    // toca ponte nativa nenhuma) e o `await` só retomava 667 ms depois. Removida
    // a suspensão, o marco caiu para 0-1 ms.
    //
    // ⚠️ MAS O TEMPO NÃO SUMIU — MIGROU para `render called`, que passou de
    // ~20 ms para ~670 ms. O custo nunca foi a suspensão em si: é a TV avaliando
    // o módulo `App` no `await import('./App')` logo abaixo (com
    // `inlineDynamicImports` não há rede envolvida, só compilação). O `await`
    // anterior apenas cedia a thread cedo, e a TV usava a folga para adiantar
    // esse trabalho — então o marco cobrava no lugar errado.
    //
    // Vale manter assim: o trabalho agora aparece onde de fato acontece, o que
    // é a diferença entre medir e adivinhar. Mas NÃO contar isto como ganho —
    // o total da abertura não mudou por causa desta linha.
    //
    // Num Android nativo o `await` continua — lá existe mesmo uma ponte a
    // consultar, e o cabeçalho desta função explica por que precisa acontecer
    // ANTES do import de `App`/`WebShellGate`.
    const androidTv = precisaConsultarPonteNativa() ? await detectAndroidTv() : null;
    setAndroidTvOverride(androidTv);
    log(`android tv detect: ${androidTv}`);

    // Tizen never imports WebShellGate at all (WebShellGate itself renders
    // <App/> internally for the web build), so this stays a single
    // conditional import instead of always pulling both branches.
    // Harness de DEV: monta o PlayerScreen sozinho para medir geometria e toque
    // no navegador (o app real passa pelo gate de login antes do player).
    if (import.meta.env.DEV && new URLSearchParams(location.search).get('player') === '1') {
      // ⚠️ `&touch=1` força o ramo FLUID. `isTouchMobile()` decide por PONTEIRO,
      // não por largura — num Chrome com mouse ele sempre responde "TV", por
      // mais estreita que a janela esteja. Sem este override, estreitar a
      // janela para 390px mediria o layout de TV e a medição seria inútil.
      if (new URLSearchParams(location.search).get('touch') === '1') setAndroidTvOverride(false);
      const { PlayerHarness } = await import('./dev/PlayerHarness');
      const el = document.getElementById('root');
      if (el) createRoot(el).render(<PlayerHarness />);
      return;
    }

    log('pre-import App');
    const Root = __TELLIO_PLATFORM__ === 'web'
      ? (await import('./webShell/WebShellGate')).WebShellGate
      : (await import('./App')).App;

    const rootEl = document.getElementById('root');
    if (!rootEl) throw new Error('#root missing');
    createRoot(rootEl).render(
      <StrictMode>
        <Root />
      </StrictMode>,
    );
    log('render called');
  } catch (e) {
    // Surface to the on-screen error panel via the global error handler.
    setTimeout(() => { throw e; }, 0);
  }
}

void bootstrap();
