/** Nenhuma lista por aqui: o caminho é Configurações, onde ela entra. */
import { useEffect } from 'react';
import { focusWhenReady } from '../lib/focus';
import { useT } from '../lib/i18n';
import { isTouchMobile } from '../webShell/deviceClass';
import { Card } from './Card';
import { FocusButton } from './FocusButton';
import { Icon } from './Icon';
import { color, font, fontFluid, lh, radius, space } from './tokens';

export function NoIptvSourceState({ focusKey, autoFocus = false, edge = false, onGoToSettings }: {
  focusKey: string; autoFocus?: boolean; edge?: boolean; onGoToSettings?: () => void;
}) {
  const t = useT();
  const FLUID = isTouchMobile();
  useEffect(() => { if (autoFocus) focusWhenReady(focusKey); }, [autoFocus, focusKey]);
  return (
    <FocusButton focusKey={focusKey} variant="card" radiusPx={radius.xl} edge={edge} scrollOnFocus onEnter={onGoToSettings ?? (() => {})}>
      <Card style={{ maxWidth: FLUID ? '100%' : 640 }} pad={FLUID ? space.xl : space.x4}>
        <span style={{ color: color.accentBright }}><Icon name="tv" size={FLUID ? 28 : 40} /></span>
        <h1 style={{ margin: `${space.lg}px 0 ${space.sm}px`, fontSize: FLUID ? fontFluid.h2 : font.h2, fontWeight: font.wBold, lineHeight: lh.tight }}>{t('home.noIptvTitle')}</h1>
        <p style={{ margin: 0, fontSize: FLUID ? fontFluid.body : font.body, lineHeight: lh.relaxed, color: color.textSec }}>{t('home.noIptvBody')}</p>
      </Card>
    </FocusButton>
  );
}
