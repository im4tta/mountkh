import { useEffect, useMemo, useRef, useState } from 'react';
import { Footprints, Pause, Play, Square, X, Search, Navigation, Compass, ShieldAlert, Smartphone, LocateFixed, Loader2, RotateCcw } from 'lucide-react';
import HikeMap from './HikeMap';
import HikeSummary from './HikeSummary';
import { formatClock, formatKm, compassDir } from '../lib/hiking';
import { createHeadingTracker } from '../lib/heading';
import { normalizeName, getMountainNames, elevationOf } from '../lib/utils';
import { formatNumber } from '../lib/provinces';

function Big({ label, value, unit }) {
  return (
    <div className="min-w-0 rounded-[22px] bg-[var(--card)] px-4 py-3 shadow-[var(--shadow-soft)]">
      <div className="text-[11px] font-semibold text-[var(--muted)]">{label}</div>
      <div className="mt-0.5 truncate text-[22px] font-bold leading-tight tabular-nums">{value}{unit && <span className="ml-1 text-[13px] font-semibold text-[var(--muted)]">{unit}</span>}</div>
    </div>
  );
}

function TargetPicker({ mountains, onPick, t }) {
  const [q, setQ] = useState('');
  const results = useMemo(() => {
    const n = normalizeName(q);
    if (n.length < 2) return [];
    return mountains.filter((m) => getMountainNames(m).some((x) => normalizeName(x).includes(n))).slice(0, 6);
  }, [q, mountains]);
  return (
    <div>
      <label className="relative block">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
        <input
          type="search" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search"
          placeholder={t('hikePickPlaceholder')} aria-label={t('hikePick')}
          className="h-12 w-full rounded-full border border-[var(--rule-strong)] bg-[var(--card)] pl-11 pr-4 text-[16px] outline-none focus-visible:border-[var(--forest)]"
        />
      </label>
      {results.length > 0 && (
        <ul className="mt-2 overflow-hidden rounded-[22px] border border-[var(--rule)] bg-[var(--card)]">
          {results.map((m) => (
            <li key={m.id}>
              <button onClick={() => { onPick(m); setQ(''); }} className="flex min-h-12 w-full items-center justify-between gap-3 border-b border-[var(--rule)] px-4 py-2 text-left last:border-0 active:bg-[var(--paper-2)]">
                <span className="truncate text-[14px] font-semibold">{m._name || m.name}</span>
                <span className="shrink-0 text-[12px] tabular-nums text-[var(--muted)]">{elevationOf(m) ? `${elevationOf(m)} m` : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Record a hike: start, live stats and map, compass to the target peak, finish. */
export default function HikeView({ rec, mountains, pending, onFinish, onSave, onDiscard, onView3d, lang, t }) {
  const { status, live, target, error, draft } = rec;
  const [heading, setHeading] = useState(null);
  const [compassState, setCompassState] = useState('off'); // off | on | denied | unsupported
  const tracker = useRef(null);

  useEffect(() => () => tracker.current?.stop(), []);
  const enableCompass = async () => {
    tracker.current ??= createHeadingTracker(setHeading);
    const res = await tracker.current.start();
    setCompassState(res === 'granted' ? 'on' : res);
  };

  if (pending) return <div className="scroll-area h-full overflow-y-auto"><HikeSummary hike={pending} mountains={mountains} lang={lang} t={t} onSave={onSave} onDiscard={onDiscard} onView3d={onView3d} /></div>;

  const fix = live.fix;
  const me = fix ? { lat: fix.lat, lon: fix.lon } : null;
  const pace = live.pace ? formatClock(live.pace).replace(/^0:/, '') : '—';
  const arrow = live.toTarget ? live.toTarget.bearing - (heading ?? 0) : 0;
  const errorText = error && t(error === 'denied' ? 'hikeDenied' : error === 'timeout' ? 'hikeTimeout' : 'hikeUnavailable');

  if (status === 'idle') {
    return (
      <div className="scroll-area h-full overflow-y-auto">
        <div className="mx-auto max-w-xl px-4 pb-8 pt-[max(1.25rem,env(safe-area-inset-top))]">
          <h1 className="serif text-[1.9rem] font-bold leading-tight tracking-[-0.02em]">{t('hikeTitle')}</h1>
          <p className="mt-1 text-[14px] text-[var(--muted)]">{t('hikeSub')}</p>

          {draft && (
            <div className="mt-5 rounded-[24px] border border-[var(--rule)] bg-[var(--forest-soft)] p-4">
              <div className="text-[14px] font-bold">{t('hikeDraftFound')}</div>
              <div className="mt-0.5 text-[12px] text-[var(--muted)]">{draft.target?.name || t('hikeFreeName')} · {formatKm(draft.distance)}</div>
              <div className="mt-3 flex gap-2">
                <button onClick={rec.resumeDraft} className="btn-accent !min-h-11 flex-1 text-[14px]"><RotateCcw className="h-4 w-4" />{t('hikeDraftResume')}</button>
                <button onClick={() => { if (window.confirm(t('hikeDiscardConfirm'))) rec.discard(); }} className="min-h-11 rounded-full border border-[var(--rule-strong)] px-4 text-[13px] font-semibold">{t('hikeDraftDiscard')}</button>
              </div>
            </div>
          )}

          <section className="mt-5">
            <div className="mb-2 text-[12px] font-bold uppercase tracking-[0.12em] text-[var(--muted)]">{t('hikeTarget')}</div>
            {target ? (
              <div className="flex items-center gap-3 rounded-[24px] bg-[var(--card)] p-3 pl-4 shadow-[var(--shadow-soft)]">
                <Navigation className="h-5 w-5 shrink-0 text-[var(--rust)]" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-bold">{target._name || target.name}</div>
                  {elevationOf(target) && <div className="text-[12px] tabular-nums text-[var(--muted)]">{formatNumber(elevationOf(target), lang)} m</div>}
                </div>
                <button onClick={() => rec.setTarget(null)} className="round-btn !h-11 !w-11" aria-label={t('hikeClearTarget')}><X className="h-4 w-4" /></button>
              </div>
            ) : (
              <>
                <TargetPicker mountains={mountains} onPick={rec.setTarget} t={t} />
                <p className="mt-2 text-[12px] text-[var(--muted)]">{t('hikeFree')}</p>
              </>
            )}
          </section>

          {errorText && <p className="mt-4 rounded-2xl bg-[var(--rust-soft)] p-3 text-[13px] text-[var(--rust)]" role="alert">{errorText}</p>}

          <button onClick={() => rec.start(target)} className="btn-accent mt-6 w-full !min-h-14 text-[16px]"><Footprints className="h-5 w-5" />{t('hikeStart')}</button>

          <div className="mt-4 flex gap-2 rounded-2xl bg-[var(--paper-2)] p-3 text-[12px] leading-relaxed text-[var(--ink-soft)]">
            <Smartphone className="mt-0.5 h-4 w-4 shrink-0" /><p>{t('hikeKeepOpen')}</p>
          </div>
          <div className="mt-2 flex gap-2 rounded-2xl bg-[var(--rust-soft)] p-3 text-[12px] leading-relaxed text-[var(--ink-soft)]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rust)]" /><p>{t('safetyShort')}</p>
          </div>
        </div>
      </div>
    );
  }

  const recording = status === 'recording';
  return (
    <div className="scroll-area h-full overflow-y-auto">
      <div className="mx-auto max-w-xl px-4 pb-8 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between">
          <span className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-[12px] font-bold ${recording ? 'bg-[var(--rust)] text-white' : 'bg-[var(--paper-2)] text-[var(--ink-soft)]'}`} role="status">
            <span className={`h-2 w-2 rounded-full ${recording ? 'animate-pulse bg-white' : 'bg-[var(--muted)]'}`} />
            {recording ? t('hikeRecording') : t('hikePaused')}
          </span>
          <span className="flex items-center gap-1.5 text-[12px] text-[var(--muted)]">
            {!fix ? <><Loader2 className="h-3.5 w-3.5 animate-spin" />{t('hikeNoFix')}</>
              : fix.acc > 40 ? <><LocateFixed className="h-3.5 w-3.5 text-[var(--ochre)]" />{t('hikeGpsWeak')} · ±{Math.round(fix.acc)} m</>
                : <><LocateFixed className="h-3.5 w-3.5 text-[var(--forest)]" />±{Math.round(fix.acc)} m</>}
          </span>
        </div>

        <div className="mt-4 text-center">
          <div className="text-[12px] font-semibold text-[var(--muted)]">{t('hikeTime')}</div>
          <div className="text-[3.25rem] font-bold leading-none tracking-[-0.02em] tabular-nums">{formatClock(live.elapsed)}</div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2">
          <Big label={t('hikeDistance')} value={formatKm(live.distance)} />
          <Big label={t('hikeGain')} value={`+${formatNumber(Math.round(live.gain || 0), lang)}`} unit="m" />
          <Big label={t('hikeAlt')} value={live.alt != null ? formatNumber(Math.round(live.alt), lang) : '—'} unit={live.alt != null ? 'm' : ''} />
          <Big label={t('hikePace')} value={pace} />
        </div>

        {target && live.toTarget && (
          <div className="mt-3 flex items-center gap-4 rounded-[24px] bg-[var(--ink)] p-4 text-[var(--card)]">
            <div className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-white/10">
              <Navigation className="h-8 w-8 text-[var(--accent)] transition-transform duration-300 ease-out" style={{ transform: `rotate(${arrow - 45}deg)` }} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold opacity-70">{t('hikeToPeak')} · {target._name || target.name}</div>
              <div className="text-[22px] font-bold tabular-nums">{formatKm(live.toTarget.dist)}</div>
              <div className="text-[12px] tabular-nums opacity-70">{compassDir(live.toTarget.bearing)} {Math.round(live.toTarget.bearing)}°{heading == null ? ' · N ↑' : ''}</div>
            </div>
            {compassState !== 'on' && compassState !== 'unsupported' && (
              <button onClick={enableCompass} className="round-btn !h-11 !w-11 shrink-0" aria-label={t('hikeCompassOn')} title={t('hikeCompassOn')}><Compass className="h-5 w-5" /></button>
            )}
          </div>
        )}

        <HikeMap points={live.path} me={me} peak={target} follow className="mt-3 h-72" />

        {errorText && <p className="mt-3 rounded-2xl bg-[var(--rust-soft)] p-3 text-[13px] text-[var(--rust)]" role="alert">{errorText}</p>}

        <div className="mt-4 flex gap-2">
          {recording
            ? <button onClick={rec.pause} className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-full border border-[var(--rule-strong)] bg-[var(--card)] text-[15px] font-bold active:scale-[0.97]"><Pause className="h-5 w-5" />{t('hikePause')}</button>
            : <button onClick={rec.resume} className="btn-accent flex-1 !min-h-14 text-[15px]"><Play className="h-5 w-5" />{t('hikeResume')}</button>}
          <button onClick={onFinish} className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-[15px] font-bold text-[var(--card)] active:scale-[0.97]"><Square className="h-4 w-4" />{t('hikeFinish')}</button>
        </div>
        <p className="mt-3 text-center text-[11px] text-[var(--muted)]">{t('hikeKeepOpen')}</p>
      </div>
    </div>
  );
}
