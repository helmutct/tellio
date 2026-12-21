/**
 * Deterministic poster placeholder — a title-seeded gradient + monogram so an
 * un-postered / still-loading card is a LEGIBLE, distinguishable tile instead of a
 * black box. Used as the card's BACKGROUND, so when a real poster lands (backend
 * enrichment or lazy fetch) the <img> simply covers it — the card upgrades IN PLACE.
 * FNV-1a → hue mirrors the sports-crest hue in UnifiedBillboard; a per-kind hue
 * family keeps movies vs series visually grouped. Chromium-69 safe (Math.imul, hsl).
 */

function fnv1a(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** A stable two-stop dark gradient seeded by the title (+ optional kind family). */
export function placeholderGradient(seed: string, kind?: string | null): string {
  const base = fnv1a(seed || '?');
  const family = kind === 'tv' || kind === 'series' ? 198 : 224;   // series cyan-ish, movies blue-ish
  const hue = (family + (base % 60) - 30 + 360) % 360;
  const h2 = (hue + 26) % 360;
  return `linear-gradient(150deg, hsl(${hue} 40% 25%), hsl(${h2} 36% 14%))`;
}

/** 1–2 letter monogram from the title (any script) — the poster-less tile's label. */
export function monogram(title: string): string {
  const w = (title || '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '—';
  if (w.length === 1) return w[0].slice(0, 2).toUpperCase();
  return (w[0][0] + w[w.length - 1][0]).toUpperCase();
}
