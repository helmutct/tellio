/**
 * ActorScreen — a person page: photo, name, a short bio, and the titles by this
 * actor that the user actually OWNS (one tap to play their copy). Reached from a
 * TitleScreen cast member; Back returns to the title.
 */
import { useEffect, useRef, useState } from 'react';
import { doesFocusableExist, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { fetchPerson, titlesByPersonOwned } from '../lib/enrich';
import type { OwnedTitle, PersonDetail } from '../lib/types';
import { color, font, fontFluid, gap, safe, space } from '../ui/tokens';
import { contentInset } from '../ui/NavRail';
import { isTouchMobile } from '../webShell/deviceClass';
import { PosterRail, type PosterDatum } from '../ui/PosterRail';
import { Icon } from '../ui/Icon';
import { Spinner } from '../ui/Spinner';
import { isPointerDriven } from '../lib/inputMode';
import { getLocale, useT } from '../lib/i18n';


export function ActorScreen({ personId, fallbackName, restoreFocus, onOpenOwned }: {
  personId: number;
  fallbackName: string;
  /** Focus key to restore when re-entered via Back (the card drilled from). */
  restoreFocus?: string;
  onOpenOwned: (owned: OwnedTitle) => void;
}) {
  const t = useT();
  const railWrap = useRef<HTMLDivElement>(null);
  const [person, setPerson] = useState<PersonDetail | null>(null);
  const [titles, setTitles] = useState<OwnedTitle[] | null>(null);

  useEffect(() => {
    let alive = true;
    setPerson(null); setTitles(null);
    void fetchPerson(personId).then((p) => { if (alive) setPerson(p); });
    void titlesByPersonOwned(personId).then((ts) => {
      if (!alive) return;
      setTitles(ts);
      // Land where the user left off (Back → the drilled-from card) or on the first
      // owned title. None → leave focus unset (Back returns); a detail page's rail
      // isn't a valid focus target otherwise.
      const target = restoreFocus && doesFocusableExist(restoreFocus) ? restoreFocus : (ts.length ? 'actor-0' : null);
      if (target) requestAnimationFrame(() => setFocus(target));
    });
    return () => { alive = false; };
  }, [personId, restoreFocus]);

  return (
    <div className="hq-route-in" style={root}>
      <div className="hq-gx" style={{ ...gap(FLUID ? space.md : space.x4), display: 'flex', marginBottom: space.x4 }}>
        <div style={{ width: FLUID ? 96 : 176, height: FLUID ? 96 : 176, borderRadius: 999, overflow: 'hidden', background: color.surfaceHi, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          {person?.profile ? <img src={person.profile} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Icon name="user" size={FLUID ? 36 : 64} />}
        </div>
        <div style={{ flex: 1, minWidth: 0, paddingTop: space.sm }}>
          <h1 style={{ fontSize: FLUID ? fontFluid.h2 : font.h1, fontWeight: font.wBold, margin: 0 }}>{person?.name || fallbackName}</h1>
          {/* O ofício vem do TMDB só em inglês ("Acting"): numa tela em outra língua, fica de fora. */}
          {person?.known_for && getLocale().startsWith('en') && <div style={{ fontSize: FLUID ? fontFluid.label : 22, color: color.textMuted, marginTop: space.xs }}>{person.known_for}</div>}
          {person?.biography && <p style={{ fontSize: FLUID ? fontFluid.body : 26, lineHeight: 1.5, color: color.textSec, marginTop: space.lg, maxWidth: 1100 }}>{person.biography}</p>}
        </div>
      </div>

      {titles === null && <Spinner size={28} />}
      {titles !== null && titles.length === 0 && (
        <div style={{ fontSize: FLUID ? fontFluid.h3 : font.h3, color: color.textSec }}>{t('actor.noneOwned')}</div>
      )}
      {titles && titles.length > 0 && (
        <div ref={railWrap}>
          <PosterRail
            railKey="actor"
            title={t('actor.inYourLibrary')}
            onRowFocus={() => { if (!isPointerDriven()) railWrap.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }}
            items={titles.map<PosterDatum>((o, ci) => ({
              key: `${o.tmdb_id}-${ci}`, poster: o.poster ?? null, title: o.title,
              subtitle: o.year ?? undefined, rating: o.rating ?? null,
              badge: o.kind === 'series' ? t('discover.seriesTag') : undefined,
              onEnter: () => onOpenOwned(o),
            }))}
          />
        </div>
      )}
    </div>
  );
}

const FLUID = isTouchMobile();
const root: React.CSSProperties = {
  position: 'fixed', top: 0, right: 0, overflowY: 'auto', ...contentInset(FLUID),
  padding: FLUID ? `${safe.y}px ${space.lg}px ${space.lg}px` : `${safe.y}px ${space.x5}px ${space.x5}px`,
};
