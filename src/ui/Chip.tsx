/** Chip — a focusable, toggleable pill (language / filter selectors). */
import type { ReactNode } from 'react';
import { color, gap, radius, space } from './tokens';
import { FocusButton } from './FocusButton';
import { Icon } from './Icon';

export function Chip({ children, active, onEnter, focusKey }: {
  children: ReactNode; active?: boolean; onEnter: () => void; focusKey?: string;
}) {
  return (
    <FocusButton focusKey={focusKey} variant="chip" radiusPx={radius.pill} onEnter={onEnter} scrollOnFocus>
      <div className="hq-gx" style={{
        ...gap(8), display: 'inline-flex', alignItems: 'center',
        padding: `${space.md}px ${space.xl}px`,
        background: active ? color.surfaceActive : color.surface,
        border: `1px solid ${active ? color.accent : color.border}`,
        borderRadius: radius.pill,
        color: active ? color.accentBright : color.text,
        fontSize: 24, fontWeight: active ? 600 : 500, whiteSpace: 'nowrap',
      }}>
        {active && <Icon name="check" size={20} strokeWidth={2.4} />}
        {children}
      </div>
    </FocusButton>
  );
}
