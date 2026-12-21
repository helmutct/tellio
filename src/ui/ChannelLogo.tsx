import { useState } from 'react';

/**
 * A channel logo that ALWAYS renders something meaningful — the universal, international,
 * zero-infrastructure answer to "logo recovery". The provider logo shows when it loads;
 * when it's MISSING or the URL is DEAD, we render a clean MONOGRAM (the channel's initials
 * in a deterministic colour, like a Gmail/Slack avatar) instead of a generic TV icon or a
 * blank. Works for every channel in every language (CJK takes the first glyphs, Latin the
 * word initials), never depends on a sparse logo database, and self-heals a 404 logo via
 * the <img> onError. Used everywhere a channel logo appears (the guide list + the info hero).
 */

// Strip provider noise so the monogram reads the BRAND, not the tags: "[24H] XXX: HBO HD" → "HBO".
function cleanName(name: string): string {
  return name
    .replace(/^\s*\[[^\]]*\]\s*/g, '')          // [24H] …
    .replace(/^\s*[A-Z0-9]{1,4}:\s*/g, '')        // "XXX:" / "PT:" prefixes
    .replace(/\b(HD|FHD|UHD|4K|SD|H265|H\.?265|HEVC|VIP|\d{2,4}P)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function initials(name: string): string {
  const n = cleanName(name) || name.trim();
  if (!n) return '?';
  // CJK / Hangul: the first one or two glyphs read as the mark.
  if (/[　-鿿가-힯぀-ヿ]/.test(n)) return Array.from(n).slice(0, 2).join('');
  const words = n.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return n.slice(0, 2).toUpperCase();
}

// A calm, high-contrast palette; the colour is a stable hash of the name so a channel
// always gets the SAME mark across the list, the hero, and re-renders.
const PALETTE = ['#3b5bdb', '#1098ad', '#0ca678', '#e8590c', '#ae3ec9', '#d6336c', '#5f3dc4', '#2b8a3e', '#c92a2a', '#1864ab'];
function colorFor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function ChannelLogo({ name, logo, size = 64, radiusPx }: {
  name: string; logo?: string | null; size?: number; radiusPx?: number;
}) {
  const [falhou, setFalhou] = useState<string | null>(null);
  const [pronto, setPronto] = useState<string | null>(null);
  // As iniciais ficam até a imagem chegar: um servidor de logos fora do ar não dá
  // erro, só demora, e o lugar ficaria vazio.
  return (
    <>
      {(!logo || pronto !== logo) && (
        <div aria-hidden style={{
          width: size, height: size, borderRadius: radiusPx ?? Math.round(size * 0.22),
          background: colorFor(name), display: 'grid', placeItems: 'center', flexShrink: 0,
        }}>
          <span style={{ fontSize: Math.round(size * 0.4), fontWeight: 800, color: '#fff', letterSpacing: 0.5, lineHeight: 1 }}>
            {initials(name)}
          </span>
        </div>
      )}
      {logo && falhou !== logo && (
        <img src={logo} alt="" onLoad={() => setPronto(logo)} onError={() => setFalhou(logo)}
          style={{ display: pronto === logo ? 'block' : 'none', maxHeight: size, maxWidth: size * 1.7, objectFit: 'contain' }} />
      )}
    </>
  );
}
