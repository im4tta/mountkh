// Route analysis for the 3D trail view: resampling, grade classes, up/down/flat split,
// climb histogram and steep sections. Pure functions; elevations come from the caller.
import { haversine } from './utils';
import { smooth } from './hiking';

/** Evenly spaced points every `step` metres, keeping elevation where the source has it. */
export function resample(points, step = 25) {
  if (!points || points.length < 2) return (points || []).map((p) => ({ ...p, d: 0 }));
  const out = [{ lat: points[0].lat, lon: points[0].lon, alt: num(points[0].alt), d: 0 }];
  let carry = 0, total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const len = haversine(a.lat, a.lon, b.lat, b.lon);
    if (!len) continue;
    let pos = step - carry;
    while (pos <= len) {
      const f = pos / len;
      const aa = num(a.alt), ba = num(b.alt);
      out.push({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, alt: aa != null && ba != null ? aa + (ba - aa) * f : null, d: total + pos });
      pos += step;
    }
    carry = len - (pos - step);
    total += len;
  }
  const last = points[points.length - 1];
  if (total - out[out.length - 1].d > step * 0.3) out.push({ lat: last.lat, lon: last.lon, alt: num(last.alt), d: total });
  return out;
}
const num = (v) => (Number.isFinite(v) ? v : null);

/** Grade (rise/run) at each point over a window of about `win` metres. */
function grades(pts, win) {
  return pts.map((p, i) => {
    let j = i, k = i;
    while (j > 0 && p.d - pts[j].d < win / 2) j--;
    while (k < pts.length - 1 && pts[k].d - p.d < win / 2) k++;
    const run = pts[k].d - pts[j].d;
    return run > 0 && pts[k].alt != null && pts[j].alt != null ? (pts[k].alt - pts[j].alt) / run : 0;
  });
}

export const GRADE_CLASS = (g) => (Math.abs(g) < 0.08 ? 'easy' : Math.abs(g) < 0.18 ? 'moderate' : 'steep');

/**
 * analyzeRoute(points with alt) ->
 *  { points, distance, gain, loss, maxAlt, minAlt, split:{up,down,flat}, segments:[{i0,i1,cls}],
 *    bins:[{km, gain}], binKm, steep:[{i, d, alt, grade}] }
 */
export function analyzeRoute(input) {
  const pts = input.map((p) => ({ ...p }));
  const alts = smooth(pts.map((p) => p.alt), 2);
  pts.forEach((p, i) => { p.alt = num(alts[i]); });
  const n = pts.length;
  const distance = n ? pts[n - 1].d : 0;

  let gain = 0, loss = 0, maxAlt = -Infinity, minAlt = Infinity;
  for (let i = 1; i < n; i++) {
    const a = pts[i - 1].alt, b = pts[i].alt;
    if (a == null || b == null) continue;
    if (b > a) gain += b - a; else loss += a - b;
  }
  for (const p of pts) if (p.alt != null) { maxAlt = Math.max(maxAlt, p.alt); minAlt = Math.min(minAlt, p.alt); }

  // up / down / flat by 100 m grade
  const g100 = grades(pts, 100);
  const split = { up: 0, down: 0, flat: 0 };
  for (let i = 1; i < n; i++) {
    const len = pts[i].d - pts[i - 1].d, g = (g100[i] + g100[i - 1]) / 2;
    if (g > 0.04) split.up += len; else if (g < -0.04) split.down += len; else split.flat += len;
  }

  // colour classes by 60 m grade, merged into runs (short blips absorbed)
  const g60 = grades(pts, 60);
  const segments = [];
  for (let i = 0; i < n - 1; i++) {
    const cls = GRADE_CLASS((g60[i] + g60[i + 1]) / 2);
    const last = segments[segments.length - 1];
    if (last && last.cls === cls) last.i1 = i + 1; else segments.push({ i0: i, i1: i + 1, cls });
  }
  for (let k = 1; k < segments.length - 1; k++) {
    const s = segments[k];
    if (pts[s.i1].d - pts[s.i0].d < 60) s.cls = segments[k - 1].cls;
  }
  const merged = [];
  for (const s of segments) {
    const last = merged[merged.length - 1];
    if (last && last.cls === s.cls) last.i1 = s.i1; else merged.push({ ...s });
  }

  // climb histogram in 6–8 bins of a round size
  const binKm = [0.5, 1, 2, 4, 5, 10].find((b) => distance / 1000 / b <= 8) || 20;
  const bins = Array.from({ length: Math.max(1, Math.ceil(distance / 1000 / binKm)) }, (_, k) => ({ km: (k + 1) * binKm, gain: 0 }));
  for (let i = 1; i < n; i++) {
    const a = pts[i - 1].alt, b = pts[i].alt;
    if (a == null || b == null || b <= a) continue;
    bins[Math.min(bins.length - 1, Math.floor(pts[i].d / 1000 / binKm))].gain += b - a;
  }

  // steep sections: >= 25 % over 60 m for at least 100 m; one point per section at its steepest
  const steep = [];
  let run = null;
  for (let i = 0; i < n; i++) {
    const g = Math.abs(g60[i]);
    if (g >= 0.25) {
      if (!run) run = { start: i, best: i };
      if (g > Math.abs(g60[run.best])) run.best = i;
    } else if (run) {
      if (pts[i - 1].d - pts[run.start].d >= 100) steep.push(run.best);
      run = null;
    }
  }
  if (run && pts[n - 1].d - pts[run.start].d >= 100) steep.push(run.best);

  return {
    points: pts, distance, gain, loss,
    maxAlt: Number.isFinite(maxAlt) ? maxAlt : null, minAlt: Number.isFinite(minAlt) ? minAlt : null,
    split, segments: merged, bins, binKm,
    steep: steep.map((i) => ({ i, d: pts[i].d, alt: pts[i].alt, grade: g60[i] })),
  };
}

/**
 * Exposed ridges: stretches where the ground falls away on both sides of the route.
 * sample(lat, lon) -> Promise<elevation>. Checks every ~150 m, 70 m to each side.
 */
export async function detectRidges(points, sample, { every = 150, side = 70, drop = 22 } = {}) {
  const hits = [];
  let next = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    if (p.d < next || p.alt == null) continue;
    next = p.d + every;
    const a = points[i - 1], b = points[i + 1];
    const kx = Math.cos((p.lat * Math.PI) / 180);
    const dx = (b.lon - a.lon) * kx, dy = b.lat - a.lat;
    const len = Math.hypot(dx, dy) || 1;
    const off = side / 111320; // degrees latitude
    const nx = -dy / len, ny = dx / len;
    const [l, r] = await Promise.all([
      sample(p.lat + ny * off, p.lon + (nx * off) / kx).catch(() => null),
      sample(p.lat - ny * off, p.lon - (nx * off) / kx).catch(() => null),
    ]);
    if (l != null && r != null && p.alt - l >= drop && p.alt - r >= drop) hits.push(i);
  }
  // group neighbours, keep the highest point of each group
  const out = [];
  for (const i of hits) {
    const last = out[out.length - 1];
    if (last && points[i].d - points[last.end].d <= every * 1.6) { last.end = i; if (points[i].alt > points[last.i].alt) last.i = i; } else out.push({ i, end: i });
  }
  return out.map(({ i }) => ({ i, d: points[i].d, alt: points[i].alt }));
}
