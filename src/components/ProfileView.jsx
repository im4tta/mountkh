import { useMemo, useState } from 'react';
import { Footprints, Mountain, Route as RouteIcon, TrendingUp, Heart, ChevronRight, Trash2, Award, Check, Upload, Spline } from 'lucide-react';
import RouteThumb from './RouteThumb';
import { HikeDetail } from './HikeSummary';
import { formatDuration, formatKm } from '../lib/hiking';
import { formatNumber } from '../lib/provinces';
import { elevationOf } from '../lib/utils';

const dateFmt = (ms, lang) => new Date(ms).toLocaleDateString(lang === 'km' ? 'km-KH' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function Total({ icon, label, value }) {
  return (
    <div className="min-w-0 rounded-[22px] bg-[var(--card)] p-4 shadow-[var(--shadow-soft)]">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--muted)]">{icon}{label}</div>
      <div className="mt-1 truncate text-[22px] font-bold leading-tight tabular-nums">{value}</div>
    </div>
  );
}

/** "Me": totals, badges, recorded hikes, peaks climbed and saved peaks. Everything stays on the device. */
export default function ProfileView({ hikes, bagged, mountains, favoritesCount, onDeleteHike, onOpenPeak, onShowSaved, onView3d, routes = [], onImport, onOpenRoute, onDeleteRoute, lang, t }) {
  const [open, setOpen] = useState(null);
  const byId = useMemo(() => new Map(mountains.map((m) => [String(m.id), m])), [mountains]);
  const totals = useMemo(() => hikes.reduce((a, h) => ({ d: a.d + (h.distance || 0), up: a.up + (h.gain || 0), s: a.s + (h.duration || 0) }), { d: 0, up: 0, s: 0 }), [hikes]);
  const baggedList = useMemo(() => Object.entries(bagged)
    .map(([id, v]) => ({ m: byId.get(id), at: v.at }))
    .filter((x) => x.m)
    .sort((a, b) => b.at - a.at), [bagged, byId]);
  const peaks = baggedList.length;
  const highest = baggedList.reduce((mx, x) => Math.max(mx, elevationOf(x.m) || 0), 0);
  const total = mountains.length || 1;

  const badges = [
    ['bdg_first', hikes.length >= 1],
    ['bdg_peaks3', peaks >= 3],
    ['bdg_peaks10', peaks >= 10],
    ['bdg_km10', totals.d >= 10000],
    ['bdg_km100', totals.d >= 100000],
    ['bdg_up1000', totals.up >= 1000],
    ['bdg_high1000', highest >= 1000],
  ];

  return (
    <div className="scroll-area h-full overflow-y-auto">
      <div className="mx-auto max-w-xl px-4 pb-8 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <h1 className="serif text-[1.9rem] font-bold leading-tight tracking-[-0.02em]">{t('meTitle')}</h1>
        <p className="mt-1 text-[14px] text-[var(--muted)]">{t('meSub')}</p>

        <div className="mt-5 grid grid-cols-2 gap-2">
          <Total icon={<Footprints className="h-3.5 w-3.5" />} label={t('meHikes')} value={formatNumber(hikes.length, lang)} />
          <Total icon={<RouteIcon className="h-3.5 w-3.5" />} label={t('meDistance')} value={formatKm(totals.d)} />
          <Total icon={<TrendingUp className="h-3.5 w-3.5" />} label={t('meAscent')} value={`${formatNumber(Math.round(totals.up), lang)} m`} />
          <Total icon={<Mountain className="h-3.5 w-3.5" />} label={t('mePeaks')} value={formatNumber(peaks, lang)} />
        </div>

        <div className="mt-3 rounded-[22px] bg-[var(--card)] p-4 shadow-[var(--shadow-soft)]">
          <div className="flex items-baseline justify-between text-[13px]">
            <span className="font-bold">{t('mePeaks')}</span>
            <span className="tabular-nums text-[var(--muted)]">{formatNumber(peaks, lang)} {t('mePeaksOf')} {formatNumber(total, lang)}</span>
          </div>
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-[var(--paper-2)]" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={peaks} aria-label={t('mePeaks')}>
            <div className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-500 ease-out" style={{ width: `${Math.max(peaks ? 1.5 : 0, (peaks / total) * 100)}%` }} />
          </div>
        </div>

        <h2 className="mb-2 mt-7 text-[12px] font-bold uppercase tracking-[0.12em] text-[var(--muted)]">{t('meBadges')}</h2>
        <ul className="no-scrollbar relative -mx-4 flex gap-2 overflow-x-auto px-4">
          {badges.map(([key, got]) => (
            <li key={key} className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-[12px] font-bold ${got ? 'bg-[var(--ink)] text-[var(--card)]' : 'border border-dashed border-[var(--rule-strong)] text-[var(--muted)]'}`}>
              <Award className="h-4 w-4" aria-hidden="true" />{t(key)}{got && <span className="sr-only"> ✓</span>}
            </li>
          ))}
        </ul>

        {onImport && (
          <button onClick={onImport} className="mt-7 flex w-full items-center gap-3 rounded-[24px] border border-dashed border-[var(--rule-strong)] bg-[var(--card)] p-4 text-left active:scale-[0.99]">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#0c0c0d] text-white dark:bg-white dark:text-[#0c0c0d]"><Upload className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold">{t('importRoute')}</span>
              <span className="mt-0.5 block text-[12px] leading-snug text-[var(--muted)]">{t('importHint')}</span>
            </span>
          </button>
        )}

        {routes.length > 0 && (
          <>
            <h2 className="mb-2 mt-7 text-[12px] font-bold uppercase tracking-[0.12em] text-[var(--muted)]">{t('importedRoutes')}</h2>
            <ul className="space-y-2">
              {routes.map((r) => (
                <li key={r.id} className="flex items-center gap-3 rounded-[24px] bg-[var(--card)] p-3 shadow-[var(--shadow-soft)]">
                  <button onClick={() => onOpenRoute(r)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <RouteThumb points={r.points} size={56} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-bold">{r.name}</span>
                      <span className="block text-[12px] tabular-nums text-[var(--muted)]">{formatKm(r.distance)} · {String(r.format || '').toUpperCase()}{r.startedAt ? ` · ${dateFmt(r.startedAt, lang)}` : ''}</span>
                    </span>
                    <Spline className="h-5 w-5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                  </button>
                  <button onClick={() => { if (window.confirm(t('routeDeleteConfirm'))) onDeleteRoute(r.id); }} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[var(--rust)]" aria-label={t('meDelete')}><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          </>
        )}

        <h2 className="mb-2 mt-7 text-[12px] font-bold uppercase tracking-[0.12em] text-[var(--muted)]">{t('meMyHikes')}</h2>
        {hikes.length === 0 ? (
          <div className="rounded-[24px] border border-dashed border-[var(--rule-strong)] p-5 text-center">
            <Footprints className="mx-auto h-6 w-6 text-[var(--muted)]" />
            <div className="mt-2 text-[14px] font-bold">{t('meNoHikes')}</div>
            <div className="mt-1 text-[12px] text-[var(--muted)]">{t('meNoHikesSub')}</div>
          </div>
        ) : (
          <ul className="space-y-2">
            {hikes.map((h) => (
              <li key={h.id} className="rounded-[24px] bg-[var(--card)] shadow-[var(--shadow-soft)]">
                <button onClick={() => setOpen((v) => (v === h.id ? null : h.id))} aria-expanded={open === h.id} className="flex w-full items-center gap-3 p-3 text-left">
                  <RouteThumb points={h.points} size={56} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-bold">{h.target?.name || t('hikeFreeName')}</div>
                    <div className="text-[12px] tabular-nums text-[var(--muted)]">{dateFmt(h.startedAt, lang)} · {formatKm(h.distance)} · {formatDuration(h.duration)} · +{formatNumber(Math.round(h.gain || 0), lang)} m</div>
                  </div>
                  <ChevronRight className={`h-4 w-4 shrink-0 text-[var(--muted)] transition-transform duration-200 ease-out ${open === h.id ? 'rotate-90' : ''}`} />
                </button>
                {open === h.id && (
                  <div className="px-3 pb-3">
                    <HikeDetail hike={h} lang={lang} t={t} mountains={mountains} onView3d={onView3d}>
                      <button onClick={() => { if (window.confirm(t('meDeleteConfirm'))) { onDeleteHike(h.id); setOpen(null); } }} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full text-[13px] font-semibold text-[var(--rust)]"><Trash2 className="h-4 w-4" />{t('meDelete')}</button>
                    </HikeDetail>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        <h2 className="mb-2 mt-7 text-[12px] font-bold uppercase tracking-[0.12em] text-[var(--muted)]">{t('meBaggedPeaks')}</h2>
        {baggedList.length === 0 ? (
          <p className="rounded-[24px] border border-dashed border-[var(--rule-strong)] p-4 text-center text-[12px] text-[var(--muted)]">{t('meNoBagged')}</p>
        ) : (
          <ul className="overflow-hidden rounded-[24px] bg-[var(--card)] shadow-[var(--shadow-soft)]">
            {baggedList.map(({ m, at }) => (
              <li key={m.id} className="border-b border-[var(--rule)] last:border-0">
                <button onClick={() => onOpenPeak(m)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left active:bg-[var(--paper-2)]">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--forest-soft)] text-[var(--forest)]"><Check className="h-4 w-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold">{m._name || m.name}</span>
                    <span className="block text-[11px] tabular-nums text-[var(--muted)]">{dateFmt(at, lang)}</span>
                  </span>
                  <span className="shrink-0 text-[12px] tabular-nums text-[var(--muted)]">{elevationOf(m) ? `${formatNumber(elevationOf(m), lang)} m` : ''}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <button onClick={onShowSaved} className="mt-7 flex min-h-14 w-full items-center gap-3 rounded-[24px] bg-[var(--card)] px-4 text-left shadow-[var(--shadow-soft)]">
          <Heart className="h-5 w-5 text-[var(--rust)]" />
          <span className="flex-1 text-[14px] font-bold">{t('meSavedPeaks')}</span>
          <span className="text-[13px] tabular-nums text-[var(--muted)]">{formatNumber(favoritesCount, lang)}</span>
          <ChevronRight className="h-4 w-4 text-[var(--muted)]" />
        </button>

        <p className="mt-6 text-center text-[11px] text-[var(--muted)]">{t('meDataNote')}</p>
      </div>
    </div>
  );
}
