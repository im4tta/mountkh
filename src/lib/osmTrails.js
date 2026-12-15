// Real trails, springs and streams from OpenStreetMap (Overpass API), and routing to a summit.
// Data © OpenStreetMap contributors, ODbL.
import { haversine } from './utils';

export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const TRAIL = /^(path|footway|track|steps|bridleway)$/;
const ROAD = /^(unclassified|residential|service|tertiary|secondary|living_street)$/;

export function overpassQuery(lat, lon, radius) {
  const a = `(around:${Math.round(radius)},${lat.toFixed(5)},${lon.toFixed(5)})`;
  return `[out:json][timeout:25];(
way["highway"~"^(path|footway|track|steps|bridleway|unclassified|residential|service|tertiary|secondary|living_street)$"]${a};
way["waterway"~"^(stream|river|canal|drain)$"]${a};
node["natural"="spring"]${a};node["amenity"="drinking_water"]${a};node["man_made"="water_well"]${a};
);out body;>;out skel qt;`;
}

const memo = new Map();
/** Fetch the area around a point, trying each public Overpass server in turn. */
export async function fetchOsmArea(lat, lon, radius = 6000, signal) {
  const key = `${lat.toFixed(3)},${lon.toFixed(3)},${Math.round(radius / 500)}`;
  if (memo.has(key)) return memo.get(key);
  let lastErr;
  for (const url of OVERPASS_ENDPOINTS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    const onAbort = () => ctrl.abort();
    signal?.addEventListener('abort', onAbort);
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: overpassQuery(lat, lon, radius) }), signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json(); // servers in trouble answer with an HTML error page
      const area = parseOverpass(json);
      memo.set(key, area);
      return area;
    } catch (e) {
      if (signal?.aborted) throw e;
      lastErr = e;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  throw lastErr || new Error('Overpass unavailable');
}

export function parseOverpass(json) {
  const nodes = new Map();
  const ways = [];
  for (const e of json.elements || []) {
    if (e.type === 'node') {
      const prev = nodes.get(e.id);
      nodes.set(e.id, { id: e.id, lat: e.lat, lon: e.lon, tags: e.tags || prev?.tags || null });
    } else if (e.type === 'way') ways.push({ id: e.id, nodes: e.nodes || [], tags: e.tags || {} });
  }
  return { nodes, ways };
}

/** Walkable graph: adjacency of node id -> [{to, w}], plus which nodes are on trails and on roads. */
export function buildGraph({ nodes, ways }) {
  const adj = new Map();
  const onTrail = new Set(), onRoad = new Set();
  const link = (a, b, w) => {
    if (!adj.has(a)) adj.set(a, []);
    adj.get(a).push({ to: b, w });
  };
  for (const w of ways) {
    const hw = w.tags.highway;
    if (!hw) continue;
    const trail = TRAIL.test(hw), road = ROAD.test(hw);
    if (!trail && !road) continue;
    for (let i = 0; i < w.nodes.length; i++) {
      const id = w.nodes[i];
      (trail ? onTrail : onRoad).add(id);
      if (!i) continue;
      const a = nodes.get(w.nodes[i - 1]), b = nodes.get(id);
      if (!a || !b) continue;
      const d = haversine(a.lat, a.lon, b.lat, b.lon);
      link(a.id, b.id, d); link(b.id, a.id, d);
    }
  }
  return { adj, onTrail, onRoad };
}

/** Dijkstra from one node; returns dist and prev maps (binary heap). */
export function shortestPaths(adj, src, maxDist = Infinity) {
  const dist = new Map([[src, 0]]), prev = new Map();
  const heap = [[0, src]];
  const push = (x) => { heap.push(x); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } }
    return top;
  };
  while (heap.length) {
    const [d, u] = pop();
    if (d > (dist.get(u) ?? Infinity) || d > maxDist) continue;
    for (const { to, w } of adj.get(u) || []) {
      const nd = d + w;
      if (nd < (dist.get(to) ?? Infinity)) { dist.set(to, nd); prev.set(to, u); push([nd, to]); }
    }
  }
  return { dist, prev };
}

/**
 * Best mapped route from a trailhead up to the summit.
 * elevationOf(lat, lon) -> Promise<number|null> picks the trailhead with the most climb for its length.
 * Returns { coords:[{lat,lon}], trailheadId, trailShare } or { reason: 'noTrail' }.
 */
export async function findSummitTrail(area, peak, elevationAt, { snap = 500, maxLen = 14000 } = {}) {
  const { nodes } = area;
  const { adj, onTrail, onRoad } = buildGraph(area);
  let summit = null, best = snap;
  for (const id of adj.keys()) {
    const n = nodes.get(id);
    const d = haversine(n.lat, n.lon, peak.lat, peak.lon);
    if (d < best) { best = d; summit = id; }
  }
  if (summit == null) return { reason: 'noTrail' };
  const { dist, prev } = shortestPaths(adj, summit, maxLen);

  // candidate trailheads: where a trail meets a road; else dead ends and junctions of the network
  let cands = [...dist.keys()].filter((id) => onTrail.has(id) && onRoad.has(id) && dist.get(id) >= 800);
  if (!cands.length) cands = [...dist.keys()].filter((id) => dist.get(id) >= 800 && (adj.get(id)?.length === 1 || adj.get(id)?.length >= 3));
  if (!cands.length) return { reason: 'noTrail' };
  // spread the elevation lookups: at most 40, evenly over distance
  cands.sort((a, b) => dist.get(a) - dist.get(b));
  if (cands.length > 40) cands = cands.filter((_, i) => i % Math.ceil(cands.length / 40) === 0);
  const sn = nodes.get(summit);
  const top = (await elevationAt(sn.lat, sn.lon).catch(() => null)) ?? peak.elev ?? 0;
  const scored = await Promise.all(cands.map(async (id) => {
    const n = nodes.get(id);
    const e = await elevationAt(n.lat, n.lon).catch(() => null);
    const climb = e == null ? 0 : top - e;
    return { id, score: climb - 0.03 * dist.get(id), climb };
  }));
  scored.sort((a, b) => b.score - a.score);
  const head = scored[0];
  if (!head || head.climb < 30) return { reason: 'noTrail' };

  const ids = [];
  for (let u = head.id; u != null; u = prev.get(u)) { ids.push(u); if (u === summit) break; }
  const coords = ids.map((id) => ({ lat: nodes.get(id).lat, lon: nodes.get(id).lon }));
  // finish exactly at the listed summit if the network stops short of it
  if (best > 25) coords.push({ lat: peak.lat, lon: peak.lon });
  const trailShare = ids.filter((id) => onTrail.has(id)).length / ids.length;
  return { coords, trailheadId: head.id, trailShare };
}

/** Springs, wells and drinking water within `radius` m of the route: [{kind:'water', i}]. */
export function waterAlong(area, points, radius = 150) {
  const out = [];
  for (const n of area.nodes.values()) {
    const t = n.tags;
    if (!t || !(t.natural === 'spring' || t.amenity === 'drinking_water' || t.man_made === 'water_well')) continue;
    let bi = -1, bd = radius;
    for (let i = 0; i < points.length; i += 2) {
      const d = haversine(n.lat, n.lon, points[i].lat, points[i].lon);
      if (d < bd) { bd = d; bi = i; }
    }
    if (bi >= 0) out.push({ kind: 'water', i: bi, name: t.name || null });
  }
  return dedupe(out, points, 200);
}

/** Where the route crosses a mapped stream or river: [{kind:'river', i}]. */
export function riverCrossings(area, points) {
  const segs = [];
  for (const w of area.ways) {
    if (!w.tags.waterway) continue;
    for (let i = 1; i < w.nodes.length; i++) {
      const a = area.nodes.get(w.nodes[i - 1]), b = area.nodes.get(w.nodes[i]);
      if (a && b) segs.push([a, b, w.tags.name || null]);
    }
  }
  const out = [];
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1], q = points[i];
    for (const [a, b, name] of segs) {
      if (Math.max(a.lon, b.lon) < Math.min(p.lon, q.lon) || Math.min(a.lon, b.lon) > Math.max(p.lon, q.lon)) continue;
      if (Math.max(a.lat, b.lat) < Math.min(p.lat, q.lat) || Math.min(a.lat, b.lat) > Math.max(p.lat, q.lat)) continue;
      if (intersects(p, q, a, b)) { out.push({ kind: 'river', i, name }); break; }
    }
  }
  return dedupe(out, points, 150);
}

function intersects(p, q, a, b) {
  const o = (x, y, z) => Math.sign((y.lon - x.lon) * (z.lat - x.lat) - (y.lat - x.lat) * (z.lon - x.lon));
  return o(p, q, a) !== o(p, q, b) && o(a, b, p) !== o(a, b, q);
}

function dedupe(list, points, gap) {
  list.sort((a, b) => a.i - b.i);
  const out = [];
  for (const w of list) {
    const last = out[out.length - 1];
    if (last && points[w.i].d - points[last.i].d < gap) continue;
    out.push(w);
  }
  return out;
}
