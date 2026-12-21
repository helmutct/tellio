/**
 * ChannelCard — a focusable live-channel tile. Memoized + cheap so hundreds can
 * exist without slowing D-pad navigation: only the focused card carries the
 * accent ring (FocusButton), non-focused cards dim (opacity — GPU), and the logo
 * <img> mounts only when the card is in/near the visible window (`loadImg`) so we
 * never decode 300 images at once. The memo comparator ignores the handler props
 * (they're stable in behavior) so a rail re-render only touches cards whose
 * dim/loadImg actually changed.
 */
import { memo } from 'react';
import type { Channel } from '../lib/types';
import { color, radius, space } from './tokens';
import { ChannelLogo } from './ChannelLogo';
import { FocusButton } from './FocusButton';
import { Icon } from './Icon';
import { usePlayFailure } from '../lib/playFailures';
import { channelKeyOf } from '../lib/favorites';

export const CARD_W = 224;

/**
 * Altura de um card de canal — para quem precisa RESERVAR o espaço dele antes de
 * ele existir (o esqueleto da fileira).
 *
 * ⚠️ ISTO EXISTE PORQUE O ESQUELETO RESERVAVA A ALTURA ERRADA. `RailSkeleton`
 * chamado sem `cardH` cai no default `POSTER_H` (360px), e as fileiras de canais
 * (Ao vivo / Favoritos / Recentes) faziam exatamente isso. MEDIDO na Home de
 * produção: a seção de canais mede 252px e a de pôster 493px — **241px de erro
 * por fileira, em três fileiras**. Quando os canais chegavam, tudo abaixo subia
 * ~723px de uma vez.
 *
 * O valor é a soma do que o componente monta: o bloco do logo (`logoH`, 120 na
 * escala 1) + o padding do nome (md + lg) + a linha do nome. Confere com os
 * 177px medidos no DOM real.
 */
export const CARD_H = 177;

interface Props {
  channel: Channel;
  focusKey: string;
  dim?: boolean;
  loadImg?: boolean;
  edge?: boolean;
  /** Show a ★ badge — this channel is a favorite (toggled from the player OSD). */
  favorite?: boolean;
  /** SafeSearch: adult channel — blur the logo until focused, with an 18+ chip. */
  adult?: boolean;
  /** When focused, scroll into view — for a vertically-scrolling grid (Search). */
  scrollOnFocus?: boolean;
  /** Optional width override (defaults to CARD_W) — lets a fluid/phone grid size
   *  the card to fit real viewport width instead of the TV's fixed 224px. Logo
   *  box height + name font scale proportionally so it doesn't just crop. */
  width?: number;
  onFocus?: () => void;
  onPlay: () => void;
}

export const ChannelCard = memo(function ChannelCard({
  channel, focusKey, dim, loadImg, edge, favorite, adult, scrollOnFocus, width, onFocus, onPlay,
}: Props) {
  const veil = adult && dim;
  const w = width ?? CARD_W;
  const scale = w / CARD_W;
  const logoH = Math.round(120 * scale);
  const nameFont = Math.max(14, Math.round(22 * scale));
  // Non-blocking "last attempt failed" mark (device-local, self-clearing). Purely
  // informational — the channel is always still playable on click.
  const failed = usePlayFailure(channel.source_id || '', channelKeyOf(channel));
  return (
    <FocusButton focusKey={focusKey} variant="card" radiusPx={radius.md} edge={edge} scrollOnFocus={scrollOnFocus} onFocus={onFocus} onEnter={onPlay}>
      <div className="hq-card" style={{
        width: w,
        // Siblings stay clearly visible (Netflix keeps the row lively); only the
        // focused card pops via scale + brighten + ring. Dead channels read as off.
        opacity: dim ? 0.82 : 1, transition: 'opacity 120ms ease',
      }}>
        <div className="hq-card-logo" style={{ position: 'relative', height: logoH, display: 'grid', placeItems: 'center' }}>
          <span style={{ display: 'grid', filter: veil ? 'blur(16px)' : 'none' }}>
            <ChannelLogo name={channel.name} logo={loadImg ? channel.logo : null} size={Math.round(70 * scale)} />
          </span>
          {adult && <span style={{ position: 'absolute', top: 8, right: 8, padding: '1px 7px', borderRadius: radius.sm, fontSize: 14, fontWeight: 700, color: '#fff', background: 'rgba(190,30,45,0.92)' }}>18+</span>}
          {favorite && <span style={{ position: 'absolute', top: 8, left: 8, color: color.warn }}><Icon name="starFilled" size={20} /></span>}
          {failed && (
            <span aria-hidden style={{
              position: 'absolute', bottom: 8, right: 8, width: 22, height: 22, borderRadius: 999,
              display: 'grid', placeItems: 'center', background: 'rgba(245,158,11,0.5)',
              color: '#fff', fontSize: 15, fontWeight: 800, lineHeight: 1,
            }}>!</span>
          )}
        </div>
        <div style={{ padding: `${space.md}px ${space.lg}px ${space.lg}px` }}>
          <div style={{ fontSize: nameFont, fontWeight: 600, color: color.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{channel.name}</div>
        </div>
      </div>
    </FocusButton>
  );
}, (a, b) =>
  a.channel === b.channel && a.dim === b.dim && a.loadImg === b.loadImg
  && a.edge === b.edge && a.focusKey === b.focusKey
  && a.favorite === b.favorite && a.adult === b.adult && a.scrollOnFocus === b.scrollOnFocus
  && a.width === b.width,
);
