import { useCallback, useEffect, useRef, useState } from 'react';
import { createTrack, simplify, trackDistance, ascentDescent, smooth, bearingDeg } from '../lib/hiking';
import { terrariumElevation } from '../lib/elevation';
import { requestWakeLock } from '../lib/wakeLock';
import { haversine } from '../lib/utils';

const DRAFT_KEY = 'mountkh_hike_draft_v1';

const readDraft = () => {
  try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY)); return d && d.points?.length ? d : null; } catch { return null; }
};
const writeDraft = (d) => { try { d ? localStorage.setItem(DRAFT_KEY, JSON.stringify(d)) : localStorage.removeItem(DRAFT_KEY); } catch { /* storage full */ } };

/**
 * Records a hike with the device GPS. Lives at app level so recording continues while the user
 * browses other screens. Browsers only deliver GPS while the page is open, so the screen is kept awake.
 */
export function useHikeRecorder() {
  const [status, setStatus] = useState('idle'); // idle | recording | paused
  const [target, setTarget] = useState(null);
  const [error, setError] = useState(null); // denied | unavailable | timeout
  const [fix, setFix] = useState(null); // latest raw fix
  const [tick, setTick] = useState(0);
  const [draft, setDraft] = useState(readDraft);

  const track = useRef(createTrack());
  const watchId = useRef(null);
  const startedAt = useRef(0);
  const pausedMs = useRef(0);
  const pauseStart = useRef(0);
  const releaseWake = useRef(null);
  const statusRef = useRef('idle');
  const targetRef = useRef(null);
  statusRef.current = status;
  targetRef.current = target;

  const saveDraft = useCallback(() => {
    const t = track.current;
    writeDraft({
      points: simplify(t.points, 3000), distance: t.distance, startedAt: startedAt.current,
      pausedMs: pausedMs.current, target: targetRef.current ? { id: targetRef.current.id, name: targetRef.current._name, lat: targetRef.current.lat, lon: targetRef.current.lon, elev: targetRef.current.elev ?? targetRef.current.dem ?? null } : null,
    });
  }, []);

  const onPosition = useCallback((pos) => {
    const c = pos.coords;
    setError(null);
    setFix({ lat: c.latitude, lon: c.longitude, acc: c.accuracy, alt: c.altitude, speed: c.speed, t: pos.timestamp });
    if (statusRef.current !== 'recording') return;
    const accepted = track.current.add({ lat: c.latitude, lon: c.longitude, alt: Number.isFinite(c.altitude) ? c.altitude : null, acc: c.accuracy ?? 0, t: pos.timestamp });
    if (accepted) {
      const p = track.current.points[track.current.points.length - 1];
      // The elevation model is steadier than phone GPS altitude, so prefer it
      terrariumElevation(p.lat, p.lon).then((e) => { if (Number.isFinite(e)) p.alt = e; }).catch(() => {});
      if (track.current.points.length % 8 === 0) saveDraft();
    }
  }, [saveDraft]);

  const onError = useCallback((err) => {
    setError(err.code === 1 ? 'denied' : err.code === 3 ? 'timeout' : 'unavailable');
  }, []);

  const watch = useCallback(() => {
    if (watchId.current != null) return;
    if (!navigator.geolocation) { setError('unavailable'); return; }
    watchId.current = navigator.geolocation.watchPosition(onPosition, onError, { enableHighAccuracy: true, maximumAge: 1000, timeout: 25000 });
  }, [onPosition, onError]);

  const unwatch = useCallback(() => {
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
  }, []);

  // 1 Hz clock while recording
  useEffect(() => {
    if (status !== 'recording') return undefined;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [status]);

  useEffect(() => () => { unwatch(); releaseWake.current?.(); }, [unwatch]);

  const start = useCallback(async (peak = null) => {
    track.current = createTrack();
    startedAt.current = Date.now();
    pausedMs.current = 0;
    setTarget(peak);
    setError(null);
    setDraft(null);
    writeDraft(null);
    setStatus('recording');
    watch();
    releaseWake.current?.();
    releaseWake.current = await requestWakeLock();
  }, [watch]);

  const resumeDraft = useCallback(async () => {
    const d = readDraft();
    if (!d) return;
    track.current = createTrack();
    track.current.restore(d.points, d.distance);
    startedAt.current = d.startedAt;
    pausedMs.current = (d.pausedMs || 0) + Math.max(0, Date.now() - (d.points[d.points.length - 1]?.t || Date.now()));
    setTarget(d.target ? { id: d.target.id, _name: d.target.name, lat: d.target.lat, lon: d.target.lon, elev: d.target.elev } : null);
    setDraft(null);
    setStatus('recording');
    watch();
    releaseWake.current?.();
    releaseWake.current = await requestWakeLock();
  }, [watch]);

  const pause = useCallback(() => { pauseStart.current = Date.now(); setStatus('paused'); saveDraft(); }, [saveDraft]);
  const resume = useCallback(() => { pausedMs.current += Date.now() - pauseStart.current; setStatus('recording'); }, []);

  const discard = useCallback(() => {
    unwatch(); releaseWake.current?.(); releaseWake.current = null;
    track.current = createTrack(); writeDraft(null); setDraft(null);
    setStatus('idle'); setTarget(null); setFix(null);
  }, [unwatch]);

  const elapsedMs = () => {
    const end = status === 'paused' ? pauseStart.current : Date.now();
    return Math.max(0, end - startedAt.current - pausedMs.current);
  };

  const stats = useCallback(() => {
    const pts = track.current.points;
    const alts = smooth(pts.map((p) => p.alt), 2);
    const { gain, loss } = ascentDescent(alts);
    const valid = alts.filter(Number.isFinite);
    return { distance: track.current.distance, gain, loss, maxAlt: valid.length ? Math.max(...valid) : null, minAlt: valid.length ? Math.min(...valid) : null, points: pts.length };
  }, []);

  /** Stop recording and return the finished hike (not yet saved). */
  const finish = useCallback(() => {
    unwatch(); releaseWake.current?.(); releaseWake.current = null;
    const pts = track.current.points;
    const s = stats();
    const duration = Math.round(elapsedMs() / 1000);
    const hike = {
      id: `h${startedAt.current}`,
      startedAt: startedAt.current,
      endedAt: Date.now(),
      duration,
      distance: pts.length > 1 ? Math.max(s.distance, trackDistance(pts) * 0.9) : s.distance,
      gain: s.gain, loss: s.loss, maxAlt: s.maxAlt, minAlt: s.minAlt,
      points: simplify(pts.map((p) => ({ lat: p.lat, lon: p.lon, alt: p.alt, t: p.t })), 1500),
      target: targetRef.current ? { id: targetRef.current.id, name: targetRef.current._name } : null,
    };
    writeDraft(null); setDraft(null);
    setStatus('idle'); setTarget(null); setFix(null);
    return hike;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, unwatch, status]);

  const live = (() => {
    void tick;
    const s = stats();
    const last = fix || (track.current.points.length ? track.current.points[track.current.points.length - 1] : null);
    const secs = status === 'idle' ? 0 : elapsedMs() / 1000;
    const toTarget = target && last ? { dist: haversine(last.lat, last.lon, target.lat, target.lon), bearing: bearingDeg(last.lat, last.lon, target.lat, target.lon) } : null;
    return {
      ...s, elapsed: secs, fix, toTarget,
      pace: s.distance > 50 && secs > 30 ? secs / (s.distance / 1000) : null, // s per km
      alt: (() => { const p = track.current.points[track.current.points.length - 1]; return p && Number.isFinite(p.alt) ? p.alt : (fix && Number.isFinite(fix.alt) ? fix.alt : null); })(),
      path: track.current.points,
    };
  })();

  return { status, target, setTarget, error, draft, live, start, pause, resume, finish, discard, resumeDraft, watchOnly: watch, stopWatching: unwatch };
}
