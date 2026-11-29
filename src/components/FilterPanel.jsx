import { useEffect, useRef } from 'react';
import { RotateCcw, X, ChevronDown, Heart } from 'lucide-react';
import { FCODE_META, COUNTRY_META, COUNTRY_OPTIONS } from '../lib/utils';
import { provinceLabel, formatNumber } from '../lib/provinces';

function Chips({ label, value, onChange, options }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-[12px] font-semibold text-[var(--muted)]">{label}</legend>
      <div className="hide-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
        {options.map(([v, text]) => (
          <button key={v || 'all'} type="button" onClick={() => onChange(v)} aria-pressed={value === v} className="pill-chip !min-h-9 !px-3.5 !text-[13px]">{text}</button>
        ))}
      </div>
    </fieldset>
  );
}

function Select({ label, value, onChange, options }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5 md:w-44">
      <span className="text-[12px] font-semibold text-[var(--muted)]">{label}</span>
      <span className="relative">
        <select
          value={value} onChange={(e) => onChange(e.target.value)}
          className={`h-10 w-full appearance-none truncate rounded-full border bg-[var(--card)] pl-3.5 pr-8 text-[13px] font-medium outline-none focus-visible:border-[var(--forest)] ${value ? 'border-[var(--ink)]' : 'border-[var(--rule)]'}`}
        >
          {options.map(([v, text]) => <option key={v || 'all'} value={v}>{text}</option>)}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
      </span>
    </label>
  );
}

/** Filters: a compact bottom sheet on phones, a slim inline bar on larger screens. */
export default function FilterPanel({
  open, onClose, t, lang, resultCount,
  fcode, onFcodeChange, country, onCountryChange,
  province, onProvinceChange, provinces,
  sort, onSortChange, elevBand, onElevBandChange,
  favFilter, onFavFilterChange, onClear, filterCount,
}) {
  const sheetRef = useRef(null);
  useEffect(() => { if (open) sheetRef.current?.focus({ preventScroll: true }); }, [open]);
  if (!open) return null;

  const sortOptions = [['elev-desc', t('sortElevDesc')], ['elev-asc', t('sortElevAsc')], ['name', t('sortName')], ['near', t('sortNear')]];
  const bandOptions = [['', t('anyElevation')], ['low', t('bandLow')], ['mid', t('bandMid')], ['high', t('bandHigh')]];
  const typeOptions = [['', t('allTypes')], ...Object.entries(FCODE_META).map(([k, v]) => [k, lang === 'km' ? v.labelKm : v.label])];
  const countryOptions = [['', t('allCountries')], ...COUNTRY_OPTIONS.map((k) => [k, `${COUNTRY_META[k]?.flag} ${lang === 'km' ? COUNTRY_META[k]?.labelKm : COUNTRY_META[k]?.label}`])];
  const provinceOptions = [['', t('allProvinces')], ...provinces.map((p) => [p, provinceLabel(p, lang)])];

  return (
    <>
      <div className="fixed inset-0 z-[1190] bg-black/35 backdrop-blur-[2px] md:hidden animate-fade-in" onClick={onClose} aria-hidden="true" />
      <section
        ref={sheetRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('filters')}
        className="filter-sheet fixed inset-x-0 bottom-0 z-[1200] flex max-h-[82dvh] flex-col rounded-t-[28px] bg-[var(--paper)] shadow-[0_-12px_40px_rgba(13,26,44,0.18)] outline-none
          md:relative md:inset-auto md:z-30 md:max-h-none md:shrink-0 md:rounded-none md:border-b md:border-[var(--rule)] md:bg-[var(--paper-2)] md:shadow-none"
      >
        <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-[var(--rule-strong)] md:hidden" aria-hidden="true" />
        <header className="flex shrink-0 items-center gap-2 px-4 pb-2 pt-3 md:mx-auto md:w-full md:max-w-[1400px] md:px-6">
          <h2 className="text-[17px] font-bold md:text-[13px]">{t('filters')}</h2>
          {filterCount > 0 && <span className="grid h-6 min-w-6 place-items-center rounded-full bg-[var(--ink)] px-1.5 text-[11px] font-bold text-[var(--card)]">{filterCount}</span>}
          <button onClick={onClear} disabled={!filterCount} className="ml-auto flex min-h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-[var(--rust)] disabled:text-[var(--muted)] disabled:opacity-50">
            <RotateCcw className="h-3.5 w-3.5" />{t('clearFilters')}
          </button>
          <button onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full bg-[var(--paper-2)] md:bg-[var(--card)]" aria-label={t('close')}><X className="h-4 w-4" /></button>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 pb-4 pt-1 overflow-x-hidden md:mx-auto md:flex md:w-full md:max-w-[1400px] md:flex-wrap md:items-end md:gap-x-8 md:gap-y-4 md:space-y-0 md:px-6">
          <Chips label={t('sortLabel')} value={sort} onChange={onSortChange} options={sortOptions} />
          <Chips label={t('elevationBand')} value={elevBand} onChange={onElevBandChange} options={bandOptions} />
          <div className="grid grid-cols-2 gap-3 md:flex md:flex-wrap md:items-end">
            <Select label={t('type')} value={fcode} onChange={onFcodeChange} options={typeOptions} />
            <Select label={t('country')} value={country} onChange={onCountryChange} options={countryOptions} />
            <Select label={t('province')} value={province} onChange={onProvinceChange} options={provinceOptions} />
            <button
              type="button" role="switch" aria-checked={favFilter} onClick={() => onFavFilterChange(!favFilter)}
              className={`flex h-10 items-center gap-2 self-end rounded-full border px-3.5 text-[13px] font-semibold ${favFilter ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--card)]' : 'border-[var(--rule)] bg-[var(--card)]'}`}
            >
              <Heart className={`h-4 w-4 ${favFilter ? 'fill-current' : ''}`} />{t('favorites')}
            </button>
          </div>
        </div>

        <footer className="shrink-0 border-t border-[var(--rule)] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 md:hidden">
          <button onClick={onClose} className="btn-accent w-full">{t('filterShow')} {formatNumber(resultCount, lang)} {t('filterPeaks')}</button>
        </footer>
      </section>
    </>
  );
}
