/**
 * Configurações: idioma, a lista, os celulares que controlam esta TV, a chave
 * do TMDB e o conteúdo adulto.
 */
import { useEffect, useState } from 'react';
import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import type { UserSource } from '../lib/types';
import type { Controle } from '../lib/controle/useControle';
import type { Lista } from '../lib/provedor/fonte';
import { acharChave, PAGINA_DA_CHAVE } from '../lib/provedor/chaveTmdb';
import { CHAVE_MUDOU, gravarChave, lerChave, testarChave } from '../lib/provedor/tmdb';
import { pushBackGuard } from '../lib/backGuard';
import { focusWhenReady } from '../lib/focus';
import { Botao, PeloCelular, SuaLista } from './SuaLista';
import { color, font, fontFluid, gap, radius, safe, space } from '../ui/tokens';
import { contentInset } from '../ui/NavRail';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Icon, type IconName } from '../ui/Icon';
import { Faixa } from '../ui/Faixa';
import { FocusButton } from '../ui/FocusButton';
import { LOCALES, LOCALE_NAMES, getLocale, setLocaleManual, useT, type Locale } from '../lib/i18n';
import { useAdultBrowse, setAdultBrowse, useAdultSearch, setAdultSearch } from '../lib/useSettings';
import { hasNativeTextInput, isTouchMobile } from '../webShell/deviceClass';
import { langTile } from '../lib/focusKeys';
import { avisoDaLista, useLista } from '../ui/AvisoDaLista';

/** O TMDB exige esta frase, neste idioma, de quem usa os dados dele. */
const CREDITO_TMDB = 'This product uses the TMDB API but is not endorsed or certified by TMDB.';

export function SettingsScreen({ sources, canais, controle, onPronta, onTirar, onReler }: {
  sources: UserSource[]; canais: number; controle: Controle; onPronta: (l: Lista) => void; onTirar: () => void; onReler: () => Promise<boolean>;
}) {
  const t = useT();
  const active = getLocale();
  const adultBrowse = useAdultBrowse();
  const adultSearch = useAdultSearch();
  // Where the user sets "My teams" + favorite genres — on the phone, where typing
  // is easy. The TV only reads those prefs (no on-screen keyboard for team search).
  const [trocando, setTrocando] = useState(false);
  const [pareando, setPareando] = useState<'controle' | 'tmdb' | null>(null);
  const [tirando, setTirando] = useState(false);
  const l = useLista();
  const vence = l?.vence;
  const aviso = avisoDaLista(t);
  const [relendo, setRelendo] = useState<'sim' | 'falhou' | null>(null);
  const lida = l?.atualizadaEm ? new Date(l.atualizadaEm * 1000).toLocaleString(active, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null;
  const ate = vence ? new Date(vence * 1000).toLocaleDateString(active, { day: 'numeric', month: 'long', year: 'numeric' }) : null;

  useEffect(() => { void setFocus(`lang-${active}`); }, [active]);
  useEffect(() => (pareando ? pushBackGuard(() => { setPareando(null); focusWhenReady(pareando === 'tmdb' ? 'set-tmdb-add' : 'set-parear'); return true; }) : undefined), [pareando]);

  if (trocando) return <SuaLista controle={controle} onPronta={onPronta} onVoltar={() => { setTrocando(false); focusWhenReady('set-trocar'); }} />;

  return (
    <div style={root} className="hq-route-in">
      {/* Title — no logo (it's in the rail), no lone status word (connection
          lives in the "This TV" block at the foot, where it makes sense). */}
      <header style={{ marginBottom: space.x5 }}>
        <h1 style={{ fontSize: FLUID ? fontFluid.h1 : font.h1, fontWeight: font.wBold, margin: 0 }}>{t('set.title')}</h1>
      </header>

      {/* Language — a native-name tile grid. On the TV canvas (fixed 1920×1080,
          never actually "responsive" the way a browser window is) the grid stays
          a deterministic 4 columns — `LangTile`'s `edge` prop needs a FIXED,
          known column count to correctly mark every left-column tile as the
          D-pad's hand-off-to-rail point (`i % N === 0`); a fluid column count
          would silently break that. On a real phone/desktop browser, though,
          `auto-fill`+`minmax` sizes columns from the ACTUAL viewport width
          instead of a hardcoded "2 columns always" rule — a small 320px phone
          and a large tablet both used to get the same crushed 2-column grid
          (native names like 日本語/한국어/Português barely fit), now each gets
          however many columns its own width actually supports. */}
      <section style={{ marginBottom: space.x5 }}>
        <SectionLabel icon="globe">{t('set.language')}</SectionLabel>
        <div style={{ display: 'grid', gridTemplateColumns: FLUID ? 'repeat(auto-fill, minmax(140px, 1fr))' : 'repeat(4, 1fr)', gap: space.lg }}>
          {LOCALES.map((l, i) => (
            <LangTile key={l} locale={l} active={l === active} edge={FLUID ? i === 0 : i % 4 === 0} onEnter={() => setLocaleManual(l)} />
          ))}
        </div>
      </section>

      {/* A lista, com o vencimento à vista: quando vence, tudo para de tocar. */}
      <section style={{ marginBottom: space.x5 }}>
        <SectionLabel icon="tv">{t('set.list')}</SectionLabel>
        <Card pad={space.lg}>
          {sources.map((s) => (
            <div key={s.source_id} style={{ padding: `${space.sm}px ${space.sm}px ${space.lg}px` }}>
              <div style={{ fontSize: FLUID ? 18 : 24, color: color.text }}>{s.label}</div>
              <div style={{ fontSize: FLUID ? 15 : 20, color: color.textSec, marginTop: 6 }}>
                {[canais ? `${canais.toLocaleString(active)} ${t('set.channels')}` : null, ate && !aviso ? t('set.validUntil', { date: ate }) : null, lida ? t('set.updatedAt', { date: lida }) : null].filter(Boolean).join(' · ')}
              </div>
              {aviso && <div style={{ fontSize: FLUID ? 15 : 20, color: color.warn, marginTop: 6 }}>{aviso} {t('list.renewBody')}</div>}
            </div>
          ))}
          <Faixa k="set-faixa-lista" style={{ display: 'flex', flexWrap: 'wrap' }}>
            <Botao k="set-trocar" edge onEnter={() => setTrocando(true)}>{t('set.changeList')}</Botao>
            {sources.length > 0 && <Botao k="set-reler" onEnter={() => { if (relendo === 'sim') return; setRelendo('sim'); void onReler().then((ok) => setRelendo(ok ? null : 'falhou')); }}>{t(relendo === 'sim' ? 'set.refreshing' : relendo === 'falhou' ? 'set.refreshFailed' : 'set.refresh')}</Botao>}
            {sources.length > 0 && <Botao k="set-tirar" onEnter={() => { if (tirando) onTirar(); else setTirando(true); }}>{tirando ? t('set.removeSure') : t('set.removeList')}</Botao>}
          </Faixa>
        </Card>
      </section>

      {controle.ativo && (
        <section style={{ marginBottom: space.x5 }}>
          <SectionLabel icon="phone">{t('set.phones')}</SectionLabel>
          <Card pad={space.lg}>
            <p style={{ fontSize: 22, color: color.textSec, lineHeight: 1.5, margin: `0 0 ${space.lg}px` }}>{t('set.phonesBody')}</p>
            {controle.celulares.map((c) => (
              <Faixa key={c.id} k={`set-faixa-${c.id}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: `${space.sm}px 0` }}>
                <span style={{ fontSize: 22 }}>{c.nome}</span>
                <Botao k={`set-cel-${c.id}`} edge onEnter={() => { controle.remover(c.id); focusWhenReady('set-parear'); }}>{t('set.phoneRemove')}</Botao>
              </Faixa>
            ))}
            {pareando === 'controle' ? <PeloCelular controle={controle} /> : <Faixa k="set-faixa-parear" style={{ display: 'flex', marginTop: controle.celulares.length ? space.md : 0 }}><Botao k="set-parear" edge onEnter={() => setPareando('controle')}>{t('set.phoneAdd')}</Botao></Faixa>}
          </Card>
        </section>
      )}

      <Tmdb controle={controle} pareando={pareando === 'tmdb'} onParear={(sim) => setPareando(sim ? 'tmdb' : null)} />

      {/* Content — TWO independent SafeSearch opt-ins, both default OFF: (1) BROWSE = adult in
          channels/guide, Movies, Series & Home; (2) SEARCH = adult in search results. Kept
          separate so navigating adult ≠ every search surfacing it. No PIN. */}
      <section style={{ marginBottom: space.x5 }}>
        <SectionLabel icon="tv">{t('set.adultContent')}</SectionLabel>
        <div className="hq-gy" style={{ ...gap(space.md) }}>
          <FocusButton focusKey="set-adult-browse" variant="chip" radiusPx={radius.lg} edge scrollOnFocus onEnter={() => { const v = !adultBrowse; setAdultBrowse(v); }}>
            <div className="hq-gx" style={{
              ...gap(space.lg), display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: `${space.lg}px ${space.xl}px`, background: color.surface, border: `1px solid ${adultBrowse ? color.accent : color.border}`, borderRadius: radius.lg,
            }}>
              <span style={{ fontSize: 22, color: color.text }}>{t('set.adultBrowseDesc')}</span>
              <Badge tone={adultBrowse ? 'accent' : 'neutral'}>{adultBrowse ? t('set.on') : t('set.off')}</Badge>
            </div>
          </FocusButton>
          <FocusButton focusKey="set-adult-search" variant="chip" radiusPx={radius.lg} edge scrollOnFocus onEnter={() => setAdultSearch(!adultSearch)}>
            <div className="hq-gx" style={{
              ...gap(space.lg), display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: `${space.lg}px ${space.xl}px`, background: color.surface, border: `1px solid ${adultSearch ? color.accent : color.border}`, borderRadius: radius.lg,
            }}>
              <span style={{ fontSize: 22, color: color.text }}>{t('set.adultSearchDesc')}</span>
              <Badge tone={adultSearch ? 'accent' : 'neutral'}>{adultSearch ? t('set.on') : t('set.off')}</Badge>
            </div>
          </FocusButton>
        </div>
      </section>

    </div>
  );
}

/** A chave do TMDB. Na TV ela entra pelo celular; aqui só se vê e se tira. */
function Tmdb({ controle, pareando, onParear }: { controle: Controle; pareando: boolean; onParear: (sim: boolean) => void }) {
  const t = useT();
  const [tirando, setTirando] = useState(false);
  // A chave pode chegar do celular com esta tela aberta: mostra na hora que deu certo.
  useEffect(() => {
    const mudou = () => {
      const agora = !!lerChave();
      setTem(agora); setTirando(false); onParear(false);
      focusWhenReady(agora ? 'set-tmdb' : 'set-tmdb-add');
    };
    window.addEventListener(CHAVE_MUDOU, mudou);
    return () => window.removeEventListener(CHAVE_MUDOU, mudou);
  }, [onParear]);
  const [tem, setTem] = useState(() => !!lerChave());
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const guardar = async () => {
    const chave = acharChave(texto);
    if (!chave) { setErro(t('set.tmdbFormat')); return; }
    const r = await testarChave(chave);
    if (r === 'ok') { gravarChave(chave); setTexto(''); setErro(null); }
    else setErro(r === 'recusada' ? t('set.tmdbRefused') : t('list.errNetwork'));
  };
  return (
    <section style={{ marginBottom: space.x5 }}>
      <SectionLabel icon="film">{t('set.tmdb')}</SectionLabel>
      <Card pad={space.lg}>
        <p style={{ fontSize: FLUID ? 16 : 22, color: color.textSec, lineHeight: 1.5, margin: `0 0 ${space.lg}px` }}>{tem ? t('set.tmdbOn') : t('set.tmdbOff')}</p>
        {tem ? <Faixa key="tira" k="set-faixa-tmdb" style={{ display: 'flex' }}><Botao k="set-tmdb" edge onEnter={() => { if (tirando) gravarChave(''); else setTirando(true); }}>{t(tirando ? 'set.removeSure' : 'set.tmdbRemove')}</Botao></Faixa>
          : pareando ? <PeloCelular controle={controle} para="tmdb" />
          : !hasNativeTextInput() ? controle.ativo && <Faixa key="poe" k="set-faixa-tmdb-add" style={{ display: 'flex' }}><Botao k="set-tmdb-add" edge onEnter={() => onParear(true)}>{t('set.tmdbAdd')}</Botao></Faixa>
          : (
            <>
            <ol style={{ margin: `0 0 ${space.lg}px`, paddingLeft: 22, fontSize: 16, color: color.textSec, lineHeight: 1.6 }}>
              <li><a href={PAGINA_DA_CHAVE} target="_blank" rel="noreferrer" style={{ color: color.accentBright }}>{t('set.tmdbStep1')}</a></li>
              <li>{t('set.tmdbStep2')}</li>
              <li>{t('set.tmdbStep3')}</li>
            </ol>
            <form onSubmit={(e) => { e.preventDefault(); void guardar(); }} style={{ display: 'flex', maxWidth: 620 }}>
              <input value={texto} onChange={(e) => setTexto(e.target.value)} aria-label={t('set.tmdbKey')} placeholder={t('set.tmdbKey')} type="text" autoComplete="off" autoCapitalize="none" spellCheck={false}
                style={{ flex: 1, minWidth: 0, padding: 12, fontSize: 16, fontFamily: 'inherit', color: color.text, background: color.bg, border: `1px solid ${color.borderHi}`, borderRadius: radius.md }} />
              <button type="submit" style={{ marginLeft: space.md, padding: '0 18px', border: 'none', borderRadius: radius.md, background: color.accentCta, color: '#fff', fontSize: 16, fontFamily: 'inherit', fontWeight: 600 }}>{t('set.save')}</button>
            </form>
            </>
          )}
        {erro && <p role="alert" style={{ color: color.error, fontSize: FLUID ? 15 : 20, marginBottom: 0 }}>{erro}</p>}
        <p style={{ fontSize: FLUID ? 13 : 17, color: color.textMuted, margin: `${space.lg}px 0 0` }}>{CREDITO_TMDB}</p>
      </Card>
    </section>
  );
}

/** One language option — native name big, ISO code as a quiet tag, a check when
 *  active. Accent fill + ring when active; FocusButton adds the scale/ring focus. */
function LangTile({ locale, active, edge, onEnter }: {
  locale: Locale; active: boolean; edge: boolean; onEnter: () => void;
}) {
  return (
    <FocusButton focusKey={langTile(locale)} variant="chip" radiusPx={radius.lg} edge={edge} scrollOnFocus onEnter={onEnter}>
      <div className="hq-gx" style={{
        ...gap(space.sm), position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: `${space.md}px ${space.lg}px`,
        background: active ? color.surfaceActive : color.surface,
        border: `1px solid ${active ? color.accent : color.border}`, borderRadius: radius.lg,
      }}>
        <span style={{ fontSize: FLUID ? fontFluid.title : 24, fontWeight: 600, lineHeight: 1.15, color: active ? color.accentBright : color.text }}>
          {LOCALE_NAMES[locale]}
        </span>
        {active
          ? <span style={{ color: color.accentBright, flexShrink: 0 }}><Icon name="check" size={20} strokeWidth={2.4} /></span>
          : <span style={{ fontSize: 15, fontWeight: 600, letterSpacing: 1.5, color: color.textMuted, flexShrink: 0 }}>{locale.toUpperCase()}</span>}
      </div>
    </FocusButton>
  );
}

/** A quiet uppercase section header with a small leading icon. */
function SectionLabel({ icon, children }: { icon: IconName; children: React.ReactNode }) {
  return (
    <div className="hq-gx" style={{ ...gap(space.md), display: 'flex', alignItems: 'center', marginBottom: space.lg, color: color.textMuted }}>
      <Icon name={icon} size={20} />
      <span style={{ fontSize: 16, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase' }}>{children}</span>
    </div>
  );
}

const FLUID = isTouchMobile();
const root: React.CSSProperties = {
  position: 'fixed', top: 0, right: 0, overflowY: 'auto', ...contentInset(FLUID),
  padding: FLUID ? `${safe.y}px ${space.lg}px ${space.x5}px` : `${safe.y}px ${space.x6}px ${space.x5}px`,
};
