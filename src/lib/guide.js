// MountKH guide: answers questions from the app's own peak data, on the device.
// Not an AI model: it recognises a few kinds of request (near me, highest, weekend ideas,
// a province, a peak by name, plan a hike) in Khmer or English and returns peaks to show.
import { normalizeName, getMountainNames, elevationOf, haversine } from './utils';
import { PROVINCE_KM } from './provinces';

const has = (q, re) => re.test(q);
const RE = {
  near: /\b(near|nearby|close|closest|around me|around here)\b|ជិត|ក្បែរ/i,
  weekend: /\b(weekend|easy|beginner|family|short|day trip)\b|ចុងសប្តាហ៍|ងាយ|ខ្លី/i,
  highest: /\b(highest|tallest|top|biggest)\b|ខ្ពស់បំផុត|ខ្ពស់ជាងគេ/i,
  plan: /\b(plan|hike|trek|trip|route|climb|walk)\b|រៀបចំ|ដើរ|ឡើង/i,
};

const provinceKey = (p) => normalizeName(String(p || '').replace(/^Khaet\s+/i, '').replace(/\s+Province$/i, ''));

/** Province named in the question (English spelling or Khmer), as the dataset spells it. */
export function findProvince(q, provinces) {
  const nq = ` ${normalizeName(q)} `;
  for (const p of provinces) {
    const k = provinceKey(p);
    if (k && nq.includes(` ${k} `)) return p;
    const km = PROVINCE_KM[p];
    if (km && q.includes(km)) return p;
  }
  return null;
}

const STOP = new Set(['phnum', 'phnom', 'mount', 'mountain', 'peak', 'hill', 'kaoh', 'koh', 'the', 'plan', 'hike', 'trip', 'to', 'a', 'and', 'tell', 'me', 'what', 'where', 'is', 'how', 'high', 'day', 'days', 'for', 'of', 'in', 'on', 'my', 'near', 'highest', 'climb', 'route', 'show', 'about', 'trek', 'walk', 'weekend', 'ideas']);

/** Peak named in the question: whole-word matches on any of its names, longest match wins. */
export function findPeak(q, mountains) {
  const nq = normalizeName(q);
  const words = nq.split(' ').filter((w) => w.length >= 3 && !STOP.has(w));
  if (!words.length) return null;
  let best = null, bestScore = 0;
  for (const m of mountains) {
    for (const name of getMountainNames(m)) {
      const nn = normalizeName(name);
      const parts = nn.split(' ').filter((w) => !STOP.has(w));
      if (!parts.length) continue;
      const hit = parts.filter((w) => words.includes(w)).length;
      if (!hit) continue;
      const score = hit / parts.length + (hit === parts.length ? 1 : 0) + (elevationOf(m) || 0) / 1e5;
      if (score > bestScore) { bestScore = score; best = m; }
    }
  }
  return bestScore >= 1 ? best : null;
}

const byElev = (a, b) => (elevationOf(b) || 0) - (elevationOf(a) || 0);

/**
 * answer(question, { mountains, myPos }) ->
 *   { needsLocation: true } when location is required and missing, or
 *   { key, vars, peaks, peak, actions } where key is an i18n key for the reply text.
 */
export function answer(question, { mountains, myPos = null, seed = Date.now() }) {
  const q = String(question || '').trim();
  const provinces = [...new Set(mountains.map((m) => m.province).filter(Boolean))];
  // suggestions stick to mountains, hills and peaks (the dataset also lists islands)
  const withElev = mountains.filter((m) => (elevationOf(m) || 0) > 0 && !/^ISL/.test(m.fcode || ''));
  const province = findProvince(q, provinces);
  const peak = province && !/\b(phnum|phnom|mount|kaoh|koh)\b/i.test(q) ? null : findPeak(q, mountains);
  const near = has(q, RE.near), weekend = has(q, RE.weekend), highest = has(q, RE.highest), plan = has(q, RE.plan);

  if (peak) {
    return { key: plan ? 'gPlanPeak' : 'gPeak', vars: { name: peak._name || peak.name, elev: elevationOf(peak), province: peak.province }, peak, peaks: [peak], actions: ['plan', 'start', 'summit'] };
  }

  if (near || (weekend && myPos)) {
    if (!myPos) return { needsLocation: true };
    let pool = withElev;
    if (weekend) pool = pool.filter((m) => elevationOf(m) <= 600);
    const peaks = pool
      .map((m) => ({ m, d: haversine(myPos.lat, myPos.lon, m.lat, m.lon) }))
      .sort((a, b) => a.d - b.d).slice(0, 5)
      .map(({ m, d }) => ({ ...m, _dist: d }));
    return { key: weekend ? 'gWeekendNear' : 'gNear', vars: {}, peaks };
  }

  if (province) {
    const peaks = withElev.filter((m) => m.province === province).sort(byElev).slice(0, 5);
    return { key: 'gProvince', vars: { province }, peaks };
  }

  if (highest) return { key: 'gHighest', vars: {}, peaks: withElev.slice().sort(byElev).slice(0, 5) };

  if (weekend) {
    // easy hills (150–600 m), a different handful each time
    const pool = withElev.filter((m) => { const e = elevationOf(m); return e >= 150 && e <= 600; });
    let s = seed % 2147483647 || 1;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const picked = [];
    while (picked.length < 5 && picked.length < pool.length) {
      const m = pool[Math.floor(rnd() * pool.length)];
      if (!picked.includes(m)) picked.push(m);
    }
    return { key: 'gWeekend', vars: {}, peaks: picked.sort(byElev) };
  }

  if (plan) return { key: 'gPlanPick', vars: {}, peaks: withElev.slice().sort(byElev).slice(0, 5) };

  return { key: 'gUnknown', vars: {}, peaks: [] };
}
