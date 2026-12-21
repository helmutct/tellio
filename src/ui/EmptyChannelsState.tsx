import { color, font, fontFluid, lh, radius, space } from './tokens';
import { Icon } from './Icon';
import { isTouchMobile } from '../webShell/deviceClass';

/**
 * "This source returned zero channels" — a DIFFERENT case from
 * `NoIptvSourceState` (no source registered at all): the user already has a
 * source, but it came back empty (still importing, misconfigured Xtream
 * panel, provider outage). Used to be a single bare centered text line
 * (`t('home.empty')`) with no icon/visual treatment at all — inconsistent
 * with every other empty/onboarding state in the app. Two sizes:
 *  - `full` (default): DiscoverScreen's whole-tab empty state — same icon
 *    badge + headline + subtext shape as `NoIptvSourceState`, so the two
 *    "nothing to watch yet" moments read as one consistent design language
 *    instead of two unrelated ones.
 *  - `compact`: Tv.tsx's channel-list panel and ChannelHero's small preview
 *    pane — much less room, so just an icon + one short line, still nicer
 *    than bare text but not a full card.
 */
export function EmptyChannelsState({ label, size = 'full' }: { label: string; size?: 'full' | 'compact' }) {
  // Same fix as NoIptvSourceState: this card is shared verbatim across TV and
  // phone render paths, but the `font.*` px tokens are tuned for the TV
  // canvas's scale() transform (see webShell/Stage.tsx) — on a real phone
  // (FLUID, no transform) they render at literal, oversized px instead.
  const FLUID = isTouchMobile();
  if (size === 'compact') {
    return (
      <div style={compactRoot}>
        <Icon name="retry" size={FLUID ? 18 : 22} style={{ color: color.textMuted, flexShrink: 0 }} />
        <span style={{ fontSize: FLUID ? fontFluid.body : font.body, color: color.textSec, lineHeight: lh.tight }}>{label}</span>
      </div>
    );
  }
  return (
    <div style={fullRoot}>
      <div style={{ ...badge, width: FLUID ? 44 : 56, height: FLUID ? 44 : 56 }}>
        <Icon name="retry" size={FLUID ? 20 : 26} />
      </div>
      <p style={{ margin: 0, maxWidth: 420, fontSize: FLUID ? fontFluid.body : font.body, lineHeight: lh.relaxed, color: color.textSec }}>
        {label}
      </p>
    </div>
  );
}

const fullRoot: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center',
  gap: space.md, padding: space.x4,
};
const badge: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  width: 56, height: 56, borderRadius: radius.pill,
  background: 'rgba(139,92,246,0.14)', color: color.accentBright,
};
const compactRoot: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center',
  gap: space.sm, padding: space.md, maxWidth: 260,
};
