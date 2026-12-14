import { useMemo, useRef, useState } from 'react';
import { Menu, Search, SlidersHorizontal, LocateFixed, Loader2, Map as MapIcon, Bookmark, MoreVertical, Share2, Footprints, ArrowUp, Plane, Sun, ChevronDown, UserRound, X } from 'lucide-react';
import { m } from 'motion/react';
import Register from './Register';
import PeakImage from './PeakImage';
import MountainGlyph from './MountainGlyph';
import { FCODE_META, elevationOf, haversine, formatDistance } from '../lib/utils';
import { provinceLabel, formatNumber } from '../lib/provinces';

const CHIPS = [
  ['all', 'tabAll'], ['mountain', 'tabMountain'], ['hill', 'tabHill'], ['peak', 'tabPeak'], ['high', 'tabHigh'], ['favorites', 'tabFavorites'],
];
const isPeak = (x) => (elevationOf(x) || 0) > 0 && !/^ISL/.test(x.fcode || '');

/** Province "stories": tall photo blobs of each province's highest peak. */
function Stories({ all, onNear, nearBusy, onPick, lang, t }) {
  const items = useMemo(() => {
    const best = new Map();
    for (const x of all) {
      if (!x.province || !isPeak(x) || /Province$/.test(x.province)) continue;
      const cur = best.get(x.province);
      if (!cur || elevationOf(x) > elevationOf(cur.top)) best.set(x.province, { top: x, n: (cur?.n || 0) + 1 });
      else cur.n++;
    }
    return [...best.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 14);
  }, [all]);
  return (
    <div className="hide-scrollbar flex gap-3 overflow-x-auto px-5 pb-1 pt-4" role="list">
      <button onClick={onNear} role="listitem" className="flex w-[5.4rem] shrink-0 flex-col items-center gap-2">
        <span className="grid h-[7.4rem] w-[5.4rem] place-items-center rounded-[50%/42%] border-[1.5px] border-dashed border-[var(--ink-soft)] text-[var(--ink)]">
          <span className="flex flex-col items-center gap-1 text-[13px] font-semibold">
            {nearBusy ? <Loader2 className="h-6 w-6 animate-spin" /> : <LocateFixed className="h-6 w-6" strokeWidth={1.8} />}
          </span>
        </span>
        <span className="max-w-full truncate text-[13px] text-[var(--ink-soft)]">{t('storyNear')}</span>
      </button>
      {items.map(([province, { top }], i) => (
        <m.button
          key={province} role="listitem" onClick={() => onPick(province)}
          initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 6) * 0.05, duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
          className="flex w-[5.4rem] shrink-0 flex-col items-center gap-2"
        >
          <span className="blob relative h-[7.4rem] w-[5.4rem] shadow-[0_10px_22px_rgba(12,12,13,0.14)]">
            <PeakImage mountain={top} z={15} cols={2} scale={1.25} />
          </span>
          <span className="max-w-full truncate text-[13px] text-[var(--ink-soft)]">{provinceLabel(province, lang)}</span>
        </m.button>
      ))}
    </div>
  );
}

/** Ask box: opens the guide with a question or one of the quick prompts. */
function AskBox({ onAsk, t }) {
  const [q, setQ] = useState('');
  const send = (text) => { const v = (text ?? q).trim(); if (v) { onAsk(v); setQ(''); } };
  return (
    <div className="ai-ring mx-5 mt-5">
      <div className="ai-inner p-1.5">
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex items-center gap-2 rounded-[22px] bg-[var(--card)] py-1 pl-2 pr-1 shadow-[0_6px_18px_rgba(12,12,13,0.07)]">
          <span className="orb h-9 w-9 shrink-0" aria-hidden="true" />
          <span className="h-6 w-px bg-[var(--rule-strong)]" aria-hidden="true" />
          <input
            value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="send"
            placeholder={t('askPlaceholder')} aria-label={t('askPlaceholder')}
            className="h-11 min-w-0 flex-1 bg-transparent px-1 text-[16px] outline-none placeholder:text-[var(--muted)]"
          />
          <button type="submit" className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-[#0c0c0d] text-white transition-transform active:scale-95 dark:bg-white dark:text-[#0c0c0d]" aria-label={t('guideSend')}>
            <ArrowUp className="h-5 w-5" />
          </button>
        </form>
        <div className="hide-scrollbar flex gap-1.5 overflow-x-auto px-1 pb-1 pt-2">
          {[[Footprints, 'qPlan'], [LocateFixed, 'qNear'], [Sun, 'qWeekend'], [Plane, 'qHighest']].map(([Icon, key]) => (
            <button key={key} onClick={() => send(t(key))} className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[var(--card)] px-3 text-[13px] font-medium shadow-[0_2px_8px_rgba(12,12,13,0.07)] ring-1 ring-[var(--rule)] active:scale-[0.97]">
              <Icon className="h-4 w-4" />{t(key)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Discover card: photo, notched bottom panel, nearby peaks and quick actions. */
function DiscoverCard({ mountain: mt, all, isFav, onToggleFav, onSelect, onSummit, onStartHike, onShare, dist, lang, t, index }) {
  const elev = elevationOf(mt);
  const meta = FCODE_META[mt.fcode] || FCODE_META.PT;
  const nearby = useMemo(() => all
    .filter((x) => x.id !== mt.id && isPeak(x))
    .map((x) => ({ x, d: haversine(mt.lat, mt.lon, x.lat, x.lon) }))
    .filter((o) => o.d < 15000)
    .sort((a, b) => a.d - b.d), [all, mt]);
  return (
    <m.article
      initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.4, delay: Math.min(index, 2) * 0.05, ease: [0.2, 0.8, 0.2, 1] }}
      className="rounded-[32px] bg-[var(--card)] p-1.5 shadow-[var(--shadow-soft)]"
    >
      <div className="relative h-56 overflow-hidden rounded-[27px]">
        <button onClick={() => onSelect(mt)} className="absolute inset-0 block text-left" aria-label={mt._name}>
          <PeakImage mountain={mt} z={16} cols={3} scale={1.1} />
          <span className="absolute inset-0 bg-gradient-to-b from-black/15 via-transparent to-black/10" />
        </button>
        <button
          onClick={() => onToggleFav(mt.id)} aria-pressed={isFav} aria-label={isFav ? t('removeFavorite') : t('addFavorite')}
          className="absolute left-3 top-3 grid h-11 w-11 place-items-center rounded-full bg-black/25 text-white backdrop-blur-md"
        >
          <Bookmark className={`h-5 w-5 ${isFav ? 'fill-white' : ''}`} />
        </button>
      </div>

      <div className="relative -mt-9">
        <div className="notch-panel rounded-t-[26px] bg-[var(--card)] px-3.5 pb-2 pt-4">
          <div className="flex items-center gap-2 text-[14px] text-[var(--muted)]">
            <span className="tabular-nums">{elev ? `${formatNumber(elev, lang)} m` : '—'}</span>
            <span className="h-1 w-1 rounded-full bg-[var(--rule-strong)]" />
            <span className="truncate">{provinceLabel(mt.province, lang) || (lang === 'km' ? meta.labelKm : meta.label)}</span>
            {dist != null && <><span className="h-1 w-1 rounded-full bg-[var(--rule-strong)]" /><span className="shrink-0 tabular-nums">{formatDistance(dist)}</span></>}
          </div>
          <h3 className="mt-1 truncate text-[21px] font-semibold tracking-[-0.01em]">{mt._name}</h3>
        </div>
        <button onClick={() => onSelect(mt)} className="absolute -top-[1.55rem] right-[0.9rem] grid h-[3.1rem] w-[3.1rem] place-items-center rounded-full bg-[var(--card)] shadow-[0_6px_16px_rgba(12,12,13,0.12)]" aria-label={t('vrDetails')}>
          <MoreVertical className="h-5 w-5" />
        </button>
      </div>

      <div className="mx-3.5 border-t border-[var(--rule)]" />
      <div className="flex items-center justify-between gap-2 px-3 pb-2 pt-3">
        <div className="flex items-center">
          {nearby.slice(0, 3).map(({ x }, i) => (
            <span key={x.id} className="relative -ml-2 h-11 w-11 overflow-hidden rounded-full ring-[3px] ring-[var(--card)] first:ml-0" style={{ zIndex: 3 - i }} title={x._name}>
              <PeakImage mountain={x} z={15} cols={2} scale={1.2} />
            </span>
          ))}
          {nearby.length > 3 && <span className="-ml-2 grid h-11 min-w-11 place-items-center rounded-full bg-[var(--paper-2)] px-2 text-[13px] font-semibold ring-[3px] ring-[var(--card)]">+{nearby.length - 3}</span>}
          {nearby.length > 0 && <span className="sr-only">{nearby.length} {t('nearbyPeaks')}</span>}
        </div>
        <div className="flex items-center">
          <button onClick={() => onShare(mt)} className="grid h-11 w-11 place-items-center rounded-full bg-[#0c0c0d] text-white ring-[3px] ring-[var(--card)] dark:bg-white dark:text-[#0c0c0d]" aria-label={t('share')}><Share2 className="h-[18px] w-[18px]" /></button>
          <button onClick={() => onSummit(mt)} className="-ml-1.5 grid h-11 w-11 place-items-center rounded-full bg-[#0c0c0d] text-white ring-[3px] ring-[var(--card)] dark:bg-white dark:text-[#0c0c0d]" aria-label={t('detailCta')}><MountainGlyph name="mountain" className="h-[18px] w-[18px]" /></button>
          <button onClick={() => onStartHike(mt)} className="-ml-1.5 grid h-11 w-11 place-items-center rounded-full bg-[var(--rust)] text-white ring-[3px] ring-[var(--card)]" aria-label={t('hikeStartHere')}><Footprints className="h-[18px] w-[18px]" /></button>
        </div>
      </div>
    </m.article>
  );
}

export default function TrailHome({
  mountains, featured, favorites, search, onSearch, activeTab, onTabChange,
  onToggleFav, onSelect, onSummit, lang, t, onClear, onExploreMap,
  focus, distances, sort, onNear, nearBusy, filterCount, onToggleFilters,
  onMenu, onToggleLang, allMountains = mountains, onPickProvince, onAsk, onOpenMe, onStartHike, onShare, province,
}) {
  const pageRef = useRef(null);
  const searchRef = useRef(null);
  const [disc, setDisc] = useState('highest');
  const [seed, setSeed] = useState(() => Date.now());

  const discover = useMemo(() => {
    const pool = allMountains.filter(isPeak);
    if (disc === 'near' && distances) return pool.slice().sort((a, b) => (distances[a.id] ?? 1e12) - (distances[b.id] ?? 1e12)).slice(0, 5);
    if (disc === 'surprise') {
      let s = seed % 2147483647 || 1;
      const out = [];
      while (out.length < 5) { s = (s * 16807) % 2147483647; const x = pool[s % pool.length]; if (!out.includes(x)) out.push(x); }
      return out;
    }
    return featured.slice(0, 5);
  }, [disc, distances, allMountains, featured, seed]);

  const pickDisc = (v) => {
    if (v === 'near' && !distances) onNear();
    if (v === 'surprise') setSeed(Date.now());
    setDisc(v);
  };

  const header = (
    <div className="flex items-center gap-3 px-5 pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="flex items-center">
        <button onClick={onOpenMe} className="relative z-10 grid h-12 w-12 place-items-center overflow-hidden rounded-full bg-[var(--paper-2)] shadow-[0_4px_12px_rgba(12,12,13,0.14)] ring-[3px] ring-[var(--card)]" aria-label={t('openProfile')}>
          <UserRound className="h-6 w-6 text-[var(--ink-soft)]" />
        </button>
        <button onClick={onMenu} className="-ml-2 grid h-12 w-12 place-items-center rounded-full bg-[var(--paper-2)] pl-1.5" aria-label={t('openMenu')}>
          <Menu className="h-5 w-5" />
        </button>
      </div>
      <div className="wordmark min-w-0 flex-1 truncate text-[1.75rem] leading-none">Mount<span className="italic">KH</span></div>
      <button onClick={onToggleLang} className="grid h-12 w-12 place-items-center rounded-full bg-[var(--paper-2)] text-[13px] font-bold" aria-label={t('langLabel')}>{lang === 'km' ? 'EN' : 'KM'}</button>
    </div>
  );

  const listTools = (
    <div className="px-5">
      <div className="flex items-center gap-2">
        <label className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full bg-[var(--card)] px-4 shadow-[var(--shadow-soft)] ring-1 ring-[var(--rule)]">
          <Search className="h-[18px] w-[18px] shrink-0 text-[var(--muted)]" />
          <input
            ref={searchRef} type="search" value={search} onChange={(e) => onSearch(e.target.value)} enterKeyHint="search"
            placeholder={t('searchPlaceholder')} aria-label={t('searchPlaceholder')}
            className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[var(--muted)] [&::-webkit-search-cancel-button]:hidden"
          />
          {search && <button onClick={() => { onSearch(''); searchRef.current?.focus(); }} className="-mr-2 grid h-9 w-9 place-items-center rounded-full text-[var(--muted)]" aria-label={t('clearSearch')}><X className="h-4 w-4" /></button>}
        </label>
        <button onClick={onToggleFilters} className="round-btn relative" data-active={filterCount > 0 ? 'true' : undefined} aria-label={t('filters')}>
          <SlidersHorizontal className="h-5 w-5" />
          {filterCount > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[var(--rust)] px-1 text-[10px] font-bold text-white">{filterCount}</span>}
        </button>
        <button onClick={onExploreMap} className="round-btn" aria-label={t('mapView')}><MapIcon className="h-5 w-5" /></button>
      </div>
      <div className="hide-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 pb-1 pt-3">
        {CHIPS.map(([key, label]) => (
          <button key={key} onClick={() => onTabChange(key)} aria-pressed={activeTab === key} className="pill-chip !min-h-10 !px-4 !text-[14px]">{t(label)}</button>
        ))}
      </div>
    </div>
  );

  if (focus) {
    return (
      <div className="skin-trail flex h-full flex-col">
        {header}
        <div className="mt-4 flex items-center gap-2 px-5">
          {province && <button onClick={() => onPickProvince('')} className="pill-chip !min-h-10 gap-1.5 !px-4 !text-[14px]" aria-pressed="true">{provinceLabel(province, lang)}<X className="h-4 w-4" /></button>}
          {sort === 'near' && <button onClick={onNear} className="pill-chip !min-h-10 gap-1.5 !px-4 !text-[14px]" aria-pressed="true"><LocateFixed className="h-4 w-4" />{t('storyNear')}<X className="h-4 w-4" /></button>}
        </div>
        <div className="mt-3">{listTools}</div>
        <div className="mx-auto mt-2 flex min-h-0 w-full max-w-[980px] flex-1 flex-col px-3 pb-2 sm:px-8">
          <Register mountains={mountains} favorites={favorites} onToggleFav={onToggleFav} onSelect={onSelect} lang={lang} t={t} onClear={onClear} skin="trail" distances={distances} />
        </div>
      </div>
    );
  }

  return (
    <div ref={pageRef} className="skin-trail scroll-area h-full overflow-y-auto">
      <div className="mx-auto max-w-[760px]">
        {header}
        <Stories all={allMountains} onNear={onNear} nearBusy={nearBusy} onPick={onPickProvince} lang={lang} t={t} />
        <AskBox onAsk={onAsk} t={t} />

        <section className="mt-7 px-5" aria-labelledby="disc-h">
          <div className="flex items-center justify-between">
            <h2 id="disc-h" className="text-[1.3rem] font-semibold tracking-[-0.01em]">{t('discover')}</h2>
            <label className="relative">
              <span className="sr-only">{t('discover')}</span>
              <select value={disc} onChange={(e) => pickDisc(e.target.value)} className="h-11 appearance-none rounded-full bg-[var(--paper-2)] pl-4 pr-9 text-[14px] font-semibold outline-none">
                <option value="highest">{t('discHighest')}</option>
                <option value="near">{t('discNear')}</option>
                <option value="surprise">{t('discSurprise')}</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2" />
            </label>
          </div>
          <div className="mt-4 space-y-4">
            {discover.map((mt, i) => (
              <DiscoverCard
                key={mt.id} index={i} mountain={mt} all={allMountains} isFav={favorites.includes(String(mt.id))}
                onToggleFav={onToggleFav} onSelect={onSelect} onSummit={onSummit} onStartHike={onStartHike} onShare={onShare}
                dist={disc === 'near' && distances ? distances[mt.id] : null} lang={lang} t={t}
              />
            ))}
          </div>
        </section>

        <div className="mt-8">{listTools}</div>
        <div className="mx-auto mt-1 max-w-[980px] px-3 sm:px-8">
          <Register mountains={mountains} favorites={favorites} onToggleFav={onToggleFav} onSelect={onSelect} lang={lang} t={t} onClear={onClear} skin="trail" distances={distances} pageScrollRef={pageRef} />
        </div>
      </div>
    </div>
  );
}
