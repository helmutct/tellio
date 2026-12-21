import { useState } from 'react';
import { readStoredDeviceClass, setStoredDeviceClass } from './deviceClass';

/**
 * First-run "Estou numa TV?" confirmation — a small dismissible banner, NOT a
 * blocking gate. The viewport heuristic in deviceClass.ts already picks a
 * reasonable default immediately (so the app is usable the instant it loads),
 * this just lets the user CONFIRM/OVERRIDE that guess once, persisted on this
 * device from then on. Android TV browsers, unusual monitor sizes, or a phone
 * propped up in a stand can all fool the viewport-size heuristic — this is the
 * escape hatch, deliberately NOT UA-sniffing (confirmed unreliable for Android
 * TV — see plan.md).
 */
export function DeviceClassPrompt({ currentlyBigScreen, onChange }: {
  currentlyBigScreen: boolean;
  onChange: (isBigScreen: boolean) => void;
}) {
  const [dismissed, setDismissed] = useState(() => readStoredDeviceClass() !== null);
  if (dismissed) return null;

  const choose = (cls: 'tv' | 'mobile') => {
    setStoredDeviceClass(cls);
    setDismissed(true);
    onChange(cls === 'tv');
  };

  return (
    <div
      role="dialog"
      aria-label="Confirmar tipo de dispositivo"
      style={{
        position: 'fixed',
        left: '50%',
        bottom: 'max(20px, env(safe-area-inset-bottom))',
        transform: 'translateX(-50%)',
        zIndex: 9999,
        width: 'min(92vw, 460px)',
        padding: '16px 18px',
        borderRadius: 'var(--radius-lg)',
        border: '1px solid var(--border-hi)',
        background: 'rgba(17,17,19,0.97)',
        boxShadow: '0 12px 40px rgba(0,0,0,0.45)',
        color: 'var(--text)',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>
        Você está assistindo em uma TV?
      </div>
      <div style={{ fontSize: 13, color: 'var(--text-sec)', marginBottom: 12, lineHeight: 1.45 }}>
        {currentlyBigScreen
          ? 'Detectamos uma tela grande — confirme para usar a navegação com controle remoto.'
          : 'Detectamos um celular/tablet — confirme para usar a navegação por toque.'}
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        <button
          type="button"
          onClick={() => choose('tv')}
          style={{
            flex: 1, minHeight: 44, borderRadius: 999, border: 'none',
            background: 'var(--accent)', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer',
          }}
        >
          Sim, é uma TV
        </button>
        <button
          type="button"
          onClick={() => choose('mobile')}
          style={{
            flex: 1, minHeight: 44, borderRadius: 999, border: '1px solid var(--border-hi)',
            background: 'transparent', color: 'var(--text)', fontSize: 14, fontWeight: 600, cursor: 'pointer',
          }}
        >
          Não, é celular/PC
        </button>
      </div>
    </div>
  );
}
