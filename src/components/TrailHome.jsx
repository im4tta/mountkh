import { useRef } from 'react';
import { Menu, Search, SlidersHorizontal, LocateFixed, Loader2, Heart, Navigation, MapPin, Map as MapIcon, Moon, Sun, ChevronRight } from 'lucide-react';
import { m } from 'motion/react';
import Register from './Register';
import PeakImage from './PeakImage';
import MountainGlyph from './MountainGlyph';
import { FCODE_META, elevationOf } from '../lib/utils';
import { provinceLabel, formatNumber } from '../lib/provinces';

const CHIPS = [
  ['all', 'tabAll'], ['mountain', 'tabMountain'], ['hill', 'tabHill'], ['peak', 'tabPeak'], ['high', 'tabHigh'], ['favorites', 'tabFavorites'],
];

const fill = (str, vars) => str.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

function PeakCard({ mountain: mt, index, isFav, onToggleFav, onSelect, onGo, lang, t }) {
  const elev = elevationOf(mt);
  const meta = FCODE_META[mt.fcode] || FCODE_META.PT;
  return (
    <m.div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(mt)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(mt); } }}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index, 5) * 0.06, duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
      className="relative h-[27rem] w-[80%] max-w-[22rem] shrink-0 snap-center overflow-hidden rounded-[30px] bg-[#1c3548] shadow-[var(--shadow-lift)] outline-offset-4 sm:w-[20rem]"
      aria-label={mt._name}
    >
      <PeakImage mountain={mt} z={16} cols={3} scale={1.1} />
      <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-black/55" />

      <div className="absolute left-4 top-4 right-4 flex items-start justify-between">
        <span className="round-btn glass !h-11 !w-11" aria-hidden="true"><MountainGlyph name="mountain" className="h-5 w-5" /></span>
        <button
          onClick={(e) => { e.stopPropagation(); onToggleFav(mt.id); }}
          className="round-btn glass !h-11 !w-11"
          aria-label={isFav ? t('removeFavorite') : t('addFavorite')}
          aria-pressed={isFav}
        >
          <Heart className={`h-5 w-5 ${isFav ? 'fill-white' : ''}`} />
        </button>
      </div>

      <span className="absolute left-5 top-[38%] flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-[12px] font-semibold text-[#0d1a2c] shadow">
        <i className="h-2 w-2 rounded-full bg-[#ee6a43]" />{lang === 'km' ? meta.labelKm : meta.label}
      </span>

      <div className="absolute bottom-[8.2rem] left-4 flex items-end gap-2">
        <span className="grid h-11 w-11 place-items-center rounded-full bg-white text-[#0d1a2c]"><MapPin className="h-5 w-5" /></span>
        <div className="rounded-2xl bg-black/35 px-3 py-2 text-white backdrop-blur-md">
          <div className="text-[11px] opacity-80">{provinceLabel(mt.province, lang) || t('elevation')}</div>
          <div className="text-[22px] font-semibold leading-none tabular-nums">{elev ? formatNumber(elev, lang) : '—'}<span className="ml-1 text-[12px] font-normal opacity-80">m</span></div>
        </div>
      </div>

      <div className="absolute inset-x-3 bottom-3">
        <div className="caption-bubble pr-16 text-[14px] leading-snug">
          <span className="font-semibold">{mt._name}</span>
          <span className="mt-0.5 block text-[12px] text-[var(--muted)]">{fill(t('cardCaption'), { name: mt._name })}</span>
          <button
            onClick={(e) => { e.stopPropagation(); onGo(mt); }}
            className="round-btn dark absolute -top-6 right-3 !h-[3.25rem] !w-[3.25rem] ring-[6px] ring-[var(--card)]"
            aria-label={t('detailCta')}
          >
            <Navigation className="h-5 w-5" />
          </button>
        </div>
      </div>
    </m.div>
  );
}

export default function TrailHome({
  mountains, featured, favorites, search, onSearch, activeTab, onTabChange,
  onToggleFav, onSelect, onSummit, lang, t, onClear, onExploreMap, onProvinces,
  focus, distances, sort, onNear, nearBusy, filterCount, onToggleFilters,
  onMenu, onToggleTheme, onToggleLang, theme, total,
}) {
  const searchRef = useRef(null);
  const pageRef = useRef(null);

  const topBar = (
    <div className="flex items-center justify-between px-5 pt-[max(1rem,env(safe-area-inset-top))] md:hidden">
      <button onClick={onMenu} className="grid h-11 w-11 place-items-center rounded-full text-[var(--ink)]" aria-label={t('openMenu')}><Menu className="h-6 w-6" strokeWidth={2.2} /></button>
      <div className="flex items-center gap-2.5">
        <button onClick={onToggleLang} className="round-btn !h-11 !w-11 text-[12px] font-extrabold" aria-label={t('langLabel')}>{lang === 'km' ? 'EN' : 'KM'}</button>
        <button onClick={onToggleTheme} className="round-btn !h-11 !w-11" aria-label={t('toggleTheme')}>{theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</button>
      </div>
    </div>
  );

  const greeting = (
    <h1 className="px-5 pt-5 text-[2.35rem] leading-[1.1] tracking-tight md:pt-8">
      <span className="font-light text-[var(--muted)]">{t('trailHello')}</span>{' '}
      <span className="font-bold text-[var(--ink)]">{t('trailHiker')}</span>
    </h1>
  );

  const searchRow = (
    <div className="flex items-center gap-2.5 px-5 pt-5 md:hidden">
      <div className="flex h-[3.25rem] min-w-0 flex-1 items-center gap-2 rounded-full border border-[var(--rule)] bg-[var(--card)] p-1 pr-4 shadow-[var(--shadow-soft)]">
        <button onClick={() => searchRef.current?.focus()} className="round-btn dark !h-11 !w-11 !shadow-none" aria-label={t('searchPlaceholder')}><Search className="h-5 w-5" /></button>
        <input
          ref={searchRef}
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          enterKeyHint="search"
          placeholder={t('searchPlaceholder')}
          aria-label={t('searchPlaceholder')}
          className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[var(--muted)] [&::-webkit-search-cancel-button]:hidden"
        />
      </div>
      <button onClick={onToggleFilters} className="round-btn relative" data-active={filterCount > 0 ? 'true' : undefined} aria-label={t('filters')}>
        <SlidersHorizontal className="h-5 w-5" />
        {filterCount > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-[var(--accent-ink)]">{filterCount}</span>}
      </button>
      <button onClick={onNear} className="round-btn" data-active={sort === 'near' ? 'true' : undefined} aria-label={t('nearMe')} aria-pressed={sort === 'near'}>
        {nearBusy ? <Loader2 className="h-5 w-5 animate-spin" /> : <LocateFixed className="h-5 w-5" />}
      </button>
    </div>
  );

  const chips = (
    <div className="relative md:hidden">
      <div className="hide-scrollbar flex gap-2.5 overflow-x-auto px-5 pb-1 pt-5 pr-16">
        {CHIPS.map(([key, label]) => (
          <button key={key} onClick={() => onTabChange(key)} aria-pressed={activeTab === key} className="pill-chip">{t(label)}</button>
        ))}
      </div>
      <button onClick={onExploreMap} className="round-btn absolute right-4 top-[1.45rem] !h-11 !w-11" aria-label={t('mapView')}><MapIcon className="h-5 w-5" /></button>
    </div>
  );

  if (focus) {
    return (
      <div className="skin-trail flex h-full flex-col">
        {topBar}{searchRow}{chips}
        <div className="mx-auto mt-3 flex min-h-0 w-full max-w-[980px] flex-1 flex-col px-3 pb-2 sm:px-8">
          <Register mountains={mountains} favorites={favorites} onToggleFav={onToggleFav} onSelect={onSelect} lang={lang} t={t} onClear={onClear} skin="trail" distances={distances} />
        </div>
      </div>
    );
  }

  return (
    <div ref={pageRef} className="skin-trail scroll-area h-full overflow-y-auto">
      <div className="mx-auto max-w-[1100px]">
        {topBar}
        {greeting}
        {searchRow}
        {chips}

        <section className="mt-6">
          <div className="flex items-center justify-between px-5">
            <h2 className="text-[1.15rem] font-bold">{t('trailFeatured')}</h2>
            <button onClick={onProvinces} className="flex items-center gap-1 text-[13px] font-semibold text-[var(--forest)]">{t('trailProvinces')}<ChevronRight className="h-4 w-4" /></button>
          </div>
          <div className="hide-scrollbar mt-2 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-4 pt-6">
            {featured.map((mt, i) => (
              <PeakCard key={mt.id} mountain={mt} index={i} isFav={favorites.includes(String(mt.id))} onToggleFav={onToggleFav} onSelect={onSelect} onGo={onSummit} lang={lang} t={t} />
            ))}
          </div>
        </section>

        <div className="mx-auto max-w-[980px] px-3 sm:px-8">
          <Register mountains={mountains} favorites={favorites} onToggleFav={onToggleFav} onSelect={onSelect} lang={lang} t={t} onClear={onClear} skin="trail" distances={distances} pageScrollRef={pageRef} />
        </div>
      </div>
    </div>
  );
}
