/**
 * You — the personal hub (Netflix "My Netflix"): everything that's *yours* in one
 * place — Continue watching · My List · Favorite channels · Upcoming reminders ·
 * Recent channels. Replaces the old single-purpose "My List" tab; the same data
 * libs that feed Home's samples feed the full lists here.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { setFocus, doesFocusableExist } from '@noriginmedia/norigin-spatial-navigation';
import { listResumable, type ResumeListItem } from '../lib/resume';
import { useMyList, type MyListItem } from '../lib/mylist';
import { buildChannelIndex } from '../lib/channelIndex';
import { useFavorites, channelKeyOf } from '../lib/favorites';
import { useRecentChannels } from '../lib/recentChannels';
import { useReminders } from '../lib/reminders';
import { channelIsAdult } from '../lib/genres';
import { useShowAdult } from '../lib/useSettings';
import { useRowWindowing } from '../lib/useRowWindowing';
import type { Channel } from '../lib/types';
import { color, font, fontFluid, space } from '../ui/tokens';
import { contentInset } from '../ui/NavRail';
import { isTouchMobile } from '../webShell/deviceClass';
import { Rail } from '../ui/Rail';
import { PosterRail, type PosterDatum } from '../ui/PosterRail';
import { Icon } from '../ui/Icon';
import { NoIptvSourceState } from '../ui/NoIptvSourceState';
import { railHasFocus } from '../lib/remote';
import { useT } from '../lib/i18n';

export function You({ channels, channelsPending = false, sourceId, restoreFocus, onResume, onOpenMyList, onPlayChannel, onOpenSettings }: {
  /** Depois de um Voltar: o cartaz que a pessoa tinha aberto. */
  restoreFocus?: string;
  channels: Channel[];
  /** A lista ainda não está completa — segura a decisão de foco. */
  channelsPending?: boolean;
  sourceId?: string;
  onResume: (r: ResumeListItem) => void;
  onOpenMyList: (m: MyListItem) => void;
  onPlayChannel: (c: Channel) => void;
  /** FLUID-only: Settings has no tab of its own on the mobile bottom bar (5-tab
   *  cap — see App.tsx's mobileNavItems); it lives here instead, the same
   *  place Netflix/Disney+/Max put Account inside their Profile tab. */
  onOpenSettings?: () => void;
}) {
  const t = useT();
  const myList = useMyList();
  const favorites = useFavorites();
  const recents = useRecentChannels();
  const reminders = useReminders();
  const showAdult = useShowAdult();
  const [cont] = useState<ResumeListItem[]>(() => listResumable());
  const { setFocusedRow, rowRef } = useRowWindowing();

  // ⚠️ ÍNDICE, NÃO BUSCA LINEAR — mesmo defeito da Home. Ver `channelIndex.ts`.
  const chIndex = useMemo(() => buildChannelIndex(channels), [channels]);
  const favChannels = useMemo(() => {
    if (!sourceId) return [];
    const want = new Set(favorites.filter((f) => f.source_id === sourceId).map((f) => f.channel_id));
    return channels.filter((c) => want.has(channelKeyOf(c)) && (showAdult || !channelIsAdult(c)));
  }, [favorites, channels, sourceId, showAdult]);
  const recentChannels = useMemo(() => {
    if (!sourceId) return [];
    return recents.filter((r) => r.source_id === sourceId)
      .map((r) => chIndex.get(channelKeyOf(r.channel)) ?? r.channel)
      .filter((c) => showAdult || !channelIsAdult(c));
  }, [recents, chIndex, sourceId, showAdult]);

  const firstKey = cont.length ? 'you-cont-0'
    : myList.length ? 'you-ml-0'
    : favChannels.length ? 'ch-0-0' // a chave que `Rail` dá às fileiras de canais
    : reminders.length ? 'you-rem-0'
    : recentChannels.length ? 'ch-1-0' : null;
  // ⚠️ FOCA UMA VEZ SÓ, e só quando as listas já podem ser julgadas.
  //
  // Sem a guarda, este efeito re-disparava a cada `firstKey` novo — e as cinco
  // listas chegam em tempos diferentes: `cont` num efeito de montagem, e
  // `favChannels`/`recentChannels` derivadas de `channels`, que sobe por prop
  // do App depois do merge do catálogo. Então o cursor era reposicionado
  // VÁRIAS vezes, inclusive sob um usuário que já estava navegando.
  //
  // E o gate importa tanto quanto a guarda: decidir com `channels` ainda vazio
  // escolhe entre as listas erradas — as duas fileiras de canais nem existem
  // ainda — e a guarda então CONGELA essa escolha. É o mesmo defeito que a
  // Home tinha (ver `didInitialFocus` lá): o alvo estava certo, o instante não.
  //
  // ⚠️ `channelsSettled` não pode esperar canais EXISTIREM: uma fonte só de
  // filmes tem `channels` vazio para sempre, e a tela ficaria sem foco. Espera
  // a fonte estar resolvida — sem `sourceId` não há canal possível, então já
  // dá para decidir.
  const didInitialFocus = useRef(false);
  // ⚠️ `!channelsPending` ENTROU AQUI, e a razão é o bug que este mesmo gate
  // já causou. Ele decide ONDE o foco pousa, e `didInitialFocus` CONGELA essa
  // escolha. Com a vitrine de ≤48 canais, `channels.length > 0` fica true cedo
  // e as fileiras de favoritos/recentes podem ainda não ter os 4 itens que as
  // fazem aparecer — o foco congelaria numa lista que está prestes a crescer.
  const channelsSettled = (!sourceId || channels.length > 0) && !channelsPending;
  useEffect(() => {
    if (didInitialFocus.current || !channelsSettled || !firstKey) return;
    requestAnimationFrame(() => {
      if (didInitialFocus.current) return;
      const alvo = restoreFocus && doesFocusableExist(restoreFocus) ? restoreFocus : firstKey;
      if (!railHasFocus() && doesFocusableExist(alvo)) {
        void setFocus(alvo);
        didInitialFocus.current = true;
      }
    });
  }, [firstKey, channelsSettled, restoreFocus]);

  const empty = !cont.length && !myList.length && !favChannels.length && !reminders.length && !recentChannels.length;

  // No IPTV source at all — same full-bleed onboarding card Discover/Tv show
  // (see NoIptvSourceState's own doc), instead of the generic "your list is
  // empty" message (true but useless here — there's no favorites/continue-
  // watching data to have accumulated without a source, and it used to
  // dead-end with no path to fix it). Full-bleed, no page title above it —
  // stacking this screen's own "Você"/"You" heading on top of the card's
  // OWN title read as two headlines fighting for attention, one more
  // inconsistency versus how Discover/Tv present the identical card.
  if (!sourceId) {
    return (
      <div style={emptyRoot}>
        {/* onGoToSettings keeps the CTA fully in-app (just switches tabs to
         *  Settings, same destination as the "Configurações" row below on a
         *  normal/non-empty You screen) — see NoIptvSourceState's own doc for
         *  why this must never be the browser hand-off here. */}
        <NoIptvSourceState focusKey="you-iptv-setup" autoFocus edge onGoToSettings={onOpenSettings} />
      </div>
    );
  }

  return (
    <div style={root}>
      <h1 style={{ fontSize: FLUID ? fontFluid.h1 : font.h1, fontWeight: font.wBold, margin: `0 ${FLUID ? space.lg : space.x5}px ${space.lg}px` }}>{t('nav.you')}</h1>
      <div className="hq-route-in" style={scroll}>
        {empty && (
          <div style={{ display: 'grid', placeItems: 'center', textAlign: 'center', minHeight: 320, color: color.textSec }}>
            <div><Icon name="bookmark" size={56} /></div>
            <div style={{ fontSize: FLUID ? fontFluid.h3 : font.h3, marginTop: space.lg, maxWidth: 720 }}>{t('mylist.empty')}</div>
          </div>
        )}

        {cont.length > 0 && (
          <div ref={rowRef(0)}>
            <PosterRail railKey="you-cont" title={t('home.continue')} onRowFocus={() => setFocusedRow(0)}
              items={cont.map<PosterDatum>((r, ci) => ({
                key: r.key + ci, poster: r.meta.poster ?? null,
                title: r.meta.kind === 'series' && r.meta.season != null && r.meta.episode != null
                  ? `${r.meta.title} · ${t('title.sxe', { s: String(r.meta.season), e: String(r.meta.episode) })}`
                  : r.meta.title,
                progress: r.dur > 0 ? r.pos / r.dur : undefined, onEnter: () => onResume(r),
              }))} />
          </div>
        )}
        {myList.length > 0 && (
          <div ref={rowRef(1)}>
            <PosterRail railKey="you-ml" title={t('nav.myList')} onRowFocus={() => setFocusedRow(1)}
              items={myList.map<PosterDatum>((m) => ({
                key: m.item_id, poster: m.poster ?? null, title: m.title, subtitle: m.year ?? undefined,
                onEnter: () => onOpenMyList(m),
              }))} />
          </div>
        )}
        {favChannels.length > 0 && (
          <div ref={rowRef(2)}>
            <Rail railIndex={0} title={t('live.favorites')} channels={favChannels.slice(0, 40)} onPlay={onPlayChannel} onRowFocus={() => setFocusedRow(2)}
              isFavorite={() => true} blurAdult={!showAdult} />
          </div>
        )}
        {reminders.length > 0 && (
          <div ref={rowRef(3)}>
            <PosterRail railKey="you-rem" title={t('live.upcoming')} onRowFocus={() => setFocusedRow(3)}
              items={reminders.slice(0, 30).map<PosterDatum>((r) => {
                const ch = chIndex.get(r.channel_id);
                const when = new Date(r.start_epoch * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                return {
                  key: `${r.channel_id}@${r.start_epoch}`, poster: r.logo ?? null, title: r.title,
                  subtitle: `${ch?.name ?? r.channel_id} · ${when}`,
                  onEnter: () => { if (ch) onPlayChannel(ch); },
                };
              })} />
          </div>
        )}
        {recentChannels.length > 0 && (
          <div ref={rowRef(4)}>
            <Rail railIndex={1} title={t('live.recent')} channels={recentChannels.slice(0, 30)} onPlay={onPlayChannel} onRowFocus={() => setFocusedRow(4)}
              blurAdult={!showAdult} />
          </div>
        )}
        {FLUID && onOpenSettings && (
          <button type="button" onClick={onOpenSettings} style={settingsRow}>
            <Icon name="settings" size={22} />
            <span style={{ flex: 1, textAlign: 'left', fontSize: FLUID ? fontFluid.title : font.title, color: color.text }}>{t('home.settings')}</span>
            <span style={{ color: color.textSec, fontSize: 20 }}>›</span>
          </button>
        )}
      </div>
    </div>
  );
}

const FLUID = isTouchMobile();
const root: React.CSSProperties = {
  position: 'fixed', top: 0, right: 0, ...contentInset(FLUID),
  display: 'flex', flexDirection: 'column', overflow: 'hidden', paddingTop: space.x3,
};
const scroll: React.CSSProperties = {
  flex: 1, overflowY: 'auto', padding: `0 ${FLUID ? space.lg : space.x5}px ${FLUID ? space.lg : space.x5}px`,
};
// Same full-bleed "no source" treatment Discover/Tv use — see their own
// `emptyRoot` styles.
const emptyRoot: React.CSSProperties = {
  position: 'fixed', top: 0, right: 0, overflowY: 'auto', ...contentInset(FLUID),
  padding: `${space.x5}px`, display: 'grid', placeItems: 'center', background: color.bg,
};
// FLUID-only Settings row — Settings has no bottom-tab of its own on mobile
// (5-tab cap), so it lives here instead, matching where Netflix/Disney+/Max
// put Account inside their Profile tab.
const settingsRow: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: space.md, width: '100%', marginTop: space.x4,
  padding: `${space.md}px ${space.sm}px`, background: 'none', border: 'none',
  borderTop: `1px solid ${color.border}`, cursor: 'pointer', WebkitTapHighlightColor: 'transparent',
};
