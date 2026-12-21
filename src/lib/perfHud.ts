/**
 * On-device performance HUD — a tiny corner overlay showing the SAME `onPerf` timing
 * events the dev harness reads (open-block ms, time-to-first-frame, watchdog fires),
 * so the founder can validate on a real TV that previews open fast and nothing hangs.
 *
 * SHIPS in the .wgt (unlike src/dev/*) but is INERT until toggled — call
 * `window.__togglePerfHud()` from the TV's remote web-inspector, or set
 * localStorage 'tellio-perfhud'='1'. Reads events the player already emits; zero
 * cost when hidden.
 */
import type { PlayerPerf } from '../player/TvPlayer';

const RING: PlayerPerf[] = [];
const MAX = 14;
let visible = false;
let el: HTMLDivElement | null = null;

function render(): void {
  if (!visible) return;
  if (!el) {
    el = document.createElement('div');
    el.id = 'hq-perfhud';
    el.style.cssText =
      'position:fixed;right:8px;top:8px;z-index:99999;background:rgba(0,0,0,.82);color:#9fffe6;'
      + 'font:11px/1.45 monospace;padding:6px 9px;border-radius:6px;max-width:420px;'
      + 'white-space:pre;pointer-events:none';
    document.body.appendChild(el);
  }
  el.textContent = 'PERF (recent)\n' + RING.map((p) =>
    `${p.event}${p.preview ? '·prev' : ''} ${p.channelId ?? ''} ${p.tMs}ms`
    + `${p.syncOpenMs != null ? ` open=${p.syncOpenMs}ms` : ''}`
    + `${p.reason ? ` — ${p.reason}` : ''}`,
  ).join('\n');
}

/** App forwards every player onPerf event here (cheap; only renders when visible). */
export function recordPerf(p: PlayerPerf): void {
  RING.push(p);
  if (RING.length > MAX) RING.shift();
  render();
}

export function togglePerfHud(): void {
  visible = !visible;
  if (!visible && el) { el.remove(); el = null; }
  else render();
}

/** Wire the toggle (console-callable on-device) + auto-show if the flag is set. */
export function initPerfHud(): void {
  try {
    (window as unknown as { __togglePerfHud?: () => void }).__togglePerfHud = togglePerfHud;
    if (localStorage.getItem('tellio-perfhud') === '1') { visible = true; render(); }
  } catch { /* noop */ }
}
