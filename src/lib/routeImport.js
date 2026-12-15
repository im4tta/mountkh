// Read a route file from the device: GPX, KML, GeoJSON or TCX (Strava, Garmin, AllTrails, Wikiloc,
// Google Earth...). Everything is parsed in the browser; nothing is uploaded anywhere.

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const ROUTE_ACCEPT = '.gpx,.kml,.geojson,.json,.tcx,application/gpx+xml,application/vnd.google-earth.kml+xml,application/geo+json,application/json';
const MAX_POINTS = 20000;

export class RouteImportError extends Error {
  constructor(code) { super(code); this.code = code; }
}

const okLat = (v) => Number.isFinite(v) && v >= -90 && v <= 90;
const okLon = (v) => Number.isFinite(v) && v >= -180 && v <= 180;
const numOrNull = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const timeOrNull = (v) => { const t = v ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null; };
const baseName = (f) => String(f || '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();

/** Read and parse a File. Throws RouteImportError with code tooBig | kmz | unsupported | empty | invalid. */
export async function readRouteFile(file) {
  if (!file) throw new RouteImportError('invalid');
  if (file.size > MAX_FILE_BYTES) throw new RouteImportError('tooBig');
  if (/\.kmz$/i.test(file.name)) throw new RouteImportError('kmz');
  const text = await file.text();
  return parseRouteText(text, file.name);
}

/** Parse file contents. `xml` lets tests pass their own DOMParser. */
export function parseRouteText(text, filename = '', xml = typeof DOMParser !== 'undefined' ? new DOMParser() : null) {
  const head = text.slice(0, 2000).trimStart();
  let out;
  if (head.startsWith('{') || head.startsWith('[')) out = parseGeoJson(text);
  else if (head.startsWith('<')) {
    if (!xml) throw new RouteImportError('invalid');
    const doc = xml.parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new RouteImportError('invalid');
    const root = doc.documentElement.localName.toLowerCase();
    if (root === 'gpx') out = parseGpx(doc);
    else if (root === 'kml') out = parseKml(doc);
    else if (root === 'trainingcenterdatabase') out = parseTcx(doc);
    else throw new RouteImportError('unsupported');
  } else throw new RouteImportError('unsupported');
  return finish(out, filename);
}

function finish({ name, points, waypoints, format }, filename) {
  // drop invalid points and exact repeats; cap very long tracks
  let pts = points.filter((p) => okLat(p.lat) && okLon(p.lon));
  pts = pts.filter((p, i) => !i || p.lat !== pts[i - 1].lat || p.lon !== pts[i - 1].lon);
  if (pts.length > MAX_POINTS) { const k = Math.ceil(pts.length / MAX_POINTS); pts = pts.filter((_, i) => i % k === 0 || i === pts.length - 1); }
  if (pts.length < 2) throw new RouteImportError('empty');
  const times = pts.map((p) => p.t).filter(Number.isFinite);
  return {
    name: (name || '').trim() || baseName(filename) || 'Route',
    format,
    points: pts,
    waypoints: waypoints.filter((w) => okLat(w.lat) && okLon(w.lon)).slice(0, 60),
    startedAt: times.length ? times[0] : null,
    duration: times.length > 1 ? Math.round((times[times.length - 1] - times[0]) / 1000) : null,
  };
}

const all = (node, tag) => Array.from(node.getElementsByTagNameNS('*', tag));
const child = (node, tag) => all(node, tag)[0] || null;
const text = (node, tag) => child(node, tag)?.textContent?.trim() || '';

function parseGpx(doc) {
  const pt = (e) => ({ lat: numOrNull(e.getAttribute('lat')), lon: numOrNull(e.getAttribute('lon')), alt: numOrNull(text(e, 'ele')), t: timeOrNull(text(e, 'time')) });
  let points = all(doc, 'trkpt').map(pt);
  if (points.length < 2) points = all(doc, 'rtept').map(pt);
  const waypoints = all(doc, 'wpt').map((e) => ({ ...pt(e), name: text(e, 'name') || null }));
  const meta = child(doc, 'metadata');
  const name = (meta && text(meta, 'name')) || (child(doc, 'trk') && text(child(doc, 'trk'), 'name')) || (child(doc, 'rte') && text(child(doc, 'rte'), 'name'));
  return { name, points, waypoints, format: 'gpx' };
}

function parseKml(doc) {
  const points = [];
  const waypoints = [];
  // gx:Track (Google Earth / some watches): <gx:coord>lon lat alt</gx:coord> with <when>
  for (const track of all(doc, 'Track')) {
    const whens = all(track, 'when').map((w) => timeOrNull(w.textContent.trim()));
    all(track, 'coord').forEach((c, i) => {
      const [lon, lat, alt] = c.textContent.trim().split(/\s+/).map(Number);
      points.push({ lat, lon, alt: Number.isFinite(alt) ? alt : null, t: whens[i] ?? null });
    });
  }
  if (!points.length) {
    for (const ls of all(doc, 'LineString')) {
      for (const tuple of text(ls, 'coordinates').split(/\s+/)) {
        if (!tuple) continue;
        const [lon, lat, alt] = tuple.split(',').map(Number);
        points.push({ lat, lon, alt: Number.isFinite(alt) && alt !== 0 ? alt : null, t: null });
      }
    }
  }
  for (const pm of all(doc, 'Placemark')) {
    const p = child(pm, 'Point');
    if (!p) continue;
    const [lon, lat, alt] = text(p, 'coordinates').split(',').map(Number);
    waypoints.push({ lat, lon, alt: Number.isFinite(alt) && alt !== 0 ? alt : null, name: text(pm, 'name') || null });
  }
  const docEl = child(doc, 'Document') || doc.documentElement;
  const name = Array.from(docEl.children || []).find((c) => c.localName === 'name')?.textContent?.trim() || '';
  return { name, points, waypoints, format: 'kml' };
}

function parseTcx(doc) {
  const points = all(doc, 'Trackpoint').map((tp) => {
    const pos = child(tp, 'Position');
    return {
      lat: pos ? numOrNull(text(pos, 'LatitudeDegrees')) : null,
      lon: pos ? numOrNull(text(pos, 'LongitudeDegrees')) : null,
      alt: numOrNull(text(tp, 'AltitudeMeters')),
      t: timeOrNull(text(tp, 'Time')),
    };
  });
  const name = text(doc, 'Notes') || text(doc, 'Name') || '';
  return { name, points, waypoints: [], format: 'tcx' };
}

function parseGeoJson(src) {
  let json;
  try { json = JSON.parse(src); } catch { throw new RouteImportError('invalid'); }
  const points = [], waypoints = [];
  let name = json.name || json.properties?.name || '';
  const toPt = (c, t) => ({ lon: c[0], lat: c[1], alt: Number.isFinite(c[2]) ? c[2] : null, t: t ?? null });
  const visit = (geom, props = {}) => {
    if (!geom) return;
    const times = props.coordTimes || props.times || null; // togeojson-style timestamps
    if (geom.type === 'LineString') geom.coordinates.forEach((c, i) => points.push(toPt(c, timeOrNull(times?.[i]))));
    else if (geom.type === 'MultiLineString') geom.coordinates.forEach((line, j) => line.forEach((c, i) => points.push(toPt(c, timeOrNull(times?.[j]?.[i])))));
    else if (geom.type === 'Point') waypoints.push({ ...toPt(geom.coordinates), name: props.name || props.title || null });
    else if (geom.type === 'GeometryCollection') geom.geometries.forEach((g) => visit(g, props));
  };
  if (json.type === 'FeatureCollection') {
    for (const f of json.features || []) {
      visit(f.geometry, f.properties || {});
      if (!name && f.geometry?.type?.includes('LineString')) name = f.properties?.name || '';
    }
  } else if (json.type === 'Feature') visit(json.geometry, json.properties || {});
  else if (json.type) visit(json);
  else throw new RouteImportError('unsupported');
  return { name, points, waypoints, format: 'geojson' };
}
