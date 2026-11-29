// Pure hiking maths: bearings, time/difficulty estimates, GPS track filtering, ascent and GPX export.
import { haversine } from './utils';

const D2R = Math.PI / 180;

export function bearingDeg(lat1, lon1, lat2, lon2) {
  const y = Math.sin((lon2 - lon1) * D2R) * Math.cos(lat2 * D2R);
  const x = Math.cos(lat1 * D2R) * Math.sin(lat2 * D2R) - Math.sin(lat1 * D2R) * Math.cos(lat2 * D2R) * Math.cos((lon2 - lon1) * D2R);
  return ((Math.atan2(y, x) / D2R) + 360) % 360;
}

export const compassDir = (deg) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round((((deg % 360) + 360) % 360) / 45) % 8];

/** "1h 24m", "24 min" */
export function formatDuration(sec) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (h >= 1) return `${h}h ${String(m === 60 ? 0 : m).padStart(2, '0')}m`;
  return `${Math.max(1, m)} min`;
}

/** "1:24:07" live clock */
export function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function formatKm(m) {
  if (!Number.isFinite(m)) return '—';
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`;
}

/** Naismith's rule: 5 km/h plus 1 hour per 600 m of ascent. Returns hours. */
/** Hikes shorter than this are not worth saving. */
export const MIN_SAVE_M = 20;

export const naismith = (distanceM, ascentM) => distanceM / 5000 + ascentM / 600;

export function difficulty(hours, ascentM) {
  const score = hours + ascentM / 900;
  if (score < 2) return { key: 'easy', score };
  if (score < 4.5) return { key: 'moderate', score };
  if (score < 8) return { key: 'hard', score };
  return { key: 'expert', score };
}

/** Total gain/loss with a hysteresis threshold so GPS/DEM noise does not inflate ascent. */
export function ascentDescent(elevs, threshold = 3) {
  const vals = elevs.filter((v) => Number.isFinite(v));
  if (vals.length < 2) return { gain: 0, loss: 0 };
  let gain = 0, loss = 0, ref = vals[0];
  for (let i = 1; i < vals.length; i++) {
    const d = vals[i] - ref;
    if (d >= threshold) { gain += d; ref = vals[i]; }
    else if (d <= -threshold) { loss += -d; ref = vals[i]; }
  }
  return { gain, loss };
}

export function smooth(values, radius = 2) {
  return values.map((_, i) => {
    let s = 0, n = 0;
    for (let k = Math.max(0, i - radius); k <= Math.min(values.length - 1, i + radius); k++) {
      if (Number.isFinite(values[k])) { s += values[k]; n++; }
    }
    return n ? s / n : values[i];
  });
}

/**
 * Accepts or rejects raw GPS fixes and accumulates the track.
 * Rejects poor accuracy, standing-still jitter and impossible jumps.
 */
export function createTrack({ minMove = 7, maxAccuracy = 40, maxSpeed = 12, smoothing = 0.45 } = {}) {
  const points = []; // { lat, lon, alt, t } (position is low-pass filtered: raw GPS wobbles and inflates distance)
  let distance = 0;
  let filt = null; // running smoothed position

  return {
    points,
    get distance() { return distance; },
    add({ lat, lon, alt = null, acc = 0, t = Date.now() }) {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
      if (acc > maxAccuracy) return false;
      // Smooth harder when the fix is less accurate
      const k = Math.min(1, smoothing * (acc > 15 ? 0.7 : 1));
      filt = filt ? { lat: filt.lat + (lat - filt.lat) * k, lon: filt.lon + (lon - filt.lon) * k } : { lat, lon };
      const last = points[points.length - 1];
      if (last) {
        const d = haversine(last.lat, last.lon, filt.lat, filt.lon);
        const dt = (t - last.t) / 1000;
        if (d < Math.max(minMove, acc * 0.6)) return false;
        if (dt > 0 && d / dt > maxSpeed) return false;
        distance += d;
      }
      points.push({ lat: filt.lat, lon: filt.lon, alt, t });
      return true;
    },
    ascent(altFn) {
      const alts = points.map((p) => (altFn ? altFn(p) : p.alt));
      return ascentDescent(smooth(alts, 2));
    },
    restore(saved, dist) { points.length = 0; points.push(...saved); distance = dist; filt = saved.length ? { lat: saved[saved.length - 1].lat, lon: saved[saved.length - 1].lon } : null; },
  };
}

export function trackDistance(points) {
  let d = 0;
  for (let i = 1; i < points.length; i++) d += haversine(points[i - 1].lat, points[i - 1].lon, points[i].lat, points[i].lon);
  return d;
}

/** Thin a long track for storage while keeping its shape. */
export function simplify(points, maxPoints = 1500) {
  if (points.length <= maxPoints) return points;
  const step = points.length / maxPoints;
  const out = [];
  for (let i = 0; i < maxPoints; i++) out.push(points[Math.floor(i * step)]);
  out[out.length - 1] = points[points.length - 1];
  return out;
}

const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

export function toGpx(name, points) {
  const trkpts = points.map((p) => `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">${Number.isFinite(p.alt) ? `<ele>${p.alt.toFixed(1)}</ele>` : ''}<time>${new Date(p.t).toISOString()}</time></trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="MountKH" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${esc(name)}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>
`;
}

/** Elevation profile of a recorded track: [{ d (m along track), elev }]. */
export function trackProfile(points, samples = 80) {
  if (!points || points.length < 2) return [];
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + haversine(points[i - 1].lat, points[i - 1].lon, points[i].lat, points[i].lon));
  const alts = smooth(points.map((p) => (Number.isFinite(p.alt) ? p.alt : null)), 2);
  const out = [];
  const step = Math.max(1, Math.ceil(points.length / samples));
  for (let i = 0; i < points.length; i += step) out.push({ d: cum[i], elev: alts[i] });
  const last = points.length - 1;
  if ((points.length - 1) % step) out.push({ d: cum[last], elev: alts[last] });
  return out;
}

/** Peaks within `radius` metres of any track point. */
export function peaksPassed(points, mountains, radius = 60) {
  if (!points?.length) return [];
  let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
  for (const p of points) { if (p.lat < minLat) minLat = p.lat; if (p.lat > maxLat) maxLat = p.lat; if (p.lon < minLon) minLon = p.lon; if (p.lon > maxLon) maxLon = p.lon; }
  const pad = 0.002; // ~220 m
  const hit = [];
  for (const m of mountains) {
    if (m.lat < minLat - pad || m.lat > maxLat + pad || m.lon < minLon - pad || m.lon > maxLon + pad) continue;
    if (points.some((p) => haversine(p.lat, p.lon, m.lat, m.lon) <= radius)) hit.push(m);
  }
  return hit;
}
