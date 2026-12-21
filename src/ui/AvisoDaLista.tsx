/** A assinatura está para vencer, ou venceu. Só avisa: não pega foco nem bloqueia nada. */
import { useEffect, useReducer, useState } from 'react';
import { getLocale, useT } from '../lib/i18n';
import { lerLista, LISTA_MUDOU } from '../lib/provedor/fonte';
import { avisoDaConta } from '../lib/provedor/validade';
import { useAgora } from '../lib/useAgora';
import { isTouchMobile } from '../webShell/deviceClass';
import { Icon } from './Icon';
import { formatarData } from '../lib/formatoData';

const FLUID = isTouchMobile();
const MOSTRA_MS = 15_000;
const DE_NOVO_MS = 24 * 3600_000;
let mostradoEm = 0, mostrado = '';

/** Redesenha quando a conta muda (renovada, vencida, trocada). */
export function useLista() {
  const [, redesenha] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { window.addEventListener(LISTA_MUDOU, redesenha); return () => window.removeEventListener(LISTA_MUDOU, redesenha); }, []);
  return lerLista();
}

/** O texto do aviso. `soParada`: só quando já não toca. */
export function avisoDaLista(t: ReturnType<typeof useT>, soParada = false): string | null {
  const l = lerLista(), a = avisoDaConta(l, Date.now() / 1000);
  if (!a || (soParada && a === 'vencendo')) return null;
  const date = l?.vence ? formatarData(l.vence, getLocale(), { day: 'numeric', month: 'long' }) : '';
  return a === 'vencendo' ? t('list.expiresOn', { date }) : a === 'vencida' ? t('list.expiredOn', { date })
    : t(a === 'inativa' ? 'list.errInactive' : 'list.errRefused');
}

/** O aviso espera a abertura passar: montar o primeiro formatador de data de um
 *  idioma custa ~140 ms na TV Xiaomi, e na abertura isso atrasava a Home. */
const ESPERA_MS = 4_000;

export function AvisoDaLista() {
  const t = useT();
  useLista(); useAgora();
  const [cedo, setCedo] = useState(true);
  useEffect(() => { const id = setTimeout(() => setCedo(false), ESPERA_MS); return () => clearTimeout(id); }, []);
  const texto = cedo ? null : avisoDaLista(t);
  const [visivel, setVisivel] = useState(false);
  useEffect(() => {
    if (!texto) { setVisivel(false); return; }
    if (texto === mostrado && Date.now() - mostradoEm < DE_NOVO_MS) return;
    mostrado = texto; mostradoEm = Date.now(); setVisivel(true);
  }, [texto]);
  useEffect(() => {
    if (!visivel) return;
    const id = setTimeout(() => setVisivel(false), MOSTRA_MS);
    return () => clearTimeout(id);
  }, [visivel]);
  if (!visivel || !texto) return null;
  return (
    <div role="status" style={{
      position: 'fixed', top: FLUID ? 'calc(12px + env(safe-area-inset-top))' : 28, left: '50%', transform: 'translateX(-50%)', zIndex: 70, pointerEvents: 'none',
      display: 'flex', alignItems: 'center', boxSizing: 'border-box', width: FLUID ? 'calc(100vw - 24px)' : undefined, maxWidth: FLUID ? 560 : 980,
      background: 'rgba(12,13,18,0.97)', border: '1px solid rgba(251,191,36,0.45)', borderRadius: 18,
      padding: FLUID ? '12px 16px' : '18px 26px', boxShadow: '0 20px 60px rgba(0,0,0,0.55)',
    }}>
      <span style={{ color: '#FBBF24', flexShrink: 0, marginRight: FLUID ? 12 : 18 }}><Icon name="bellFilled" size={FLUID ? 22 : 30} /></span>
      <div>
        <div style={{ fontSize: FLUID ? 16 : 26, fontWeight: 700 }}>{texto}</div>
        <div style={{ fontSize: FLUID ? 14 : 20, color: '#9CA3AF', marginTop: 2 }}>{t('list.renewBody')}</div>
      </div>
    </div>
  );
}
