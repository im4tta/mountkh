import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { X, Crosshair, Spline, TriangleAlert, Droplet, MapPin, Loader2, Grid3x3, Check, Bookmark, Play, Pause } from 'lucide-react';
import { TERRAIN_STYLE, SKY, EXAGGERATION } from '../lib/terrainStyle';
import { resample, analyzeRoute, detectRidges } from '../lib/routeAnalysis';
import { fetchOsmArea, findSummitTrail, waterAlong, riverCrossings } from '../lib/osmTrails';
import { terrariumElevation } from '../lib/elevation';
import { haversine } from '../lib/utils';
import { bearingDeg } from '../lib/hiking';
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
const REDUCED = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const easeOut = (x) => 1 - (1 - x) ** 3;
const turn = (from, to) => ((((to - from) % 360) + 540) % 360) - 180; // shortest signed angle in degrees
const camOf = (map) => { const c = map.getCenter(); return { center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() }; };

/** Position on the resampled route at distance d metres, interpolated between points. */
function posAt(P, d) {
  const n = P.length;
  if (d <= 0 || n < 2) return P[0];
  if (d >= P[n - 1].d) return P[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m].d <= d) lo = m; else hi = m; }
  const a = P[lo], b = P[hi], f = (d - a.d) / (b.d - a.d || 1);
  const alt = a.alt != null && b.alt != null ? a.alt + (b.alt - a.alt) * f : (a.alt ?? b.alt);
  return { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, alt, d };
}

const CLEAR = 'rgba(0,0,0,0)';
const PLAIN = '#f3f1ea';
/** line-gradient for the stretch travelled so far (0..p): steepness colours, a bright tip, nothing after. */
function progressGradient(runs, p, colored, tip) {
  if (p <= 0.0005 || !runs.length) return ['step', ['line-progress'], CLEAR, 0.5, CLEAR];
  const expr = ['step', ['line-progress'], colored ? runs[0].color : PLAIN];
  let last = 0;
  if (colored) {
    for (const r of runs.slice(1)) {
      if (r.f >= p - tip) break;
      if (r.f > last + 1e-6) { expr.push(r.f, r.color); last = r.f; }
    }
  }
  if (p < 0.9995) {
    if (p - tip > last + 1e-6) expr.push(p - tip, '#ffffff');
    expr.push(Math.max(p, last + 2e-6), CLEAR);
  } else expr.push(2, CLEAR);
  return expr;
}
const casingGradient = (p) => (p <= 0.0005 ? ['step', ['line-progress'], CLEAR, 0.5, CLEAR] : ['step', ['line-progress'], 'rgba(11,15,12,0.55)', Math.min(p, 1.5), CLEAR]);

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
  const [fly, setFly] = useState(null); // null | { playing, speed }
  const [hud, setHud] = useState({ d: 0 });
  const loadedRef = useRef(false);
  const modeRef = useRef('static'); // static | intro | fly — how the route line is drawn
  const introRaf = useRef(0);
  const eng = useRef({ raf: 0 }); // flyover engine state, mutated per frame
  const geoRef = useRef({ P: [], D: 0, runs: [] });
  const showRef = useRef(show);
  const userMoveRef = useRef(null);
  const clipRef = useRef(null);
  const headRef = useRef(null);
  const dotRef = useRef(null);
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
      try { map.setSky(SKY.day); } catch { /* older styles */ }
      loadedRef.current = true;
    });
    // a drag, pinch or wheel during the flyover pauses it and hands the camera back
    const onUser = (ev) => { if (ev.originalEvent) userMoveRef.current?.(); };
    ['dragstart', 'rotatestart', 'pitchstart', 'zoomstart'].forEach((n) => map.on(n, onUser));
    const engine = eng.current;
    return () => {
      cancelAnimationFrame(engine.raf); cancelAnimationFrame(introRaf.current);
      engine.marker?.remove();
      markersRef.current.forEach((mk) => mk.remove()); map.remove(); mapRef.current = null;
    };
  }, []);

  const bounds = useMemo(() => {
    if (!data) return null;
    const P = data.analysis.points;
    const lons = P.map((p) => p.lon), lats = P.map((p) => p.lat);
    return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
  }, [data]);

  // colour runs along the route: steepness class, or water near a spring
  const runs = useMemo(() => {
    if (!data) return [];
    const P = data.analysis.points, D = data.analysis.distance || 1;
    const waterIdx = new Set();
    for (const w of points) if (w.kind === 'water') P.forEach((p, k) => { if (Math.abs(p.d - w.d) <= 120) waterIdx.add(k); });
    const out = [];
    for (const s of data.analysis.segments) {
      let k = s.i0;
      while (k < s.i1) {
        const wet = waterIdx.has(k);
        let e = k + 1;
        while (e < s.i1 && waterIdx.has(e) === wet) e++;
        out.push({ k, e, f: P[k].d / D, color: wet ? COLORS.water : COLORS[s.cls] });
        k = e;
      }
    }
    return out;
  }, [data, points]);

  useEffect(() => {
    geoRef.current = { P: data?.analysis.points || [], D: data?.analysis.distance || 0, runs };
    showRef.current = show;
  }, [data, runs, show]);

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
      const line = { type: 'FeatureCollection', features: runs.map((r) => ({ type: 'Feature', properties: { color: r.color }, geometry: { type: 'LineString', coordinates: P.slice(r.k, r.e + 1).map((p) => [p.lon, p.lat]) } })) };
      const plain = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: P.map((p) => [p.lon, p.lat]) } };
      if (map.getSource('route')) {
        map.getSource('route').setData(line); map.getSource('route-plain').setData(plain); map.getSource('route-anim').setData(plain);
        return;
      }
      const round = { 'line-cap': 'round', 'line-join': 'round' };
      map.addSource('grid', { type: 'geojson', data: gridLines(bounds) });
      map.addLayer({ id: 'grid', type: 'line', source: 'grid', paint: { 'line-color': '#ffffff', 'line-opacity': 0.16, 'line-width': 1 } });
      map.addSource('route-plain', { type: 'geojson', data: plain });
      map.addSource('route', { type: 'geojson', data: line });
      map.addSource('route-anim', { type: 'geojson', data: plain, lineMetrics: true });
      map.addLayer({ id: 'route-casing', type: 'line', source: 'route-plain', layout: round, paint: { 'line-color': '#0b0f0c', 'line-opacity': 0.55, 'line-width': 9 } });
      map.addLayer({ id: 'route-plain', type: 'line', source: 'route-plain', layout: { ...round, visibility: 'none' }, paint: { 'line-color': PLAIN, 'line-width': 4.5 } });
      map.addLayer({ id: 'route', type: 'line', source: 'route', layout: round, paint: { 'line-color': ['get', 'color'], 'line-width': 4.5 } });
      map.addLayer({ id: 'route-anim-casing', type: 'line', source: 'route-anim', layout: { ...round, visibility: 'none' }, paint: { 'line-width': 9, 'line-gradient': casingGradient(0) } });
      map.addLayer({ id: 'route-anim', type: 'line', source: 'route-anim', layout: { ...round, visibility: 'none' }, paint: { 'line-width': 5, 'line-gradient': progressGradient([], 0, true, 0) } });
      if (REDUCED || P.length < 3) { fit(false); lineMode('static'); } else runIntro();
    };
    if (loadedRef.current) apply(); else map.once('load', apply);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, runs]);

  /** Switch how the route line is drawn: whole (static), drawing itself (intro) or travelled-so-far (fly). */
  const lineMode = (mode, p = 1) => {
    const map = mapRef.current;
    if (!map?.getLayer('route-anim')) return;
    modeRef.current = mode;
    const vis = (id, on) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    const colored = showRef.current.colors;
    if (mode === 'static') {
      vis('route', colored); vis('route-plain', !colored); vis('route-casing', true);
      map.setPaintProperty('route-plain', 'line-opacity', 1);
      vis('route-anim', false); vis('route-anim-casing', false);
      return;
    }
    vis('route', false);
    vis('route-casing', mode === 'fly'); vis('route-plain', mode === 'fly');
    map.setPaintProperty('route-plain', 'line-opacity', 0.42); // the stretch still ahead, dimmed
    vis('route-anim-casing', mode === 'intro'); vis('route-anim', true);
    setProgress(p);
  };
  const setProgress = (p) => {
    const map = mapRef.current;
    const { runs: rs, D } = geoRef.current;
    if (!map?.getLayer('route-anim')) return;
    map.setPaintProperty('route-anim', 'line-gradient', progressGradient(rs, p, showRef.current.colors, Math.min(0.012, 70 / (D || 1))));
    if (modeRef.current === 'intro') map.setPaintProperty('route-anim-casing', 'line-gradient', casingGradient(p));
  };

  /** Opening shot: the camera settles from a high, turned view while the route draws itself start to finish. */
  const runIntro = () => {
    const map = mapRef.current;
    fit(false);
    const end = camOf(map);
    map.jumpTo({ center: end.center, zoom: end.zoom - 1.25, pitch: 22, bearing: end.bearing - 55 });
    lineMode('intro', 0);
    let started = false;
    const go = () => {
      if (started || modeRef.current !== 'intro' || !mapRef.current) return;
      started = true;
      map.easeTo({ ...end, duration: 3400, easing: easeInOut, essential: true });
      const t0 = performance.now();
      const step = (now) => {
        if (modeRef.current !== 'intro') return;
        const x = clamp((now - t0 - 450) / 2700, 0, 1);
        setProgress(easeInOut(x));
        if (x < 1) introRaf.current = requestAnimationFrame(step); else lineMode('static');
      };
      introRaf.current = requestAnimationFrame(step);
    };
    // start once the terrain for the opening view has loaded, or after a short wait
    map.once('idle', go);
    setTimeout(go, 2200);
  };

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
    showRef.current = show;
    if (modeRef.current === 'static') lineMode('static');
    map.setLayoutProperty('grid', 'visibility', show.grid ? 'visible' : 'none');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, data]);

  const flyTo = (w) => mapRef.current?.flyTo({ center: [w.lon, w.lat], zoom: 15.2, pitch: 64, duration: 1300, essential: true });

  // ---- flyover: the camera follows a hiker along the route ----
  const FLY_ZOOM = MOBILE ? 14.9 : 15.2, FLY_PITCH = 61;
  /** Chase camera at distance d: looking along the route ahead, centred a little in front of the hiker. */
  const followCam = (d) => {
    const { P, D } = geoRef.current;
    const lead = clamp(D * 0.012, 25, 110), look = clamp(D * 0.045, 120, 520);
    const c = [-60, 0, 60].map((o) => posAt(P, d + lead + o));
    const a = posAt(P, d - look * 0.35), b = posAt(P, d + look);
    const bearing = a === b ? eng.current.b || 0 : bearingDeg(a.lat, a.lon, b.lat, b.lon);
    return { center: [(c[0].lon + c[1].lon + c[2].lon) / 3, (c[0].lat + c[1].lat + c[2].lat) / 3], bearing, zoom: FLY_ZOOM, pitch: FLY_PITCH };
  };

  const kick = () => { const e = eng.current; if (!e.raf) { e.last = 0; e.raf = requestAnimationFrame(tick); } };

  const tick = (now) => {
    const e = eng.current, map = mapRef.current;
    e.raf = 0;
    if (!map || modeRef.current !== 'fly') return;
    const { P, D } = geoRef.current;
    const dt = e.last ? Math.min(0.05, (now - e.last) / 1000) : 0;
    e.last = now;
    if (e.phase === 'approach') {
      // glide from wherever the camera is to the chase position
      const k = easeInOut(clamp((now - e.t0) / e.dur, 0, 1)), f = e.from, to = followCam(e.d);
      e.b = f.bearing + turn(f.bearing, to.bearing) * k;
      map.jumpTo({
        center: [f.center[0] + (to.center[0] - f.center[0]) * k, f.center[1] + (to.center[1] - f.center[1]) * k],
        zoom: f.zoom + (to.zoom - f.zoom) * k, pitch: f.pitch + (to.pitch - f.pitch) * k, bearing: e.b,
      });
      if (k >= 1) e.phase = 'run';
    } else if (e.phase === 'run') {
      if (e.playing) {
        // ease in at the start, slow down into the finish
        e.ramp = Math.min(1, e.ramp + dt / 1.3);
        const tail = clamp((D - e.d) / (e.v * 1.8), 0.2, 1);
        e.d = Math.min(D, e.d + e.v * e.speed * dt * easeOut(e.ramp) * tail);
      }
      const to = followCam(e.d);
      e.b += turn(e.b, to.bearing) * (1 - Math.exp(-dt * 1.6)); // frame-rate independent heading smoothing
      map.jumpTo({ center: to.center, zoom: to.zoom, pitch: to.pitch, bearing: e.b });
      if (e.d >= D && e.playing) { e.phase = REDUCED ? 'done' : 'orbit'; e.t0 = now; }
    } else if (e.phase === 'orbit') {
      // a slow turn around the finish, then back to the whole route
      const x = (now - e.t0) / 1000, end = P[P.length - 1], k = easeInOut(Math.min(1, x / 3.5));
      e.b += 20 * dt * Math.min(1, x / 1.2);
      map.jumpTo({ center: [end.lon, end.lat], bearing: e.b, zoom: FLY_ZOOM - 0.7 * k, pitch: FLY_PITCH - 6 * k });
      if (x > 7.5) e.phase = 'done';
    }
    const here = posAt(P, e.d), fr = D ? e.d / D : 0;
    e.marker?.setLngLat([here.lon, here.lat]);
    if (Math.abs(fr - e.drawn) > 0.0004 || (fr === 1 && e.drawn !== 1)) { setProgress(fr); e.drawn = fr; }
    clipRef.current?.setAttribute('width', String(fr * 1000));
    if (headRef.current) headRef.current.style.left = `${fr * 100}%`;
    if (dotRef.current) dotRef.current.style.top = `${profileY(here.alt)}%`;
    if (now - e.hudAt > 100 || e.phase === 'done') { e.hudAt = now; setHud({ d: e.d }); }
    if (e.phase === 'done') { endFly(); return; }
    if (e.playing || e.phase === 'approach' || e.need) { e.need = false; e.raf = requestAnimationFrame(tick); }
  };

  const startFly = () => {
    const map = mapRef.current, { P, D } = geoRef.current;
    if (!map || P.length < 3) return;
    cancelAnimationFrame(introRaf.current);
    map.stop();
    const el = document.createElement('div');
    el.className = 'fly-hiker';
    el.innerHTML = '<b></b><i></i>';
    const e = eng.current;
    e.marker?.remove();
    Object.assign(e, {
      d: 0, drawn: -1, playing: true, speed: 1, ramp: 0, phase: 'approach', from: camOf(map), t0: performance.now(), dur: REDUCED ? 300 : 2000,
      b: map.getBearing(), v: clamp(D / 42, 35, 420), hudAt: 0, need: false,
      marker: new maplibregl.Marker({ element: el, anchor: 'center', opacityWhenCovered: '1' }).setLngLat([P[0].lon, P[0].lat]).addTo(map),
    });
    lineMode('fly', 0);
    setHud({ d: 0 });
    setFly({ playing: true, speed: 1 });
    kick();
  };

  const endFly = () => {
    const e = eng.current;
    cancelAnimationFrame(e.raf); e.raf = 0;
    e.marker?.remove(); e.marker = null;
    lineMode('static');
    setFly(null);
    fit(true);
  };

  const pauseFly = () => {
    const e = eng.current;
    if (!e.playing) return;
    e.playing = false;
    if (e.phase === 'orbit') e.phase = 'run';
    setFly((f) => f && { ...f, playing: false });
  };
  userMoveRef.current = () => { if (modeRef.current === 'fly') pauseFly(); };

  const playFly = () => {
    const e = eng.current, map = mapRef.current;
    if (!map) return;
    if (e.d >= geoRef.current.D - 1) { e.d = 0; e.drawn = -1; }
    Object.assign(e, { playing: true, ramp: 0, phase: 'approach', from: camOf(map), t0: performance.now(), dur: 700 });
    setFly((f) => f && { ...f, playing: true });
    kick();
  };

  const seekFly = (d) => {
    const e = eng.current;
    e.d = clamp(d, 0, geoRef.current.D);
    if (e.phase !== 'run') e.phase = 'run';
    e.b = followCam(e.d).bearing; // a seek jumps straight there, like scrubbing a video
    e.ramp = 0; e.need = true;
    kick();
  };

  const cycleSpeed = () => {
    const e = eng.current;
    e.speed = e.speed === 1 ? 2 : e.speed === 2 ? 4 : 1;
    setFly((f) => f && { ...f, speed: e.speed });
  };

  // keyboard: space plays or pauses, Escape ends the flyover
  useEffect(() => {
    if (!fly) return;
    const onKey = (ev) => {
      if (ev.key === 'Escape') { ev.stopPropagation(); endFly(); }
      else if (ev.key === ' ' && !/^(BUTTON|INPUT|TEXTAREA)$/.test(ev.target.tagName) && ev.target.getAttribute?.('role') !== 'slider') {
        ev.preventDefault();
        if (eng.current.playing) pauseFly(); else playFly();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!fly]);

  // elevation profile for the flyover timeline (SVG viewBox 1000 x 100)
  const profile = useMemo(() => {
    if (!data) return null;
    const P = data.analysis.points, D = data.analysis.distance || 1, N = 140;
    const alts = Array.from({ length: N }, (_, i) => posAt(P, (i / (N - 1)) * D).alt ?? 0);
    const min = Math.min(...alts), max = Math.max(...alts), span = Math.max(30, max - min);
    const y = (v) => 10 + (1 - ((v ?? min) - min) / span) * 84;
    const pts = alts.map((v, i) => `${((i / (N - 1)) * 1000).toFixed(1)},${y(v).toFixed(1)}`);
    return { line: `M${pts.join('L')}`, area: `M0,100L${pts.join('L')}L1000,100Z`, y };
  }, [data]);
  const profileY = (alt) => (profile ? profile.y(alt) : 50);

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

  const canFly = status === 'ready' && a && a.points.length >= 3 && a.distance >= 100;
  const flyBtn = 'pointer-events-auto h-12 shrink-0 items-center gap-2 rounded-2xl bg-[#3fbf74] px-4 text-[14px] font-semibold text-[#0b0f0c] shadow-[0_10px_24px_rgba(0,0,0,0.35)] active:scale-[0.97] transition-transform flex';
  const here = fly && a ? posAt(a.points, hud.d) : null;
  const grade = here ? Math.round(((posAt(a.points, hud.d + 40).alt ?? 0) - (posAt(a.points, hud.d - 40).alt ?? 0)) / 0.8) : 0;
  const scrubAt = (ev) => { const r = ev.currentTarget.getBoundingClientRect(); seekFly(clamp((ev.clientX - r.left) / r.width, 0, 1) * a.distance); };

  const flyHud = here && (
    <div className="fly-hud absolute inset-x-3 bottom-[calc(max(0.5rem,env(safe-area-inset-bottom))+2.1rem)] md:inset-x-auto md:bottom-8 md:left-1/2 md:w-[38rem] md:-translate-x-1/2">
      <section className={`${panel} p-3.5 md:p-4`} aria-label={t('routeFlyover')}>
        <div className="flex items-center gap-3">
          <button onClick={() => (fly.playing ? pauseFly() : playFly())} aria-label={fly.playing ? t('flyPause') : t('flyPlay')}
            className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white text-[#0b0f0c] transition-transform active:scale-95">
            {fly.playing ? <Pause className="h-5 w-5 fill-current" /> : <Play className="ml-0.5 h-5 w-5 fill-current" />}
          </button>
          <div className="min-w-0 flex-1" aria-live="off">
            <p className="text-[20px] font-bold leading-none tabular-nums">{km(hud.d)}<span className="text-[13px] font-semibold text-white/60"> / {km(a.distance)} km</span></p>
            <p className="mt-1.5 truncate text-[12px] tabular-nums text-white/75">
              {here.alt != null ? `${formatNumber(Math.round(here.alt), lang)} m` : '—'}
              <span className="mx-1.5 text-white/35">·</span>
              <span style={{ color: Math.abs(grade) >= 18 ? COLORS.steep : Math.abs(grade) >= 8 ? COLORS.moderate : undefined }}>{grade > 0 ? '↗' : grade < 0 ? '↘' : '→'} {Math.abs(grade)}%</span> {t('flyGrade')}
            </p>
          </div>
          <button onClick={cycleSpeed} aria-label={`${t('flySpeed')} ${fly.speed}×`} title={t('flySpeed')}
            className="h-11 min-w-12 rounded-xl border border-white/20 bg-white/5 px-3 text-[14px] font-bold tabular-nums">{fly.speed}×</button>
          <button onClick={endFly} aria-label={t('flyExit')} title={t('flyExit')}
            className="grid h-11 w-11 place-items-center rounded-xl border border-white/20 bg-white/5"><X className="h-5 w-5" /></button>
        </div>
        <div role="slider" tabIndex={0} aria-label={t('flyPosition')} aria-valuemin={0} aria-valuemax={Math.round(a.distance)} aria-valuenow={Math.round(hud.d)} aria-valuetext={`${km(hud.d)} km`}
          className="relative mt-3 h-14 cursor-pointer touch-none select-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          onPointerDown={(ev) => { ev.currentTarget.setPointerCapture(ev.pointerId); scrubAt(ev); }}
          onPointerMove={(ev) => { if (ev.currentTarget.hasPointerCapture(ev.pointerId)) scrubAt(ev); }}
          onKeyDown={(ev) => {
            const step = { ArrowRight: 0.02, ArrowUp: 0.02, ArrowLeft: -0.02, ArrowDown: -0.02 }[ev.key];
            if (step) { ev.preventDefault(); seekFly(eng.current.d + step * a.distance); }
            else if (ev.key === 'Home') { ev.preventDefault(); seekFly(0); }
            else if (ev.key === 'End') { ev.preventDefault(); seekFly(a.distance); }
          }}>
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
            <defs>
              <clipPath id="fly-clip"><rect ref={clipRef} x="0" y="0" width="0" height="100" /></clipPath>
              <linearGradient id="fly-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3fbf74" stopOpacity="0.6" /><stop offset="1" stopColor="#3fbf74" stopOpacity="0.04" /></linearGradient>
            </defs>
            <path d={profile.area} fill="rgba(255,255,255,0.08)" />
            <path d={profile.line} fill="none" stroke="rgba(255,255,255,0.32)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            <g clipPath="url(#fly-clip)">
              <path d={profile.area} fill="url(#fly-fill)" />
              <path d={profile.line} fill="none" stroke="#ffffff" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </g>
          </svg>
          {points.filter((w) => KIND[w.kind].tone === 'hazard' || w.kind === 'water').map((w) => (
            <span key={`${w.kind}-${w.i}`} className="pointer-events-none absolute -bottom-1 h-1.5 w-1.5 -translate-x-1/2 rounded-full" style={{ left: `${(w.d / a.distance) * 100}%`, background: w.kind === 'water' ? COLORS.water : COLORS.steep }} />
          ))}
          <div ref={headRef} className="pointer-events-none absolute inset-y-0 left-0 w-0">
            <span className="absolute inset-y-0 left-0 w-px bg-white/55" />
            <span ref={dotRef} className="absolute left-0 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-[#2f9e6a] bg-white shadow-[0_2px_8px_rgba(0,0,0,0.5)]" style={{ top: '50%' }} />
          </div>
        </div>
      </section>
    </div>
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
    <div className={`fixed inset-0 z-[1150] bg-[#0d1410] text-white${fly ? ' is-flying' : ''}`} role="dialog" aria-modal="true" aria-label={`${t('routeTitle')} · ${title}`}>
      <div className="absolute inset-0"><div ref={mapEl} className="h-full w-full" /></div>

      {/* top bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start gap-3 bg-gradient-to-b from-black/45 to-transparent px-4 pb-8 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-8">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white/70">{t('routeTitle')}</p>
          <h2 className="truncate text-[22px] font-bold leading-tight md:text-[28px]">{title}</h2>
        </div>
        {canFly && !fly && <button onClick={startFly} className={flyBtn}><Play className="h-4 w-4 fill-current" />{t('routeFlyover')}</button>}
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
      {status === 'ready' && !fly && (
        <div className="absolute left-4 top-[calc(max(0.9rem,env(safe-area-inset-top))+5rem)] flex flex-col gap-2.5 md:left-8 md:top-1/4">
          <button onClick={() => fit(true)} aria-label={t('routeRecenter')} title={t('routeRecenter')} className="grid h-12 w-12 place-items-center rounded-2xl border border-white/15 bg-[rgba(18,22,19,0.62)] backdrop-blur-md"><Crosshair className="h-5 w-5" /></button>
          {railBtn('colors', Spline, t('routeColors'))}
          {railBtn('hazards', TriangleAlert, t('routeHazards'), counts.hazards)}
          {railBtn('water', Droplet, t('routeWater'), counts.water)}
          {railBtn('grid', Grid3x3, t('routeGrid'))}
        </div>
      )}

      {/* legend */}
      {status === 'ready' && show.colors && !fly && (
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
      {status === 'ready' && a && !fly && (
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

      {fly && a && flyHud}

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
