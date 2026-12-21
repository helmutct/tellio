/**
 * ConfirmDialog — a centered TV confirmation modal (tvOS / Google-TV alert
 * conventions): a short title, a brief one-line message, and two verb buttons.
 * No logo or chrome — alerts stay clean. The focused button is a high-contrast
 * WHITE fill (the clearest 10-foot focus signal, à la tvOS / YouTube TV) with a
 * 1.07 scale + soft elevation; the other is a ghost. Fully controlled (no
 * spatial-nav): the caller pauses Norigin and drives it via `focus` + the remote,
 * so focus can never slip behind the modal. Animations are transform/opacity only.
 */
import { color, font, gap, radius, space } from './tokens';
import { isTouchMobile } from '../webShell/deviceClass';

const FLUID = isTouchMobile();

export function ConfirmDialog({ title, body, confirmLabel, cancelLabel, focus, onCancel, onConfirm }: {
  title: string;
  body?: string;
  confirmLabel: string;
  cancelLabel: string;
  focus: 'cancel' | 'confirm';
  /** Toque e mouse; pelo controle remoto quem decide é o dono do diálogo. */
  onCancel?: () => void;
  onConfirm?: () => void;
}) {
  return (
    <div style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 50, display: 'grid', placeItems: 'center' }}>
      {/* Scrim — a soft radial vignette over near-black for depth (no blur; the
          TV's Chromium ~69 has no backdrop-filter). */}
      <div style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, background: 'radial-gradient(120% 120% at 50% 45%, rgba(9,10,15,0.78), rgba(4,5,8,0.92))' }} />
      <div className="hq-route-in" style={{
        position: 'relative', width: 640, maxWidth: FLUID ? '92vw' : '78vw', boxSizing: 'border-box',
        padding: FLUID ? `${space.x3}px ${space.lg}px` : `${space.x6}px ${space.x6}px ${space.x5}px`,
        background: 'linear-gradient(180deg, #1c1c22 0%, #141418 100%)',
        border: '1px solid rgba(255,255,255,0.10)', borderRadius: 28,
        boxShadow: '0 40px 100px rgba(0,0,0,0.62)', textAlign: 'center',
      }}>
        <h2 style={{ fontSize: FLUID ? 24 : 40, lineHeight: 1.15, fontWeight: font.wBold, margin: 0, color: color.text, letterSpacing: -0.3 }}>{title}</h2>
        {body ? <p style={{ fontSize: FLUID ? 17 : 26, color: color.textSec, margin: `${space.lg}px auto 0`, lineHeight: 1.45, maxWidth: 460 }}>{body}</p> : null}
        <div className="hq-gx" style={{ ...gap(space.lg), display: 'flex', justifyContent: 'center', marginTop: space.x5 }}>
          <DlgBtn label={cancelLabel} active={focus === 'cancel'} onClick={onCancel} />
          <DlgBtn label={confirmLabel} active={focus === 'confirm'} onClick={onConfirm} />
        </div>
      </div>
    </div>
  );
}

function DlgBtn({ label, active, onClick }: { label: string; active: boolean; onClick?: () => void }) {
  return (
    <div onClick={onClick} style={{
      cursor: onClick ? 'pointer' : undefined,
      minWidth: FLUID ? 110 : 168, padding: FLUID ? '13px 18px' : '17px 40px', borderRadius: radius.md,
      fontSize: FLUID ? 17 : 26, fontWeight: 700, letterSpacing: 0.2,
      background: active ? '#ffffff' : 'rgba(255,255,255,0.08)',
      color: active ? '#0b0b0f' : color.textSec,
      transform: active ? 'scale(1.07)' : 'scale(1)',
      transformOrigin: 'center',
      transition: 'transform 120ms cubic-bezier(.2,0,0,1)',
      willChange: active ? 'transform' : undefined,
      // Static per-state elevation on the focused (white) button — applied
      // instantly, never animated, so it stays smooth on the weak GPU.
      boxShadow: active ? '0 12px 34px rgba(0,0,0,0.45)' : undefined,
    }}>
      {label}
    </div>
  );
}
