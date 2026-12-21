/** Skeleton — a shimmering placeholder block (GPU-safe sheen, see global.css). */
import { radius } from './tokens';

export function Skeleton({ width, height, radiusPx = radius.md, style }: {
  width?: number | string; height?: number | string; radiusPx?: number; style?: React.CSSProperties;
}) {
  return (
    <div className="hq-skeleton" style={{ width, height, borderRadius: radiusPx, ...style }} />
  );
}
