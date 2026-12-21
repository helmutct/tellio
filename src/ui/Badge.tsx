/** Badge — a small status pill (live / offline / audio / warn / neutral). */
import type { ReactNode } from 'react';
import { color, gap, radius } from './tokens';

type Tone = 'live' | 'offline' | 'warn' | 'accent' | 'neutral';

const TONES: Record<Tone, { fg: string; bg: string }> = {
  live: { fg: '#0b0b0f', bg: color.live },
  offline: { fg: color.error, bg: 'rgba(255,138,138,0.14)' },
  warn: { fg: color.warn, bg: 'rgba(255,210,122,0.14)' },
  accent: { fg: color.accentBright, bg: 'rgba(122,162,255,0.16)' },
  neutral: { fg: color.textSec, bg: 'rgba(255,255,255,0.06)' },
};

export function Badge({ children, tone = 'neutral', dot = false }: {
  children: ReactNode; tone?: Tone; dot?: boolean;
}) {
  const c = TONES[tone];
  return (
    <span className="hq-gx" style={{
      ...gap(6), display: 'inline-flex', alignItems: 'center',
      background: c.bg, color: c.fg, borderRadius: radius.pill,
      padding: '4px 12px', fontSize: 18, fontWeight: 600, lineHeight: 1,
    }}>
      {dot && <span style={{ width: 8, height: 8, borderRadius: 999, background: c.fg, display: 'inline-block' }} />}
      {children}
    </span>
  );
}
