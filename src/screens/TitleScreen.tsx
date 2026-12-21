/**
 * TitleScreen — the cinematic detail page for a movie or series. Enriches the
 * (messy) provider title into rich TMDB metadata (hero backdrop, year · ★ · age ·
 * runtime · genres, plot, cast photos) and surfaces OWNED related rails — more
 * with the lead actor, the rest of the franchise, more like this — each a tap
 * from playing the user's own copy. Series get a season picker + episode list.
 * Degrades gracefully to name + Play when nothing matches.
 */
import { useEffect, useRef, useState } from 'react';
import { doesFocusableExist, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { temTrailer } from '../ui/TrailerOverlay';
import { fichaDaSerie, fichaDoFilme } from '../lib/fichaDoProvedor';
import { enrichTitle, fetchSeasonEpisodes, franchiseOwned, similarTitles, titlesByPersonOwned } from '../lib/enrich';
import { fetchSeriesDetail, fetchVodInfo } from '../lib/vod';
import { getResume, isWatched } from '../lib/resume';
import { seriesSizeLabel } from '../lib/seriesLabel';
import { seriesPlayTarget, episodeStatus, orderedEpisodes } from '../lib/seriesProgress';
import { useInMyList, addToMyList, removeFromMyList, myListItemId } from '../lib/mylist';
import type { EpisodeMeta, OwnedTitle, SeriesDetail, SeriesEpisode, TitleEnrichment, VodInfo, VodItem, VodVersion } from '../lib/types';
import { color, font, fontFluid, radius, safe, space } from '../ui/tokens';
import { contentInset } from '../ui/NavRail';
import { isTouchMobile } from '../webShell/deviceClass';
import { Faixa } from '../ui/Faixa';
import { FocusButton } from '../ui/FocusButton';
import { PosterRail, type PosterDatum } from '../ui/PosterRail';
import { Icon } from '../ui/Icon';
import { Badge } from '../ui/Badge';
import { Spinner } from '../ui/Spinner';
import { isPointerDriven } from '../lib/inputMode';
import { useT } from '../lib/i18n';

interface RelRail { key: string; title: string; items: OwnedTitle[] }

/** Age-rating → severity colour (modern apps colour-code the badge so the
 *  audience is readable at a glance from the couch). Handles BR ClassInd
 *  (L/10/12/14/16/18), US MPAA (G/PG/PG-13/R/NC-17) and US TV (TV-G…TV-MA).
 *  Unknown → neutral surface. */
function ageColor(rating: string): string {
  const r = rating.trim().toUpperCase();
  if (['L', 'LIVRE', 'G', 'TV-G', 'TV-Y', 'U', 'AL', '0'].includes(r)) return '#16A34A';   // all ages
  if (['10', 'PG', 'TV-PG', 'TV-Y7', '6', '7', '9'].includes(r)) return '#7C3AED';         // guidance
  if (['12', '12A', 'PG-13', '13'].includes(r)) return '#D97706';                            // teen
  if (['14', 'TV-14'].includes(r)) return '#EA580C';                                         // older teen
  if (['15', '16'].includes(r)) return '#DC2626';                                            // mature
  if (['18', 'R', 'NC-17', 'TV-MA', 'X', '17', 'A'].includes(r)) return '#991B1B';           // adult
  const n = parseInt(r, 10);
  if (!Number.isNaN(n)) {
    if (n <= 0) return '#16A34A';
    if (n < 12) return '#7C3AED';
    if (n < 14) return '#D97706';
    if (n < 16) return '#EA580C';
    if (n < 18) return '#DC2626';
    return '#991B1B';
  }
  return color.surfaceElevated;
}

/** "leg · HD" → "Legendado · HD", no idioma da pessoa. */
function nomeDaVersao(rotulo: string, t: (k: string) => string): string {
  return rotulo.split(' · ').filter(Boolean)
    .map((r) => (r === 'leg' ? t('version.sub') : r === 'dub' ? t('version.dub') : r === 'dual' ? t('version.dual') : r)).join(' · ');
}

/** A temporada aberta em cada série, para o Voltar do player cair na mesma lista. */
const temporadaAberta = new Map<string, string>();

function temporadaInicial(sd: SeriesDetail, sourceId: string, aberta?: string): string {
  if (aberta && sd.seasons[aberta]) return aberta;
  const ep = seriesPlayTarget(sd, sourceId)?.episode;
  const chaves = Object.keys(sd.seasons);
  return chaves.find((k) => sd.seasons[k].some((e) => e.episode_id === ep?.episode_id)) ?? chaves[0] ?? '';
}

export function TitleScreen({ sourceId, item, restoreFocus, onPlayMovie, onPlayEpisode, onOpenActor, onOpenOwned, onPlayTrailer, onRemoveResume }: {
  sourceId: string;
  item: VodItem;
  /** When this page is re-entered via Back, the focus key of the card the user
   *  drilled from — restored once the page is interactive so they land exactly
   *  where they left (scroll follows focus). Undefined on a fresh open → Play. */
  restoreFocus?: string;
  onPlayMovie: (it: VodItem, version?: VodVersion) => void;
  onPlayEpisode: (ep: SeriesEpisode, seriesName: string, cover: string | null, seriesTmdbId?: number | null, queue?: SeriesEpisode[]) => void;
  onOpenActor: (personId: number, name: string) => void;
  onOpenOwned: (owned: OwnedTitle) => void;
  onPlayTrailer: (youtubeKey: string) => void;
  /** Forget this title's saved position (the "Remove from Continue watching"
   *  action) and leave the page. Only wired/shown when there's a resume point. */
  onRemoveResume: (mediaKey: string) => void;
}) {
  const t = useT();
  const isSeries = item.kind === 'series';
  const railWraps = useRef<Record<string, HTMLElement | null>>({});
  const [enr, setEnr] = useState<TitleEnrichment | null>(null);
  const [loading, setLoading] = useState(true);
  const [series, setSeries] = useState<SeriesDetail | null>(null);
  const [season, setSeason] = useState<string>('');
  const [rails, setRails] = useState<RelRail[]>([]);
  const [providerCast, setProviderCast] = useState<string | null>(null);
  const [epMeta, setEpMeta] = useState<Record<number, EpisodeMeta>>({});
  const [relDone, setRelDone] = useState(false);
  const ranRelated = useRef(false);
  const restored = useRef(false);
  const voltou = useRef(!!restoreFocus);
  useEffect(() => { if (season) temporadaAberta.set(item.id, season); }, [season, item.id]);

  // Enrich (+ series detail) on mount.
  useEffect(() => {
    let alive = true;
    setLoading(true); setEnr(null); setSeries(null); setRails([]); setProviderCast(null); ranRelated.current = false;
    const load = async () => {
      let seed = item.tmdb_id ?? undefined;
      let sd: SeriesDetail | null = null;
      let info: VodInfo | null = null;
      if (isSeries) {
        sd = await fetchSeriesDetail(sourceId, item.id).catch(() => null);
        if (sd && !seed && sd.tmdb_id) seed = sd.tmdb_id;
      } else {
        // As listagens não trazem o id do TMDB; a ficha do filme traz.
        info = await fetchVodInfo(sourceId, item.id);
        if (!seed && info.tmdb_id) seed = info.tmdb_id;
      }
      const e = await enrichTitle(item.name, { kind: isSeries ? 'tv' : 'movie', tmdbId: seed, year: item.year, capa: item.icon });
      if (!alive) return;
      setSeries(sd);
      // A temporada onde a pessoa parou, e não sempre a primeira.
      if (sd) setSeason(temporadaInicial(sd, sourceId, voltou.current ? temporadaAberta.get(item.id) : undefined));
      // Graceful degradation: if TMDB can't match (common for messy localized
      // titles), show the provider's OWN metadata instead of a bare page.
      if (e) {
        // O TMDB manda; o que faltar nele, o provedor completa.
        setEnr({ ...e, overview: e.overview || info?.plot || sd?.plot || null, backdrop: e.backdrop || info?.backdrop || sd?.backdrop || null });
      } else {
        setEnr(info ? fichaDoFilme(info, item.name, item.icon) : sd ? fichaDaSerie(sd, item.name, item.icon) : null);
        setProviderCast((info?.cast || sd?.cast || '').trim() || null);
      }
      setLoading(false);
    };
    void load();
    return () => { alive = false; };
  }, [sourceId, item, isSeries]);

  // Owned related rails — loaded once enrichment lands.
  useEffect(() => {
    if (!enr || ranRelated.current) return;
    ranRelated.current = true;
    const lead = enr.cast[0];
    void Promise.all([
      enr.tmdb_id ? similarTitles(enr.tmdb_id, enr.media_type) : Promise.resolve<OwnedTitle[]>([]),
      enr.collection_id ? franchiseOwned(enr.collection_id) : Promise.resolve<OwnedTitle[]>([]),
      lead ? titlesByPersonOwned(lead.person_id) : Promise.resolve<OwnedTitle[]>([]),
    ]).then(([similar, franchise, withLead]) => {
      const out: RelRail[] = [];
      const seen = new Set<string>([item.id]);
      const dedupe = (list: OwnedTitle[]) => list.filter((o) => !seen.has(o.play_id) && (seen.add(o.play_id), true));
      // Lead with the franchise (sequels are the strongest "same thing"), then the ranked
      // "More like this", then the actor rail.
      if (franchise.length) out.push({ key: 'relF', title: t('title.partOf', { name: enr.collection_name || '' }), items: dedupe(franchise) });
      const sim = dedupe(similar);
      if (sim.length) out.push({ key: 'relS', title: t('title.moreLike'), items: sim });
      if (lead && withLead.length) out.push({ key: 'relA', title: t('title.moreWith', { name: lead.name }), items: dedupe(withLead) });
      setRails(out.filter((r) => r.items.length));
      setRelDone(true);
    });
  }, [enr, t, item.id]);

  // Initial focus / Back-restore. On a FRESH open (no restoreFocus) land on Play
  // immediately (it renders at first paint). On Back (restoreFocus set) land on the
  // exact card the user drilled from once it exists — scroll follows focus via the
  // rails' scrollIntoView — falling back to Play once the related rails have settled
  // if that card never materialises (e.g. related came back empty this time). Runs
  // once per mount.
  useEffect(() => {
    if (restored.current) return;
    if (!restoreFocus) {
      if (doesFocusableExist('title-play')) {
        restored.current = true;
        requestAnimationFrame(() => setFocus('title-play'));
      }
      return;
    }
    if (doesFocusableExist(restoreFocus)) {
      restored.current = true;
      const k = restoreFocus;
      requestAnimationFrame(() => {
        void setFocus(k);
        // The related rails may still be settling their vertical offset when focus
        // lands (hero / cast / seasons above finish laying out a frame or two
        // later), so the card's own onRowFocus scrollIntoView can compute against a
        // stale layout and leave the page pinned at the top — the reported "focus is
        // on the similar-titles card but the scroll stays at top" bug. Re-assert the
        // scroll for the owning rail once layout has settled. (block:'start' —
        // 'nearest' no-ops on the TV's Chromium ~69, see useRowWindowing.)
        const railKey = Object.keys(railWraps.current).find((rk) => k.startsWith(`${rk}-`));
        if (railKey) {
          setTimeout(() => railWraps.current[railKey]?.scrollIntoView({ block: 'start' }), 160);
        }
      });
      return;
    }
    if (relDone && doesFocusableExist('title-play')) {
      restored.current = true;
      requestAnimationFrame(() => setFocus('title-play'));
    }
  }, [rails, relDone, restoreFocus]);

  // TMDB per-episode metadata (still · synopsis · runtime · air date · rating) for
  // the selected season — the rich layer merged onto the provider's playable
  // episodes. Keyed by episode_number; empty when there's no TMDB match (the
  // provider's bare titles still render + play).
  useEffect(() => {
    const tmdb = enr?.tmdb_id || item.tmdb_id || null;
    if (!isSeries || !tmdb || !season) { setEpMeta({}); return; }
    let alive = true;
    setEpMeta({});
    void fetchSeasonEpisodes(tmdb, parseInt(season, 10)).then((eps) => {
      if (!alive) return;
      const map: Record<number, EpisodeMeta> = {};
      for (const e of eps) map[e.episode_number] = e;
      setEpMeta(map);
    });
    return () => { alive = false; };
  }, [enr, item, season, isSeries]);

  const poster = enr?.poster || item.icon;
  // "Continue" instead of "Play" when this movie has a saved resume position. The
  // key mirrors the backend envelope id (xvod-movie-{source}-{streamId}).
  const resumeKey = isSeries ? null : `xvod-movie-${item.source_id ?? sourceId}-${item.id}`;
  const resumePos = resumeKey ? getResume(resumeKey) : null;
  // Watched (finished ≥90%, credits-time tolerance) → "Watch again"; a mid-point
  // resume → "Continue"; otherwise → "Watch". Mirrors Netflix/Apple/Prime.
  const watched = resumeKey ? isWatched(resumeKey) : false;
  // Series roll-up: which episode Play launches (resume in-progress → next unwatched →
  // restart when fully watched), computed over the per-episode resume/watched store.
  const seriesTarget = isSeries && series ? seriesPlayTarget(series, sourceId) : null;
  // Full ordered episode list = the binge queue passed to the player so it auto-advances.
  const seriesQueue = series ? orderedEpisodes(series) : undefined;
  const seriesTag = seriesTarget
    ? t('title.sxe', { s: String(seriesTarget.episode.season), e: String(seriesTarget.episode.episode) })
    : null;
  const seriesPlayLabel = seriesTarget
    ? (seriesTarget.kind === 'resume' ? t('title.resume')
      : seriesTarget.kind === 'restart' ? t('title.watchAgain')
      : t('title.play'))
    : t('title.play');
  const playLabel = isSeries
    ? (seriesTag ? `${seriesPlayLabel} · ${seriesTag}` : seriesPlayLabel)
    : resumePos != null ? t('title.resume') : watched ? t('title.watchAgain') : t('title.play');
  // "N seasons" (or "N episodes") — prefer the REAL owned season map (accurate to what's
  // actually in the user's catalog, like Netflix showing what's available); fall back to
  // TMDB's counts for a series whose detail hasn't loaded yet.
  const seriesSize = isSeries
    ? seriesSizeLabel(
        series ? Object.keys(series.seasons).length : enr?.number_of_seasons,
        series ? Object.values(series.seasons).flat().length : enr?.number_of_episodes,
      )
    : null;

  // My List (account-synced watch-later) toggle for this title.
  const srcId = item.source_id ?? sourceId;
  const myTmdb = enr?.tmdb_id || item.tmdb_id || null;
  const myId = myListItemId({ source_id: srcId, play_id: item.id });
  const inList = useInMyList(myId);
  const toggleMyList = () => {
    if (inList) { void removeFromMyList(myId); return; }
    void addToMyList({
      item_id: myId, tmdb_id: myTmdb, title: enr?.title || item.name,
      poster: enr?.poster ?? item.icon ?? null, kind: isSeries ? 'series' : 'movie',
      source_id: srcId, play_id: item.id, ext: item.ext, year: enr?.year ?? null,
    });
  };
  const episodes: SeriesEpisode[] = series && season ? (series.seasons[season] || []) : [];
  const fmtRuntime = (m?: number | null) => (m ? `${Math.floor(m / 60)}h ${m % 60}m`.replace(/^0h /, '') : null);
  // Compact vote count for the ★ pill (12345 → "12k") — signals the rating's weight.
  const fmtVotes = (n?: number | null): string | null =>
    (n && n > 0 ? (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n)) : null);
  // "About" panel fields — TMDB cast names (or the provider's comma list as fallback),
  // the original title when it differs, and origin (country · original-language code).
  const castNames = (enr?.cast?.length ? enr.cast.slice(0, 8).map((c) => c.name).join(', ') : providerCast) || null;
  const origTitleLine = enr?.original_title && enr.original_title !== enr?.title ? enr.original_title : null;
  const countryLine = [
    (enr?.countries ?? []).join(', ') || null,
    enr?.original_language ? enr.original_language.toUpperCase() : null,
  ].filter(Boolean).join(' · ') || null;

  const seriesTmdb = myTmdb;
  const playPrimary = () => {
    if (isSeries) {
      // Resume the right episode (in-progress / next unwatched), not always S1E1.
      const ep = seriesTarget?.episode || episodes[0] || Object.values(series?.seasons || {}).flat()[0];
      if (ep) onPlayEpisode(ep, enr?.title || item.name, poster, seriesTmdb, seriesQueue);
    } else {
      onPlayMovie(item);
    }
  };

  // Distinct playable versions of this movie (Subtitled / Dubbed / 4K …). Empty
  // label = the default copy. A chooser is shown only when there's a real choice;
  // either way the others ride along as playback fallbacks.
  const versionChoices: VodVersion[] = (() => {
    const byLabel = new Map<string, VodVersion>();
    for (const v of item.versions ?? []) if (!byLabel.has(v.label)) byLabel.set(v.label, v);
    return [...byLabel.values()];
  })();
  const showVersions = !isSeries && versionChoices.length >= 2;

  return (
    <div className="hq-route-in" style={root}>
      {/* CINEMATIC full-bleed backdrop hero (Netflix/Apple-TV pattern). All
          spacing is margin-based — Tizen 5.5's Chromium 69 has NO flexbox `gap`. */}
      <div style={heroWrap}>
        {enr?.backdrop
          ? <div style={{ ...heroBg, backgroundImage: `url(${enr.backdrop})` }} />
          : poster
            ? <div style={{ ...heroBg, backgroundImage: `url(${poster})`, filter: 'blur(34px)', transform: 'scale(1.25)' }} />
            : <div style={{ ...heroBg, background: 'radial-gradient(1000px 700px at 25% 12%, rgba(139,92,246,0.22), #08080b)' }} />}
        <div style={heroFadeBottom} />
        {!FLUID && <div style={heroFadeLeft} />}
        <div style={heroContent}>
          <h1 style={heroTitle}>{enr?.title || item.name}</h1>
          {enr?.tagline && <p style={heroTagline}>{enr.tagline}</p>}
          <div style={metaRow}>
            {enr?.rating != null && (
              <span style={{ ...metaItem, ...ratingPill }}>
                <Icon name="star" size={20} style={{ color: color.warn }} />
                <span style={{ marginLeft: 6, color: color.text, fontWeight: font.wBold }}>{enr.rating.toFixed(1)}</span>
                {fmtVotes(enr.vote_count) && <span style={{ marginLeft: 6, color: color.textMuted, fontWeight: font.wMed, fontSize: 16 }}>({fmtVotes(enr.vote_count)})</span>}
              </span>
            )}
            {enr?.age_rating && (
              <span style={{ ...metaItem, ...ageBadge, background: ageColor(enr.age_rating) }}>{enr.age_rating}</span>
            )}
            {enr?.year && <span style={{ ...metaItem, ...factItem }}>{enr.year}</span>}
            {fmtRuntime(enr?.runtime) && <span style={{ ...metaItem, ...factItem }}>{fmtRuntime(enr?.runtime)}</span>}
            {isSeries && <span style={metaItem}><Badge tone="accent">{t('vod.series')}</Badge></span>}
            {seriesSize && <span style={{ ...metaItem, ...factItem }}>{seriesSize}</span>}
            {(enr?.genres ?? []).slice(0, 3).map((g) => <span key={g} style={{ ...metaItem, ...genreChip }}>{g}</span>)}
          </div>
          <div style={actionsRow}>
            {showVersions ? versionChoices.map((v, i) => (
              <span key={v.label || 'def'} style={actionWrap}>
                <FocusButton focusKey={i === 0 ? 'title-play' : `ver-${i}`} variant="chip" radiusPx={radius.pill} edge={i === 0} scrollOnFocus onEnter={() => onPlayMovie(item, v)}>
                  <span style={i === 0 ? playBtn : playBtnAlt}><Icon name="play" size={22} />&nbsp;{nomeDaVersao(v.label, t) || playLabel}</span>
                </FocusButton>
              </span>
            )) : (
              <span style={actionWrap}>
                <FocusButton focusKey="title-play" variant="chip" radiusPx={radius.pill} edge scrollOnFocus onEnter={playPrimary}>
                  <span style={playBtn}><Icon name="play" size={22} />&nbsp;{playLabel}</span>
                </FocusButton>
              </span>
            )}
            {enr?.trailer && temTrailer() && (
              <span style={actionWrap}>
                <FocusButton focusKey="title-trailer" variant="chip" radiusPx={radius.pill} scrollOnFocus onEnter={() => onPlayTrailer(enr.trailer!)}>
                  <span style={playBtnAlt}><Icon name="play" size={20} />&nbsp;{t('title.trailer')}</span>
                </FocusButton>
              </span>
            )}
            <span style={actionWrap}>
              <FocusButton focusKey="title-mylist" variant="chip" radiusPx={radius.pill} scrollOnFocus onEnter={toggleMyList}>
                <span style={playBtnAlt}><Icon name={inList ? 'check' : 'plus'} size={20} />&nbsp;{inList ? t('title.inList') : t('title.addToList')}</span>
              </FocusButton>
            </span>
            {resumeKey && resumePos != null && (
              <span style={actionWrap}>
                <FocusButton focusKey="title-remove" variant="chip" radiusPx={radius.pill} scrollOnFocus onEnter={() => onRemoveResume(resumeKey)}>
                  <span style={playBtnAlt}><Icon name="trash" size={20} />&nbsp;{t('title.removeContinue')}</span>
                </FocusButton>
              </span>
            )}
          </div>
          {loading && <div style={{ marginTop: space.lg }}><Spinner size={26} /></div>}
        </div>
      </div>

      {/* Sinopse + ficha — the FULL synopsis (NEVER clamped; the page scrolls) plus
          every field we resolved, the Apple-TV/Prime "About" panel. This is where a
          long description lives in full and where original title / country / cast /
          topics surface. Shown whenever we resolved anything worth reading. */}
      {(enr?.overview || castNames || enr?.director || countryLine || origTitleLine || (enr?.keywords?.length)) ? (
        <section style={aboutSection}>
          <h2 style={sectionTitle}>{t('title.about')}</h2>
          {enr?.overview && <p style={aboutOverview}>{enr.overview}</p>}
          <div style={fichaGrid}>
            {enr?.director && <FichaRow label={t('title.director')} value={enr.director} />}
            {castNames && <FichaRow label={t('title.cast')} value={castNames} />}
            {origTitleLine && <FichaRow label={t('title.originalTitle')} value={origTitleLine} />}
            {countryLine && <FichaRow label={t('title.country')} value={countryLine} />}
          </div>
          {enr?.keywords?.length ? (
            <div style={{ marginTop: space.lg }}>
              <div style={{ fontSize: 18, color: color.textMuted, marginBottom: space.sm }}>{t('title.keywords')}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap' }}>
                {enr.keywords.slice(0, 12).map((k) => <span key={k} style={kwChip}>{k}</span>)}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Series: season picker + episodes */}
      {isSeries && series && Object.keys(series.seasons).length > 0 && (
        <section style={{ marginBottom: space.x4 }}>
          {Object.keys(series.seasons).length > 1 && (
            <Faixa k="title-temporadas" entrada={`season-${Math.max(0, Object.keys(series.seasons).indexOf(season))}`} style={{ marginBottom: space.lg }}>
              {Object.keys(series.seasons).map((s, i) => (
                <span key={s} style={{ display: 'inline-block', marginRight: space.sm, marginBottom: space.sm }}>
                  <FocusButton focusKey={`season-${i}`} variant="chip" radiusPx={radius.pill} edge={i === 0} scrollOnFocus onEnter={() => setSeason(s)}>
                    <span style={{ ...chip, ...(season === s ? chipActive : {}) }}>{t('title.season', { n: s })}</span>
                  </FocusButton>
                </span>
              ))}
            </Faixa>
          )}
          <div>
            {episodes.map((ep, i) => {
              const epNum = ep.episode || i + 1;
              const m = epMeta[epNum];
              const epTitleText = m?.name || ep.title || t('title.episode', { n: String(epNum) });
              const st = episodeStatus(sourceId, ep);
              const metaBits = [
                m?.runtime ? fmtRuntime(m.runtime) : null,
                m?.air_date || null,
                m?.vote_average ? `★ ${m.vote_average.toFixed(1)}` : null,
              ].filter(Boolean) as string[];
              return (
                <div key={ep.episode_id} style={{ marginBottom: space.md, maxWidth: 1180 }}>
                  <FocusButton focusKey={`ep-${i}`} variant="row" radiusPx={radius.md} edge scrollOnFocus onEnter={() => onPlayEpisode(ep, enr?.title || item.name, poster, seriesTmdb, seriesQueue)}>
                    <div style={epCard}>
                      <div style={epStill}>
                        {m?.still
                          ? <img src={m.still} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          : <Icon name="play" size={30} />}
                        <span style={epNumBadge}>{epNum}</span>
                        {/* Watched tick (finished ≥90%) — Netflix/Prime episode-list standard. */}
                        {st.watched && (
                          <span style={epWatchedBadge}><Icon name="check" size={16} /></span>
                        )}
                        {/* Resume progress on an in-progress episode. */}
                        {st.progress != null && (
                          <span style={epProgressTrack}><span style={{ ...epProgressFill, width: `${Math.round(st.progress * 100)}%` }} /></span>
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <span style={epTitleText_}>{epTitleText}</span>
                        {metaBits.length > 0 && <div style={epMetaLine}>{metaBits.join('  ·  ')}</div>}
                        {m?.overview ? <p style={epOverview}>{m.overview}</p> : null}
                      </div>
                    </div>
                  </FocusButton>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Cast */}
      {enr?.cast?.length ? (
        <section style={{ marginBottom: space.x4 }}>
          <h2 style={sectionTitle}>{t('title.cast')}</h2>
          <div style={castRow}>
            {enr.cast.slice(0, 12).map((c, i) => (
              <span key={c.person_id} style={{ display: 'inline-block', marginRight: space.lg }}>
                <FocusButton focusKey={`cast-${i}`} variant="card" radiusPx={radius.pill} edge={i === 0} scrollOnFocus onEnter={() => onOpenActor(c.person_id, c.name)}>
                  <div style={{ width: 132, textAlign: 'center' }}>
                    <div style={castPhoto}>
                      {c.profile ? <img src={c.profile} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Icon name="user" size={48} />}
                    </div>
                    <div style={{ fontSize: 20, color: color.text, marginTop: space.sm, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</div>
                    {c.character ? <div style={{ fontSize: 17, color: color.textMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.character}</div> : null}
                  </div>
                </FocusButton>
              </span>
            ))}
          </div>
        </section>
      ) : null}

      {/* Owned related rails. Each is wrapped so focusing a card scrolls the rail
          into view — without this the page wouldn't follow focus down to "More
          like this" (the detail page is a scroll container; PosterCards, unlike the
          windowed browse screens, carry no vertical-scroll of their own). */}
      {rails.map((r) => (
        <div key={r.key} ref={(el) => { railWraps.current[r.key] = el; }}>
          <PosterRail
            railKey={r.key}
            title={r.title}
            onRowFocus={() => { if (!isPointerDriven()) railWraps.current[r.key]?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }}
            items={r.items.map<PosterDatum>((o, ci) => ({
              key: `${o.tmdb_id}-${ci}`, poster: o.poster ?? null, title: o.title,
              subtitle: o.year ?? undefined, rating: o.rating ?? null,
              // Kind tag so a mixed "More like this" (movies + series) reads at a glance,
              // matching the Home/browse cards. Omit on movies (redundant).
              badge: o.kind === 'series' ? t('discover.seriesTag') : undefined,
              onEnter: () => onOpenOwned(o),
            }))}
          />
        </div>
      ))}
    </div>
  );
}

/** One "label: value" line in the About ficha. Label is a fixed-width column
 *  so values align — TV/desktop only; on a narrow phone (~300px of content
 *  after page padding) a 200px label left almost no room for the value, so
 *  FLUID stacks label above value instead. */
function FichaRow({ label, value }: { label: string; value: string }) {
  if (FLUID) {
    return (
      <div style={{ margin: `0 0 ${space.md}px`, fontSize: fontFluid.body, lineHeight: 1.4 }}>
        <div style={{ color: color.textMuted, fontSize: fontFluid.label, marginBottom: 2 }}>{label}</div>
        <div style={{ color: color.text }}>{value}</div>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', margin: `0 0 ${space.md}px`, fontSize: 21, lineHeight: 1.4 }}>
      <span style={{ flex: '0 0 200px', color: color.textMuted }}>{label}</span>
      <span style={{ flex: 1, color: color.text }}>{value}</span>
    </div>
  );
}

const FLUID = isTouchMobile();
const ROOT_PAD_X = FLUID ? space.lg : space.x5;
const root: React.CSSProperties = {
  position: 'fixed', top: 0, right: 0, overflowY: 'auto', ...contentInset(FLUID),
  padding: `${safe.y}px ${ROOT_PAD_X}px ${space.x5}px`,
};
const heroWrap: React.CSSProperties = {
  position: 'relative', height: FLUID ? 340 : 560, overflow: 'hidden',
  margin: `-${safe.y}px -${ROOT_PAD_X}px ${space.x4}px`,
};
const heroBg: React.CSSProperties = {
  position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
  backgroundSize: 'cover', backgroundPosition: 'center 18%',
};
const heroFadeBottom: React.CSSProperties = {
  position: 'absolute', left: 0, right: 0, bottom: 0, height: FLUID ? 230 : 380,
  background: 'linear-gradient(to top, #0b0b0f 4%, rgba(11,11,15,0.55) 42%, transparent)',
};
const heroFadeLeft: React.CSSProperties = {
  position: 'absolute', top: 0, bottom: 0, left: 0, width: '72%',
  background: 'linear-gradient(to right, rgba(11,11,15,0.9), transparent)',
};
const heroContent: React.CSSProperties = {
  position: 'absolute', left: FLUID ? space.lg : space.x6, right: FLUID ? space.lg : space.x6,
  bottom: FLUID ? space.lg : space.x4, maxWidth: 1180,
};
const heroTitle: React.CSSProperties = {
  fontSize: FLUID ? 30 : 58, fontWeight: font.wBold, margin: 0, lineHeight: 1.12, textShadow: '0 2px 26px rgba(0,0,0,0.55)',
};
const metaRow: React.CSSProperties = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', marginTop: FLUID ? space.sm : space.lg, fontSize: FLUID ? 16 : 23, color: color.text };
const metaItem: React.CSSProperties = { marginRight: space.md, marginBottom: space.sm, display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap' };
// ★ rating — a quiet pill so the number reads clearly (was a faint inline star).
const ratingPill: React.CSSProperties = {
  background: 'rgba(251,191,36,0.12)', border: '1px solid rgba(251,191,36,0.35)',
  borderRadius: radius.pill, padding: '4px 14px', fontSize: 22,
};
// Age rating — SOLID colour-coded badge (severity), bold white, high contrast.
const ageBadge: React.CSSProperties = {
  borderRadius: radius.sm, padding: '3px 12px', fontSize: 20, fontWeight: font.wBold,
  color: '#fff', letterSpacing: 0.3,
};
// Year / runtime — bright enough to read at 10ft (were textSec, too faint).
const factItem: React.CSSProperties = { color: color.text, fontWeight: font.wMed, opacity: 0.92 };
const actionsRow: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', marginTop: space.xl };
const actionWrap: React.CSSProperties = { display: 'inline-block', marginRight: space.md, marginBottom: space.sm };
// Marketing hook under the title — italic, quiet, cinematic (Apple-TV style).
const heroTagline: React.CSSProperties = {
  fontSize: FLUID ? 15 : 24, fontStyle: 'italic', color: color.textSec, margin: `${space.sm}px 0 0`,
  maxWidth: 980, textShadow: '0 1px 12px rgba(0,0,0,0.5)',
};
// "About" panel below the hero — the full synopsis + ficha live here, always in the
// scrollable body so a long description is NEVER cut.
const aboutSection: React.CSSProperties = { marginBottom: space.x4, maxWidth: 1180 };
const aboutOverview: React.CSSProperties = {
  fontSize: FLUID ? fontFluid.body : 25, lineHeight: 1.55, color: color.text, margin: `0 0 ${space.xl}px`, maxWidth: 1040,
};
const fichaGrid: React.CSSProperties = { display: 'flex', flexDirection: 'column' };
const kwChip: React.CSSProperties = {
  display: 'inline-block', marginRight: space.sm, marginBottom: space.sm,
  background: color.surface, border: `1px solid ${color.border}`, borderRadius: radius.pill,
  padding: '4px 16px', fontSize: 18, color: color.textSec,
};
const genreChip: React.CSSProperties = { background: 'rgba(255,255,255,0.10)', border: `1px solid ${color.borderHi}`, borderRadius: radius.pill, padding: '4px 16px', fontSize: 19, color: color.text };
const castPhoto: React.CSSProperties = { width: 132, height: 132, borderRadius: 999, overflow: 'hidden', background: color.surfaceHi, display: 'grid', placeItems: 'center', margin: '0 auto' };
// Cast rail — a REAL horizontal scroll container (was `overflow:visible` +
// negative margin, relying on the whole PAGE bleeding sideways to show the
// cards past the first screenful — on touch that meant no way to scroll just
// the row: a horizontal drag would shift the ENTIRE page, not just the cast
// strip, and cast members past the initial width were unreachable without
// it). `scrollOnFocus`/D-pad still works: FocusButton's scrollIntoView finds
// THIS as the nearest scrollable ancestor now instead of walking past it.
const castRow: React.CSSProperties = {
  display: 'flex', overflowX: 'auto', overflowY: 'visible', overscrollBehaviorX: 'contain', padding: '14px', margin: '-14px',
};
const playBtn: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', padding: FLUID ? '11px 22px' : '14px 34px',
  background: color.accent, color: '#fff', borderRadius: radius.pill, fontSize: FLUID ? 17 : 24, fontWeight: 700,
};
const playBtnAlt: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', padding: FLUID ? '11px 18px' : '14px 30px',
  background: 'rgba(20,20,26,0.85)', color: color.text, border: `1px solid ${color.border}`,
  borderRadius: radius.pill, fontSize: FLUID ? 16 : 23, fontWeight: 600,
};
const sectionTitle: React.CSSProperties = { fontSize: FLUID ? fontFluid.h3 : font.h3, fontWeight: font.wSemi, margin: `0 0 ${space.md}px`, color: color.text };
const chip: React.CSSProperties = { display: 'inline-block', padding: '8px 20px', background: color.surface, border: `1px solid ${color.border}`, borderRadius: radius.pill, fontSize: 20, color: color.textSec };
const chipActive: React.CSSProperties = { background: color.surfaceActive, borderColor: color.accent, color: color.accentBright };
const epCard: React.CSSProperties = { display: 'flex', gap: FLUID ? space.md : space.lg, alignItems: 'center', padding: space.md, background: color.surface, border: `1px solid ${color.border}`, borderRadius: radius.md };
const epStill: React.CSSProperties = { position: 'relative', width: FLUID ? 120 : 214, height: FLUID ? 68 : 120, flex: '0 0 auto', borderRadius: radius.sm, overflow: 'hidden', background: color.surfaceHi, display: 'grid', placeItems: 'center', color: color.textMuted };
const epNumBadge: React.CSSProperties = { position: 'absolute', left: 6, bottom: 6, padding: '2px 9px', borderRadius: radius.sm, background: 'rgba(0,0,0,0.72)', color: '#fff', fontSize: 16, fontWeight: font.wSemi };
const epWatchedBadge: React.CSSProperties = { position: 'absolute', top: 6, right: 6, width: 28, height: 28, borderRadius: '50%', background: color.accent, color: '#fff', display: 'grid', placeItems: 'center', boxShadow: '0 1px 4px rgba(0,0,0,0.5)' };
const epProgressTrack: React.CSSProperties = { position: 'absolute', left: 0, right: 0, bottom: 0, height: 5, background: 'rgba(255,255,255,0.24)' };
const epProgressFill: React.CSSProperties = { display: 'block', height: '100%', background: color.accent };
const epTitleText_: React.CSSProperties = { display: 'block', fontSize: FLUID ? fontFluid.body : 23, fontWeight: font.wSemi, color: color.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const epMetaLine: React.CSSProperties = { fontSize: FLUID ? fontFluid.caption : 17, color: color.textMuted, marginTop: 4 };
const epOverview: React.CSSProperties = { fontSize: FLUID ? fontFluid.caption : 18, lineHeight: 1.35, color: color.textSec, margin: '6px 0 0', display: '-webkit-box', WebkitLineClamp: FLUID ? 1 : 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' };
