import { useEffect, useRef, useState } from 'react';
import { LocateFixed, Loader2, Clock, TrendingUp, Route as RouteIcon, Navigation, ShieldAlert, Footprints, Spline } from 'lucide-react';
import ElevationProfile from './ElevationProfile';
import { elevationProfile } from '../lib/elevation';
import { haversine } from '../lib/utils';
import { bearingDeg, compassDir, naismith, difficulty, ascentDescent, smooth, formatDuration, formatKm } from '../lib/hiking';
import { formatNumber } from '../lib/provinces';

const DETOUR = 1.3; // trails wind: straight line x 1.3 as a planning estimate
const MAX_PROFILE_M = 60000;
const TONE = { easy: 'var(--river)', moderate: 'var(--ochre)', hard: 'var(--rust)', expert: '#8a4fd0' };

function Stat({ icon, label, value }) {
  return (
    <div className="min-w-0 rounded-2xl bg-[var(--paper-2)] px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted)]">{icon}{label}</div>
      <div className="mt-0.5 truncate text-[15px] font-bold tabular-nums">{value}</div>
    </div>
  );
}

/** Straight-line plan from the user's position to this peak: distance, bearing, profile, time, difficulty. */
export default function HikePlan({ mountain, onStartHike, onShowTrail, t, lang }) {
  const [state, setState] = useState({ phase: 'idle' }); // idle | locating | ready | error
  const abort = useRef(null);

  useEffect(() => { abort.current?.abort(); setState({ phase: 'idle' }); return () => abort.current?.abort(); }, [mountain?.id]);

  const plan = () => {
    if (!navigator.geolocation) { setState({ phase: 'error', why: 'unavailable' }); return; }
    setState({ phase: 'locating' });
    navigator.geolocation.getCurrentPosition(async (p) => {
      const from = { lat: p.coords.latitude, lon: p.coords.longitude };
      const dist = haversine(from.lat, from.lon, mountain.lat, mountain.lon);
      const bearing = bearingDeg(from.lat, from.lon, mountain.lat, mountain.lon);
      if (dist > MAX_PROFILE_M) { setState({ phase: 'ready', dist, bearing, far: true }); return; }
      setState({ phase: 'ready', dist, bearing, loading: true });
      abort.current?.abort();
      abort.current = new AbortController();
      try {
        const prof = await elevationProfile(from, { lat: mountain.lat, lon: mountain.lon }, 56, abort.current.signal);
        if (abort.current.signal.aborted) return;
        const elevs = smooth(prof.map((q) => q.elev), 1);
        const { gain, loss } = ascentDescent(elevs, 4);
        const trail = dist * DETOUR;
        const hours = naismith(trail, gain * DETOUR);
        setState({ phase: 'ready', dist, bearing, prof, gain, loss, trail, hours, level: difficulty(hours, gain) });
      } catch { setState((s) => ({ ...s, loading: false })); }
    }, (err) => setState({ phase: 'error', why: err.code === 1 ? 'denied' : 'unavailable' }), { enableHighAccuracy: false, timeout: 15000, maximumAge: 30000 });
  };

  const s = state;
  return (
    <section className="mt-6 rounded-[28px] border border-[var(--rule)] bg-[var(--card)] p-4 shadow-[var(--shadow-soft)]">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-[1.05rem] font-bold">{t('planTitle')}</h3>
          <p className="text-[12px] text-[var(--muted)]">{t('planSub')}</p>
        </div>
        {s.phase !== 'ready' && (
          <button onClick={plan} disabled={s.phase === 'locating'} className="btn-accent !min-h-11 shrink-0 !px-4 text-[13px] disabled:opacity-60">
            {s.phase === 'locating' ? <Loader2 className="h-4 w-4 animate-spin" /> : <LocateFixed className="h-4 w-4" />}{t('planFromMe')}
          </button>
        )}
      </div>

      {s.phase === 'error' && <p className="mt-3 text-[12px] text-[var(--rust)]" role="alert">{s.why === 'denied' ? t('planDenied') : t('planUnavailable')}</p>}

      {s.phase === 'ready' && (
        <div className="mt-4">
          <div className="grid grid-cols-2 gap-2">
            <Stat icon={<RouteIcon className="h-3.5 w-3.5" />} label={t('planStraight')} value={formatKm(s.dist)} />
            <Stat icon={<Navigation className="h-3.5 w-3.5" style={{ transform: `rotate(${s.bearing - 45}deg)` }} />} label={t('planDirection')} value={`${compassDir(s.bearing)} ${Math.round(s.bearing)}°`} />
            {s.hours != null && (
              <>
                <Stat icon={<TrendingUp className="h-3.5 w-3.5" />} label={t('planAscent')} value={`+${formatNumber(Math.round(s.gain), lang)} m`} />
                <Stat icon={<Clock className="h-3.5 w-3.5" />} label={t('planTime')} value={`≈ ${formatDuration(s.hours * 3600)}`} />
              </>
            )}
          </div>

          {s.loading && <p className="mt-3 flex items-center gap-2 text-[12px] text-[var(--muted)]"><Loader2 className="h-3.5 w-3.5 animate-spin" />{t('elevLoading')}</p>}
          {s.far && <p className="mt-3 text-[12px] text-[var(--muted)]">{t('planFar')}</p>}

          {s.prof && (
            <div className="mt-3">
              <ElevationProfile data={s.prof} label={t('planProfile')} />
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px]">
                <span className="rounded-full px-3 py-1 font-bold text-white" style={{ background: TONE[s.level.key] }}>{t(`diff_${s.level.key}`)}</span>
                <span className="text-[var(--muted)]">{t('planTrail')} {formatKm(s.trail)}</span>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-[var(--muted)]">{t('planNote')}</p>
            </div>
          )}

          <button onClick={() => onStartHike(mountain)} className="btn-accent mt-4 w-full"><Footprints className="h-5 w-5" />{t('hikeStartHere')}</button>
        </div>
      )}

      {s.phase !== 'ready' && (
        <button onClick={() => onStartHike(mountain)} className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-[var(--rule-strong)] text-[13px] font-semibold"><Footprints className="h-4 w-4" />{t('hikeStartHere')}</button>
      )}

      {onShowTrail && (
        <button onClick={() => onShowTrail(mountain)} className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[#0c0c0d] text-[13px] font-semibold text-white dark:bg-white dark:text-[#0c0c0d]"><Spline className="h-4 w-4" />{t('routeTrail3d')}</button>
      )}

      <div className="mt-3 flex gap-2 rounded-2xl bg-[var(--rust-soft)] p-3 text-[11px] leading-relaxed text-[var(--ink-soft)]">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rust)]" />
        <p>{t('safetyShort')}</p>
      </div>
    </section>
  );
}
