import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { X, Crosshair, Spline, TriangleAlert, Droplet, MapPin, Loader2, Grid3x3, Check, Bookmark } from 'lucide-react';
import { TERRAIN_STYLE, SKY, EXAGGERATION } from '../lib/terrainStyle';
import { resample, analyzeRoute, detectRidges } from '../lib/routeAnalysis';
import { fetchOsmArea, findSummitTrail, waterAlong, riverCrossings } from '../lib/osmTrails';
import { terrariumElevation } from '../lib/elevation';
import { haversine } from '../lib/utils';
import { formatNumber, provinceLabel } from '../lib/provinces';

maplibregl.setWorkerUrl(maplibreWorkerUrl);

const COLORS = { easy: '#3fbf74', moderate: '#f0c23b', steep: '#e5483d', water: '#3d7ff2' };
const KIND = {
  start: { tone: 'go', svg: '<path d="M7 18V5m0 0c3-2 6 2 10 0v8c-4 2-7-2-10 0"/>' },
  finish: { tone: 'go', svg: '<path d="M5 21V4m0 0h11l-2 4 2 4H5"/>' },
  water: { tone: 'water', svg: '<path d="M12 3s-6 6.5-6 10.5a6 6 0 0 0 12 0C18 9.5 12 3 12 3z"/>' },
  river: { tone: 'hazard', svg: '<path d="M3 9c3-2 6 2 9 0s6 2 9 0M3 15c3-2 6 2 9 0s6 2 9 0"/>' },
  steep: { tone: 'hazard', svg: '<path d="M3 20h18L13 6l-3 5-2-2z"/><path d="M12 13v2m0 2.5v.5"/>' },
  ridge: { tone: 'hazard', svg: '<path d="M2 19l7-11 4 6 3-4 6 9z"/>' },
  pin: { tone: 'pin', svg: '<path d="M12 21s-6-5.4-6-10.5a6 6 0 0 1 12 0C18 15.6 12 21 12 21z"/><circle cx="12" cy="10.5" r="2"/>' },
};
const svgIcon = (kind, size = 15) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${KIND[kind].svg}</svg>`;

const MOBILE = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches;

async function fillElevations(points) {
  const out = points.map((p) => ({ ...p }));
  const todo = out.map((p, i) => (p.alt == null ? i : -1)).filter((i) => i >= 0);
  for (let k = 0; k < todo.length; k += 64) {
    await Promise.all(todo.slice(k, k + 64).map(async (i) => {
      out[i].alt = await terrariumElevation(out[i].lat, out[i].lon).catch(() => null);
    }));
  }
  return out;
}

function gridLines(bounds) {
  const [[w, s], [e, n]] = bounds;
  const step = Math.max(0.005, Math.round(Math.max(e - w, n - s) / 12 * 1000) / 1000);
  const lines = [];
  const x0 = Math.floor(w / step) * step - step, y0 = Math.floor(s / step) * step - step;
  for (let x = x0; x <= e + step; x += step) lines.push([[x, y0], [x, n + step]]);
  for (let y = y0; y <= n + step; y += step) lines.push([[x0, y], [e + step, y]]);
  return { type: 'FeatureCollection', features: lines.map((c) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: c }, properties: {} })) };
}

/** 3D trail screen: route draped on satellite terrain, coloured by steepness, with route points and stats. */
export default function RouteView({ spec, onClose, lang, t }) {
  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef([]);
  const [status, setStatus] = useState('loading'); // loading | ready | noTrail | error
  const [data, setData] = useState(null); // { analysis, waypoints }
  const [ridges, setRidges] = useState([]);
  const [show, setShow] = useState({ colors: true, hazards: true, water: true, grid: true });
  const [saved, setSaved] = useState(!!spec.saved);
  const dateFmt = (ms) => new Date(ms).toLocaleDateString(lang === 'km' ? 'km-KH' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const title = spec.kind === 'trail' ? spec.peak._name : spec.kind === 'file' ? spec.route.name : (spec.hike.target?.name || t('hikeFreeName'));
  const place = spec.kind === 'trail' ? provinceLabel(spec.peak.province, lang)
    : spec.kind === 'file' ? `${t('routeImported')} · ${String(spec.route.format || '').toUpperCase()}${spec.route.startedAt ? ` · ${dateFmt(spec.route.startedAt)}` : ''}`
      : dateFmt(spec.hike.startedAt);

  // ---- build the route ----
  useEffect(() => {
    const ctrl = new AbortController();
    (async () => {
      try {
        let coords, area = null;
        if (spec.kind === 'trail') {
          area = await fetchOsmArea(spec.peak.lat, spec.peak.lon, 6000, ctrl.signal);
          const tr = await findSummitTrail(area, { ...spec.peak, elev: spec.peak.elev || spec.peak.dem }, terrariumElevation);
          if (tr.reason) { setStatus('noTrail'); return; }
          coords = tr.coords;
        } else {
          coords = spec.kind === 'file' ? spec.route.points : spec.hike.points;
        }
        const pts = await fillElevations(resample(coords, 25));
        if (ctrl.signal.aborted) return;
        const analysis = analyzeRoute(pts);
        const P = analysis.points;
        const wps = [
          { kind: 'start', i: 0 },
          ...analysis.steep.sort((a, b) => Math.abs(b.grade) - Math.abs(a.grade)).slice(0, 4).map((s) => ({ kind: 'steep', i: s.i })),
          { kind: 'finish', i: P.length - 1, name: spec.kind === 'trail' ? spec.peak._name : null },
        ];
        // water and stream crossings from OpenStreetMap (for recorded hikes too, when reachable)
        if (!area && P.length > 1) {
          const c = P[Math.floor(P.length / 2)];
          const radius = Math.min(8000, Math.max(...P.map((p) => haversine(c.lat, c.lon, p.lat, p.lon))) + 400);
          area = await fetchOsmArea(c.lat, c.lon, radius, ctrl.signal).catch(() => null);
        }
        if (area) wps.push(...waterAlong(area, P), ...riverCrossings(area, P));
        // the file's own named waypoints, when they lie on the route
        for (const w of spec.kind === 'file' ? spec.route.waypoints || [] : []) {
          let bi = -1, bd = 300;
          for (let k = 0; k < P.length; k += 2) { const d = haversine(w.lat, w.lon, P[k].lat, P[k].lon); if (d < bd) { bd = d; bi = k; } }
          if (bi >= 0) wps.push({ kind: 'pin', i: bi, name: w.name || null });
        }
        if (ctrl.signal.aborted) return;
        setData({ analysis, waypoints: wps, osm: !!area });
        setStatus('ready');
        const rs = await detectRidges(P, terrariumElevation);
        if (!ctrl.signal.aborted) setRidges(rs.slice(0, 3).map((r) => ({ kind: 'ridge', i: r.i })));
      } catch (e) {
        if (!ctrl.signal.aborted) setStatus(spec.kind === 'trail' ? 'error' : 'ready');
      }
    })();
    return () => ctrl.abort();
  }, [spec, t]);

  const points = useMemo(() => {
    if (!data) return [];
    const P = data.analysis.points;
    return [...data.waypoints, ...ridges]
      .filter((w) => P[w.i])
      .map((w) => ({ ...w, d: P[w.i].d, alt: P[w.i].alt, lat: P[w.i].lat, lon: P[w.i].lon }))
      .sort((a, b) => a.d - b.d);
  }, [data, ridges]);

  // ---- map ----
  useEffect(() => {
    const map = new maplibregl.Map({
      container: mapEl.current, style: TERRAIN_STYLE, center: [104.9, 12.5], zoom: 7, pitch: 55,
      maxPitch: 80, attributionControl: false, pixelRatio: Math.min(window.devicePixelRatio, MOBILE ? 1.5 : 2),
    });
    mapRef.current = map;
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: '© OpenStreetMap contributors' }), 'bottom-left');
    map.on('load', () => {
      mapEl.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'); // start collapsed
      map.setTerrain({ source: 'dem', exaggeration: EXAGGERATION });
      try { map.setSky(SKY.dark); } catch { /* older styles */ }
    });
    return () => { markersRef.current.forEach((mk) => mk.remove()); map.remove(); mapRef.current = null; };
  }, []);

  const bounds = useMemo(() => {
    if (!data) return null;
    const P = data.analysis.points;
    const lons = P.map((p) => p.lon), lats = P.map((p) => p.lat);
    return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
  }, [data]);

  const fit = (animate = true) => {
    const map = mapRef.current;
    if (!map || !bounds) return;
    const wide = window.innerWidth >= 768;
    map.fitBounds(bounds, {
      padding: wide ? { top: 110, bottom: 260, left: 100, right: 380 } : { top: 130, bottom: 250, left: 92, right: 24 },
      pitch: wide ? 58 : 62, bearing: -18, duration: animate ? 1400 : 0, maxZoom: 15.5,
    });
  };

  // route layers once both the map and the route are ready
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !data) return;
    const apply = () => {
      const P = data.analysis.points;
      const waterIdx = new Set();
      for (const w of points) if (w.kind === 'water') P.forEach((p, k) => { if (Math.abs(p.d - w.d) <= 120) waterIdx.add(k); });
      const features = [];
      for (const s of data.analysis.segments) {
        // split each class run where it meets water stretches
        let k = s.i0;
        while (k < s.i1) {
          const wet = waterIdx.has(k);
          let e = k + 1;
          while (e < s.i1 && waterIdx.has(e) === wet) e++;
          features.push({ type: 'Feature', properties: { color: wet ? COLORS.water : COLORS[s.cls] }, geometry: { type: 'LineString', coordinates: P.slice(k, e + 1).map((p) => [p.lon, p.lat]) } });
          k = e;
        }
      }
      const line = { type: 'FeatureCollection', features };
      const plain = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: P.map((p) => [p.lon, p.lat]) } };
      if (map.getSource('route')) { map.getSource('route').setData(line); map.getSource('route-plain').setData(plain); } else {
        map.addSource('grid', { type: 'geojson', data: gridLines(bounds) });
        map.addLayer({ id: 'grid', type: 'line', source: 'grid', paint: { 'line-color': '#ffffff', 'line-opacity': 0.16, 'line-width': 1 } });
        map.addSource('route-plain', { type: 'geojson', data: plain });
        map.addSource('route', { type: 'geojson', data: line });
        map.addLayer({ id: 'route-casing', type: 'line', source: 'route-plain', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0b0f0c', 'line-opacity': 0.55, 'line-width': 9 } });
        map.addLayer({ id: 'route-plain', type: 'line', source: 'route-plain', layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' }, paint: { 'line-color': '#f3f1ea', 'line-width': 4.5 } });
        map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 4.5 } });
      }
      fit(false);
    };
    if (map.isStyleLoaded() && map.getTerrain?.()) apply(); else map.once('idle', apply);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, points.length]);

  // markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markersRef.current.forEach((mk) => mk.remove());
    // label start, finish and water; label other points only when well apart from the last labelled one
    const gap = Math.max(400, (data?.analysis.distance || 0) / (window.innerWidth >= 768 ? 9 : 5));
    let lastLabelled = -Infinity;
    const visible = points.filter((w) => (KIND[w.kind].tone === 'hazard' ? show.hazards : KIND[w.kind].tone === 'water' ? show.water : true));
    const labelled = new Set();
    for (const w of visible) {
      const must = w.kind === 'start' || w.kind === 'finish';
      if (must || w.d - lastLabelled >= gap) { labelled.add(w); lastLabelled = w.d; }
    }
    markersRef.current = visible.map((w) => {
      const el = document.createElement('button');
      el.className = `wp wp-${KIND[w.kind].tone}${labelled.has(w) ? '' : ' wp-nolabel'}`;
      const label = w.kind === 'finish' && w.name ? w.name : t(`wp_${w.kind}`);
      el.setAttribute('aria-label', w.name && w.kind !== 'finish' ? `${label} · ${w.name}` : label);
      el.innerHTML = `<span class="wp-ic">${svgIcon(w.kind)}</span><span class="wp-label">${escapeHtml(label)}</span>`;
      el.addEventListener('click', () => flyTo(w));
      return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([w.lon, w.lat]).addTo(map);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, show.hazards, show.water, lang]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getLayer('route')) return;
    map.setLayoutProperty('route', 'visibility', show.colors ? 'visible' : 'none');
    map.setLayoutProperty('route-plain', 'visibility', show.colors ? 'none' : 'visible');
    map.setLayoutProperty('grid', 'visibility', show.grid ? 'visible' : 'none');
  }, [show, data]);

  const flyTo = (w) => mapRef.current?.flyTo({ center: [w.lon, w.lat], zoom: 15.2, pitch: 64, duration: 1300, essential: true });

  const a = data?.analysis;
  const km = (m) => (m / 1000).toFixed(m < 10000 ? 1 : 1);
  const counts = { hazards: points.filter((w) => KIND[w.kind].tone === 'hazard').length, water: points.filter((w) => w.kind === 'water').length };

  const panel = 'rounded-[20px] border border-white/15 bg-[rgba(18,22,19,0.58)] text-white shadow-[0_18px_40px_rgba(0,0,0,0.35)] backdrop-blur-md';

  const distancePanel = a && (
    <section className={`${panel} flex flex-col p-4`} aria-label={t('hikeDistance')}>
      <div className="flex items-baseline justify-between">
        <h3 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/75">{t('hikeDistance')}</h3>
        <span className="text-[24px] font-bold tabular-nums">{km(a.distance)}<span className="ml-1 text-[13px] font-semibold text-white/70">km</span></span>
      </div>
      <div className="mt-3 flex flex-1 items-end gap-3">
        {[['routeUp', a.split.up], ['routeDown', a.split.down], ['routeFlat', a.split.flat]].map(([k, v]) => {
          const max = Math.max(a.split.up, a.split.down, a.split.flat) || 1;
          return (
            <div key={k} className="flex flex-1 flex-col items-center">
              <span className="mb-1 text-[11px] font-semibold text-white/85">{t(k)}</span>
              <div className="relative w-full border-t-2 border-[#9fd3cf] bg-[linear-gradient(180deg,rgba(130,190,185,0.65),rgba(70,110,105,0.25))]" style={{ height: `${Math.max(8, (v / max) * 82)}px` }} />
              <span className="mt-1.5 text-[11px] tabular-nums text-white/75">{km(v)} km</span>
            </div>
          );
        })}
      </div>
    </section>
  );

  const elevPanel = a && (
    <section className={`${panel} flex flex-col p-4`} aria-label={t('routeGain')}>
      <div className="flex items-baseline justify-between">
        <h3 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/75">{t('routeGain')}</h3>
        <span className="text-[24px] font-bold tabular-nums">+{formatNumber(Math.round(a.gain), lang)}<span className="ml-1 text-[13px] font-semibold text-white/70">m</span></span>
      </div>
      <div className="mt-3 flex flex-1 items-end gap-1.5">
        {a.bins.map((b) => {
          const max = Math.max(...a.bins.map((x) => x.gain)) || 1;
          return (
            <div key={b.km} className="flex flex-1 flex-col items-center">
              <div className="w-full border-t-2 border-[#cfe9e4] bg-[repeating-linear-gradient(180deg,rgba(190,225,220,0.55)_0_3px,rgba(190,225,220,0.12)_3px_6px)]" style={{ height: `${Math.max(3, (b.gain / max) * 84)}px` }} title={`+${Math.round(b.gain)} m`} />
              <span className="mt-1.5 text-[10px] tabular-nums text-white/70">{b.km % 1 ? b.km.toFixed(1) : b.km} km</span>
            </div>
          );
        })}
      </div>
    </section>
  );

  const pointsPanel = a && (
    <section className={`${panel} flex min-h-0 flex-col p-4`} aria-label={t('routePoints')}>
      <h3 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/75">{t('routePoints')}</h3>
      <ol className="relative mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
        {points.map((w, k) => (
          <li key={`${w.kind}-${w.i}`} className="relative">
            {k < points.length - 1 && <span className="absolute left-[17px] top-9 h-[calc(100%-1.5rem)] w-px bg-white/25" aria-hidden="true" />}
            <button onClick={() => flyTo(w)} className="flex min-h-11 w-full items-center gap-3 rounded-xl py-1 text-left hover:bg-white/5">
              <span className={`wp-chip wp-${KIND[w.kind].tone}`} dangerouslySetInnerHTML={{ __html: svgIcon(w.kind, 14) }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{w.kind === 'finish' && w.name ? w.name : t(`wp_${w.kind}`)}</span>
                {w.name && w.kind !== 'finish' && <span className="block truncate text-[11px] text-white/60">{w.name}</span>}
              </span>
              <span className="w-14 shrink-0 text-right text-[11px] tabular-nums text-white/70">km {km(w.d)}</span>
              <span className="w-16 shrink-0 text-right text-[11px] tabular-nums text-white/70">{w.alt != null ? `${formatNumber(Math.round(w.alt), lang)} m` : '—'}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );

  const railBtn = (key, Icon, label, badge) => (
    <button onClick={() => setShow((s) => ({ ...s, [key]: !s[key] }))} aria-pressed={show[key]} aria-label={label} title={label}
      className={`relative grid h-12 w-12 place-items-center rounded-2xl border border-white/15 backdrop-blur-md transition-colors ${show[key] ? 'bg-[rgba(18,22,19,0.62)] text-white' : 'bg-[rgba(18,22,19,0.3)] text-white/50'}`}>
      <Icon className="h-5 w-5" />
      {show[key] && !badge && <span className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-md bg-[#3fbf74] text-[#0b0f0c]"><Check className="h-3 w-3" strokeWidth={3} /></span>}
      {badge > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-md bg-[#f0c23b] px-1 text-[10px] font-bold text-[#0b0f0c]">{badge}</span>}
    </button>
  );

  return (
    <div className="fixed inset-0 z-[1150] bg-[#0d1410] text-white" role="dialog" aria-modal="true" aria-label={`${t('routeTitle')} · ${title}`}>
      <div className="absolute inset-0"><div ref={mapEl} className="h-full w-full" /></div>

      {/* top bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start gap-3 bg-gradient-to-b from-black/45 to-transparent px-4 pb-8 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-8">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white/70">{t('routeTitle')}</p>
          <h2 className="truncate text-[22px] font-bold leading-tight md:text-[28px]">{title}</h2>
        </div>
        <span className="pointer-events-auto hidden h-12 items-center gap-2 rounded-2xl border border-white/15 bg-[rgba(18,22,19,0.55)] px-4 text-[14px] backdrop-blur-md sm:flex"><MapPin className="h-4 w-4" />{place}</span>
        {spec.onSave && status === 'ready' && (
          <button onClick={() => { if (!saved) { spec.onSave(); setSaved(true); } }} disabled={saved}
            className="pointer-events-auto flex h-12 shrink-0 items-center gap-2 rounded-2xl bg-white px-4 text-[14px] font-semibold text-[#0b0f0c] disabled:bg-[rgba(18,22,19,0.55)] disabled:text-white disabled:backdrop-blur-md">
            {saved ? <Check className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}<span className="max-sm:sr-only">{saved ? t('routeSaved') : t('routeSave')}</span>
          </button>
        )}
        <button onClick={onClose} className="pointer-events-auto grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-white/15 bg-[rgba(18,22,19,0.55)] backdrop-blur-md" aria-label={t('close')}><X className="h-5 w-5" /></button>
      </div>

      {/* left tool rail */}
      {status === 'ready' && (
        <div className="absolute left-4 top-[calc(max(0.9rem,env(safe-area-inset-top))+5rem)] flex flex-col gap-2.5 md:left-8 md:top-1/4">
          <button onClick={() => fit(true)} aria-label={t('routeRecenter')} title={t('routeRecenter')} className="grid h-12 w-12 place-items-center rounded-2xl border border-white/15 bg-[rgba(18,22,19,0.62)] backdrop-blur-md"><Crosshair className="h-5 w-5" /></button>
          {railBtn('colors', Spline, t('routeColors'))}
          {railBtn('hazards', TriangleAlert, t('routeHazards'), counts.hazards)}
          {railBtn('water', Droplet, t('routeWater'), counts.water)}
          {railBtn('grid', Grid3x3, t('routeGrid'))}
        </div>
      )}

      {/* legend */}
      {status === 'ready' && show.colors && (
        <div className="absolute bottom-[calc(15.5rem+env(safe-area-inset-bottom))] left-4 right-4 flex flex-wrap justify-center gap-x-3 gap-y-1 rounded-2xl border border-white/15 bg-[rgba(18,22,19,0.5)] px-3 py-1.5 text-[11px] backdrop-blur-md md:hidden">
          {[['easy', 'routeEasy'], ['moderate', 'routeModerate'], ['steep', 'routeSteep'], ['water', 'routeWater']].map(([k, l]) => (
            <span key={k} className="flex items-center gap-1.5"><i className="h-1.5 w-4 rounded-full" style={{ background: COLORS[k] }} />{t(l)}</span>
          ))}
        </div>
      )}
      {status === 'ready' && show.colors && (
        <div className="absolute right-8 top-[calc(max(0.9rem,env(safe-area-inset-top))+5rem)] hidden flex-col gap-1.5 rounded-2xl border border-white/15 bg-[rgba(18,22,19,0.5)] px-3 py-2.5 text-[11px] backdrop-blur-md md:flex">
          {[['easy', 'routeEasy'], ['moderate', 'routeModerate'], ['steep', 'routeSteep'], ['water', 'routeWater']].map(([k, l]) => (
            <span key={k} className="flex items-center gap-2"><i className="h-1.5 w-5 rounded-full" style={{ background: COLORS[k] }} />{t(l)}</span>
          ))}
        </div>
      )}

      {/* panels */}
      {status === 'ready' && a && (
        <>
          <div className="hide-scrollbar absolute inset-x-0 bottom-0 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:hidden">
            {[distancePanel, elevPanel, pointsPanel].map((p, i) => <div key={i} className="h-[13.5rem] w-[84vw] max-w-[24rem] shrink-0 snap-center [&>section]:h-full">{p}</div>)}
          </div>
          <div className="absolute inset-x-8 bottom-8 hidden items-end gap-5 md:flex">
            <div className="h-[13rem] w-[19rem] [&>section]:h-full">{distancePanel}</div>
            <div className="h-[13rem] w-[19rem] [&>section]:h-full">{elevPanel}</div>
            <div className="ml-auto h-[21rem] w-[20rem] [&>section]:h-full">{pointsPanel}</div>
          </div>
        </>
      )}

      {status !== 'ready' && (
        <div className="absolute inset-0 grid place-items-center p-6">
          <div className={`${panel} max-w-xs px-6 py-6 text-center`} role="status">
            {status === 'loading' && <><Loader2 className="mx-auto h-7 w-7 animate-spin" /><p className="mt-3 text-[14px]">{t(spec.kind === 'trail' ? 'routeLoading' : 'routeBuilding')}</p></>}
            {status === 'noTrail' && <><p className="text-[15px] font-semibold">{t('routeNoTrail')}</p><p className="mt-2 text-[12px] text-white/70">{t('routeNoTrailSub')}</p></>}
            {status === 'error' && <><p className="text-[15px] font-semibold">{t('routeOsmError')}</p></>}
            {status !== 'loading' && <button onClick={onClose} className="mt-4 h-11 rounded-full bg-white px-5 text-[14px] font-semibold text-[#0b0f0c]">{t('close')}</button>}
          </div>
        </div>
      )}
    </div>
  );
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
