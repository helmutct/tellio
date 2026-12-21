/**
 * QrCode — renders a URL as a crisp, scalable SVG QR code, computed locally
 * (qrcode-generator, no network, no <canvas> — both matter on the old Tizen
 * webview). One black path over a white background so phone cameras lock fast.
 */

import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

export function QrCode({ value, size = 360, quiet = 2 }: { value: string; size?: number; quiet?: number }) {
  const { path, dim } = useMemo(() => {
    const qr = qrcode(0, 'M'); // type 0 = auto-fit version; M = ~15% error correction
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    const dim = count + quiet * 2;
    let d = '';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) d += `M${c + quiet},${r + quiet}h1v1h-1z`;
      }
    }
    return { path: d, dim };
  }, [value, quiet]);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${dim} ${dim}`}
      shapeRendering="crispEdges"
      style={{ display: 'block', borderRadius: 8 }}
    >
      <rect width={dim} height={dim} fill="#ffffff" />
      <path d={path} fill="#0b0b0f" />
    </svg>
  );
}
