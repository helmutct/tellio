/** Card — a translucent surface container (the gradient shows through). */
import type { CSSProperties, ReactNode } from 'react';
import { color, radius, space } from './tokens';

export function Card({ children, style, pad = space.xxl }: {
  children: ReactNode; style?: CSSProperties; pad?: number;
}) {
  return (
    <div style={{
      background: color.surface,
      border: `1px solid ${color.border}`,
      borderRadius: radius.lg,
      padding: pad,
      ...style,
    }}>
      {children}
    </div>
  );
}
