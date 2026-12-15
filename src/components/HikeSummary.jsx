import { useMemo } from 'react';
import { Check, Download, Trash2, Spline } from 'lucide-react';
import HikeMap from './HikeMap';
import ElevationProfile from './ElevationProfile';
import { trackProfile, peaksPassed, formatDuration, formatKm, MIN_SAVE_M } from '../lib/hiking';
import { downloadGpx } from '../lib/download';
import { formatNumber } from '../lib/provinces';


export function HikeStats({ hike, lang, t }) {
  const items = [
    [t('hikeDistance'), formatKm(hike.distance)],
    [t('hikeTime'), hike.duration ? formatDuration(hike.duration) : '—'],
    [t('hikeGain'), `+${formatNumber(Math.round(hike.gain || 0), lang)} m`],
    [t('hikeLoss'), `${Math.round(hike.loss || 0) > 0 ? '−' : ''}${formatNumber(Math.round(hike.loss || 0), lang)} m`],
    [t('hikeAlt'), hike.maxAlt != null ? `${formatNumber(Math.round(hike.maxAlt), lang)} m` : '—'],
  ];
  return (
    <div className="grid grid-cols-3 gap-2">
      {items.map(([k, v]) => (
        <div key={k} className="rounded-2xl bg-[var(--paper-2)] px-3 py-2.5">
          <div className="text-[11px] text-[var(--muted)]">{k}</div>
          <div className="truncate text-[15px] font-bold tabular-nums">{v}</div>
        </div>
      ))}
    </div>
  );
}

/** Detail of one hike (used for the just-finished hike and for saved hikes). */
export function HikeDetail({ hike, lang, t, mountains, children, onView3d }) {
  const profile = useMemo(() => trackProfile(hike.points), [hike]);
  const passed = useMemo(() => peaksPassed(hike.points, mountains || [], 80), [hike, mountains]);
  const target = hike.target?.id != null ? (mountains || []).find((m) => String(m.id) === String(hike.target.id)) : null;
  return (
    <div className="space-y-3">
      <HikeMap points={hike.points} peak={target} className="h-56" />
      <HikeStats hike={hike} lang={lang} t={t} />
      {profile.length > 1 && <div className="rounded-2xl border border-[var(--rule)] bg-[var(--card)] p-3"><ElevationProfile data={profile} label={t('planProfile')} /></div>}
      {passed.length > 0 && (
        <div className="rounded-2xl bg-[var(--forest-soft)] p-3 text-[13px]">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-[var(--muted)]">{t('hikeBaggedNow')}</div>
          <div className="flex flex-wrap gap-1.5">{passed.map((m) => <span key={m.id} className="pill-chip !min-h-8 !px-3 text-[12px]"><Check className="h-3.5 w-3.5" />{m._name || m.name}</span>)}</div>
        </div>
      )}
      <button onClick={() => downloadGpx(hike, t('hikeFreeName'))} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-[var(--rule-strong)] text-[13px] font-semibold"><Download className="h-4 w-4" />{t('hikeGpx')}</button>
      {onView3d && hike.points?.length > 1 && (
        <button onClick={() => onView3d(hike)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#0c0c0d] text-[14px] font-semibold text-white dark:bg-white dark:text-[#0c0c0d]"><Spline className="h-4 w-4" />{t('routeView3d')}</button>
      )}
      {children}
    </div>
  );
}

export default function HikeSummary({ hike, mountains, lang, t, onSave, onDiscard, onView3d }) {
  const tooShort = hike.distance < MIN_SAVE_M;
  return (
    <div className="mx-auto max-w-xl px-4 pb-8 pt-5">
      <h2 className="serif text-2xl font-bold">{t('hikeSummary')}</h2>
      <p className="mb-4 text-[13px] text-[var(--muted)]">{hike.target?.name || t('hikeFreeName')}</p>
      <HikeDetail hike={hike} lang={lang} t={t} mountains={mountains} onView3d={onView3d}>
        {tooShort && <p className="text-center text-[12px] text-[var(--rust)]">{t('hikeTooShort')}</p>}
        <div className="flex gap-2 pt-1">
          <button onClick={() => { if (tooShort || window.confirm(t('hikeDiscardConfirm'))) onDiscard(); }} className="flex min-h-12 items-center justify-center gap-2 rounded-full border border-[var(--rule-strong)] px-5 text-[14px] font-semibold"><Trash2 className="h-4 w-4" />{t('hikeDiscard')}</button>
          <button onClick={onSave} disabled={tooShort} className="btn-accent flex-1 disabled:opacity-50"><Check className="h-5 w-5" />{t('hikeSave')}</button>
        </div>
      </HikeDetail>
    </div>
  );
}
