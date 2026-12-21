/**
 * Sua lista — a entrada do app. Não há conta: a "senha" é a da lista do
 * provedor. Na Android TV o celular lê um QR e digita por lá; em qualquer
 * aparelho dá para digitar aqui mesmo.
 */
import { useEffect, useState } from 'react';
import { focusWhenReady } from '../lib/focus';
import type { Controle } from '../lib/controle/useControle';
import { useT } from '../lib/i18n';
import { conferir, ListaInvalida, montarCredencial, type ErroDaLista, type Lista } from '../lib/provedor/fonte';
import { pushBackGuard } from '../lib/backGuard';
import { hasNativeTextInput, isTouchMobile } from '../webShell/deviceClass';
import { FocusButton } from '../ui/FocusButton';
import { QrCode } from '../ui/QrCode';
import { Spinner } from '../ui/Spinner';
import { TecladoDaTv } from '../ui/TecladoDaTv';
import { color, font, fontFluid, lh, radius, space } from '../ui/tokens';

const FLUID = isTouchMobile();
const COM_TECLADO = hasNativeTextInput();
type Campo = 'link' | 'servidor' | 'usuario' | 'senha';
const CAMPOS: Campo[] = ['link', 'servidor', 'usuario', 'senha'];

/** Fora do componente para a tela e a página do celular nunca divergirem no nome do erro. */
export function textoDoErro(t: (k: string) => string, e: ErroDaLista): string {
  switch (e) {
    case 'link': return t('list.errLink');
    case 'recusada': return t('list.errRefused');
    case 'inativa': return t('list.errInactive');
    case 'nao-e-painel': return t('list.errNotPanel');
    case 'sem-rede': return t('list.errNetwork');
  }
}

export function SuaLista({ controle, onPronta, onVoltar }: {
  controle: Controle; onPronta: (l: Lista) => void;
  /** Só quando já existe uma lista (Configurações): Voltar desiste da troca. */
  onVoltar?: () => void;
}) {
  const t = useT();
  const [digitando, setDigitando] = useState(!controle.ativo);
  useEffect(() => pushBackGuard(() => {
    if (digitando && controle.ativo) { setDigitando(false); return true; }
    if (onVoltar) { onVoltar(); return true; }
    return false;
  }), [digitando, controle.ativo, onVoltar]);

  return (
    <div style={raiz} className="hq-route-in">
      <div style={{ width: '100%', maxWidth: FLUID ? 520 : 1280 }}>
        <h1 style={{ fontSize: FLUID ? fontFluid.h1 : font.h1, fontWeight: font.wBold, margin: 0 }}>{t('list.title')}</h1>
        {digitando
          ? <Formulario onPronta={onPronta} />
          : <PeloCelular controle={controle} onDigitar={() => setDigitando(true)} />}
        {onVoltar && FLUID && <button type="button" onClick={onVoltar} style={{ ...botao, background: 'transparent', color: color.textSec }}>{t('set.back')}</button>}
      </div>
    </div>
  );
}

/** O QR, com os passos. Serve também a Configurações, para parear outro celular. */
export function PeloCelular({ controle, onDigitar, para }: { controle: Controle; onDigitar?: () => void; para?: 'tmdb' }) {
  const t = useT();
  const { abrirConvite, fecharConvite, convite, semRede, conferindo } = controle;
  const [jaAbriu, setJaAbriu] = useState(false);
  const digita = !!onDigitar; // a função vem nova a cada render e reabriria o código em laço
  useEffect(() => {
    abrirConvite(para);
    focusWhenReady(digita ? 'lista-digitar' : 'lista-codigo');
    return fecharConvite;
  }, [abrirConvite, fecharConvite, digita, para]);
  useEffect(() => {
    if (!convite) return;
    setJaAbriu(true);
    const r = setTimeout(() => abrirConvite(para), Math.max(0, convite.ate - Date.now())); // venceu: outro código
    return () => clearTimeout(r);
  }, [convite, abrirConvite, para]);
  const pareado = jaAbriu && !convite && !semRede;

  return (
    <div style={{ display: 'flex', alignItems: 'center', marginTop: space.x4 }}>
      <div style={{ width: 440, height: 440, flexShrink: 0, marginRight: space.x6, borderRadius: radius.lg, background: convite ? '#fff' : color.surface, display: 'grid', placeItems: 'center' }}>
        {convite ? <QrCode value={convite.url} size={400} /> : pareado && !conferindo
          ? <span style={{ fontSize: 120, color: color.live }}>✓</span> : semRede ? null : <Spinner />}
      </div>
      <div style={{ maxWidth: 720 }}>
        <p style={{ fontSize: font.h3, fontWeight: font.wSemi, margin: 0, lineHeight: lh.normal }}>
          {conferindo ? t('list.checking') : semRede ? t('list.noWifi') : pareado ? t('list.phoneIn') : t('list.scan')}
        </p>
        <p style={{ fontSize: font.body, color: color.textSec, margin: `${space.lg}px 0 ${space.x4}px`, lineHeight: lh.relaxed }}>
          {para ? t(pareado ? 'set.tmdbPaste' : 'set.tmdbScan') : t(pareado ? 'list.phoneInBody' : 'list.scanBody')}
        </p>
        <div style={{ display: 'flex' }}>
          {onDigitar && <Botao k="lista-digitar" onEnter={onDigitar}>{t('list.typeHere')}</Botao>}
          {(pareado || semRede || !onDigitar) && <Botao k="lista-codigo" onEnter={() => abrirConvite(para)}>{t('list.newCode')}</Botao>}
        </div>
      </div>
    </div>
  );
}

function Formulario({ onPronta }: { onPronta: (l: Lista) => void }) {
  const t = useT();
  const [v, setV] = useState<Record<Campo, string>>({ link: '', servidor: '', usuario: '', senha: '' });
  const [campo, setCampo] = useState<Campo>('link');
  const [erro, setErro] = useState<ErroDaLista | null>(null);
  const [conferindo, setConferindo] = useState(false);
  const rotulo: Record<Campo, string> = { link: t('list.link'), servidor: t('list.server'), usuario: t('list.user'), senha: t('list.password') };
  useEffect(() => { if (!COM_TECLADO) focusWhenReady('lista-link'); }, []);

  const entrar = async () => {
    if (conferindo) return;
    setErro(null); setConferindo(true);
    try { onPronta(await conferir(montarCredencial(v))); }
    catch (e) { setErro(e instanceof ListaInvalida ? e.motivo : 'sem-rede'); setConferindo(false); }
  };
  const aviso = <p role="status" style={{ minHeight: 28, margin: `${space.md}px 0`, fontSize: FLUID ? 15 : 22, color: erro ? color.error : color.textSec }}>
    {erro ? textoDoErro(t, erro) : conferindo ? t('list.checking') : t('list.private')}
  </p>;

  if (COM_TECLADO) {
    return (
      <form onSubmit={(e) => { e.preventDefault(); void entrar(); }} style={{ marginTop: space.lg, maxWidth: 520 }}>
        <p style={{ fontSize: FLUID ? fontFluid.body : font.label, color: color.textSec, lineHeight: lh.relaxed }}>{t('list.typeBody')}</p>
        {CAMPOS.map((c) => (
          <label key={c} style={{ display: 'block', marginTop: c === 'servidor' ? space.xxl : space.md, fontSize: 15, color: color.textSec }}>
            {c === 'servidor' && <span style={{ display: 'block', marginBottom: space.md, color: color.textMuted }}>{t('list.or')}</span>}
            {rotulo[c]}
            <input value={v[c]} onChange={(e) => setV({ ...v, [c]: e.target.value })} type={c === 'senha' ? 'password' : c === 'link' || c === 'servidor' ? 'url' : 'text'}
              autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} style={entrada} />
          </label>
        ))}
        {aviso}
        <button type="submit" disabled={conferindo} style={{ ...botao, width: '100%', opacity: conferindo ? 0.6 : 1 }}>{t('list.connect')}</button>
      </form>
    );
  }
  return (
    <div style={{ display: 'flex', marginTop: space.x3 }}>
      <div style={{ width: 520, marginRight: space.x5 }}>
        {CAMPOS.map((c) => (
          <div key={c} style={{ marginTop: c === 'servidor' ? space.x3 : space.md }}>
            <FocusButton focusKey={`lista-${c}`} variant="row" radiusPx={radius.md} onEnter={() => { setCampo(c); focusWhenReady('tec-1-0'); }} onFocus={() => setCampo(c)}>
              <div style={{ ...entrada, marginTop: 0, height: 76, borderColor: campo === c ? color.accent : color.border, overflow: 'hidden' }}>
                <div style={{ fontSize: 17, color: color.textMuted }}>{rotulo[c]}</div>
                <div style={{ fontSize: 24, whiteSpace: 'nowrap', direction: 'ltr', display: 'flex', justifyContent: v[c].length > 32 ? 'flex-end' : 'flex-start' }}>
                  {c === 'senha' ? '•'.repeat(v[c].length) : v[c] || '\u00a0'}
                </div>
              </div>
            </FocusButton>
          </div>
        ))}
        {aviso}
        <Botao k="lista-entrar" onEnter={() => void entrar()}>{t('list.connect')}</Botao>
      </div>
      <TecladoDaTv onTecla={(c) => setV((x) => ({ ...x, [campo]: x[campo] + c }))} onApagar={() => setV((x) => ({ ...x, [campo]: x[campo].slice(0, -1) }))} />
    </div>
  );
}

export function Botao({ k, onEnter, children, edge }: { k: string; onEnter: () => void; children: React.ReactNode; edge?: boolean }) {
  return (
    <div style={{ marginRight: space.lg }}>
      <FocusButton focusKey={k} variant="chip" radiusPx={radius.pill} edge={edge} scrollOnFocus onEnter={onEnter}>
        <span style={{ display: 'inline-block', padding: FLUID ? '10px 18px' : '14px 30px', borderRadius: radius.pill, fontSize: FLUID ? 16 : 24, fontWeight: 600, background: color.surfaceElevated, color: color.text }}>{children}</span>
      </FocusButton>
    </div>
  );
}

const raiz: React.CSSProperties = {
  position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, overflowY: 'auto', background: color.bg, zIndex: 40,
  display: 'flex', justifyContent: 'center', alignItems: FLUID ? 'flex-start' : 'center',
  padding: FLUID ? `calc(${space.x4}px + env(safe-area-inset-top)) ${space.lg}px ${space.x6}px` : `${space.x5}px ${space.x7}px`, boxSizing: 'border-box',
};
const entrada: React.CSSProperties = {
  display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 6, padding: '12px 14px', fontSize: 17, fontFamily: 'inherit',
  color: color.text, background: color.surface, border: `1px solid ${color.borderHi}`, borderRadius: radius.md,
};
const botao: React.CSSProperties = {
  padding: '14px 20px', fontSize: 17, fontWeight: 700, fontFamily: 'inherit', border: 'none', borderRadius: radius.md,
  background: color.accentCta, color: '#fff', cursor: 'pointer',
};
