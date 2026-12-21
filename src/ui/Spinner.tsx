/** Spinner — a rotating accent ring (transform-only, see global.css .hq-spinner). */
export function Spinner({ size = 56 }: { size?: number }) {
  return <div className="hq-spinner" style={{ width: size, height: size, borderWidth: Math.max(4, size / 11) }} />;
}
