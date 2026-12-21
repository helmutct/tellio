import { Capacitor, registerPlugin } from '@capacitor/core';

import { withTimeout } from './withTimeout';

interface AndroidTvInfoPlugin {
  isTv(): Promise<{ isTv: boolean }>;
}

const AndroidTvInfo = registerPlugin<AndroidTvInfoPlugin>('AndroidTvInfo');

/**
 * Resolves whether THIS native Android process is running on real Android TV
 * / Google TV hardware (backed by `UiModeManager.UI_MODE_TYPE_TELEVISION` on
 * the native side — see `android/.../device/AndroidTvInfoPlugin.kt`), as
 * opposed to a phone/tablet.
 *
 * Returns `null` immediately (no native call at all) on every platform that
 * isn't a native Android build — Tizen and the plain web/PWA browser build
 * keep using the existing touch/pointer heuristics in `webShell/deviceClass.ts`
 * completely unchanged, since those are the ONLY signal available there and
 * they work fine for arbitrary desktop/phone/tablet browsers.
 *
 * ALWAYS SETTLES, and that is load-bearing. A native bridge failure (e.g. an
 * old installed build without this plugin) falls back to `null` so boot still
 * proceeds via the browser heuristics rather than crashing.
 *
 * The `try/catch` alone did NOT deliver that promise, and the gap was fatal.
 * `catch` fires on a REJECTION; a Capacitor bridge whose native side is
 * missing or wedged returns a promise that never settles at all. Since
 * `main.tsx` awaits this BEFORE `createRoot`, a hang meant the app never
 * rendered — a permanent black screen on a TV, with no error, no crash, and a
 * `catch` sitting right there that could never run. Hence the hard timeout:
 * it converts "never" into the same `null` the catch already handled.
 *
 * Must be awaited BEFORE `deviceClass.ts`'s consumers are first evaluated —
 * see `main.tsx`'s bootstrap, which dynamically imports `App`/`WebShellGate`
 * only after this resolves, so every module-scope `const FLUID = ...`-style
 * read across the app sees the corrected value. That ordering is why a hang
 * here is fatal rather than merely slow, and why the ceiling is deliberately
 * short: a real `UiModeManager` lookup is a fast synchronous JNI call, so
 * anything approaching this bound is already a broken bridge, not a slow one.
 */
const DETECT_TIMEOUT_MS = 1500;

/**
 * Há algo a perguntar à ponte nativa? Só num build Android nativo.
 *
 * ⚠️ SÍNCRONA DE PROPÓSITO, e isso valeu 667 ms MEDIDOS na TV. A série mostrava
 * ~680 ms entre `pre-detect` e `android tv detect`, e a suspeita era o
 * Capacitor. Instrumentei os dois lados: a função sai no MESMO milissegundo em
 * que entra (`detect: saindo` @935ms), e o `await` em `main.tsx` só retoma
 * 667 ms depois. O custo não era a detecção — era **suspender a função de boot**.
 *
 * Uma `async` que retorna sem `await` ainda devolve uma promessa, e retomar o
 * chamador é uma microtask. Numa TV que está compilando o resto do bundle, essa
 * volta pode demorar centenas de milissegundos. O comentário em `main.tsx`
 * afirmava "zero added latency" para Tizen — era verdade sobre a DETECÇÃO e
 * falso sobre a espera.
 *
 * Então `main.tsx` pergunta isto ANTES de decidir esperar: em Tizen e no web
 * segue reto, sem ceder a thread; num Android nativo o `await` continua, porque
 * lá há mesmo uma ponte a consultar.
 */
export function precisaConsultarPonteNativa(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function detectAndroidTv(): Promise<boolean | null> {
  if (!precisaConsultarPonteNativa()) return null;
  return withTimeout(
    AndroidTvInfo.isTv().then(({ isTv }) => isTv),
    DETECT_TIMEOUT_MS,
    null,
  );
}
