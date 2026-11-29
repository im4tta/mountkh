import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import TREE_DATA from '../data/cambodianTrees.json';

// Forest of real Cambodian tree species for the summit view.
//
// Species traits come from the.BUR (thebur.site, Siborey Sean), after the Cambodia Tree Seed
// Project (2004): maximum height, crown architecture (central leader or forked), clear-bole
// height, crown width and shape, branch tiers, droop, leaf and bark colours, leaf habit
// (evergreen / deciduous), flowering months and colour, elevation range and provinces.
// Each species is built procedurally from those numbers: a trunk and branch skeleton with leaf
// masses at the branch ends. Deciduous species thin out and turn in the dry season, and
// species in flower carry blossom in their crowns, using today's date.
//
// Every species has two levels of detail (near: full skeleton; far: a few leaf masses), each an
// InstancedMesh, so a scene costs about two draw calls per species.

export const TREE_SOURCE = TREE_DATA.source;
const SPECIES = TREE_DATA.species;

// ---- tiny deterministic randomness ---------------------------------------------------------
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const hash3 = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const sm = (t) => t * t * (3 - 2 * t);
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = sm(x - xi), yf = sm(y - yi), zf = sm(z - zi);
  const l = (a, b, t) => a + (b - a) * t;
  return l(
    l(l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), xf), l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), xf), yf),
    l(l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), xf), l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), xf), yf),
    zf,
  );
}

const UP = new THREE.Vector3(0, 1, 0);
const DRY = new THREE.Color('#9a8442');
const BARE = new THREE.Color('#7c6a4a');

// ---- season ----------------------------------------------------------------------------------
/** 1 = full leaf, lower = thinner crown. Cambodian dry season peaks Feb–Mar. */
export function leafCover(habit, month) {
  if (habit === 'E') return 1;
  const dry = { 12: 0.75, 1: 0.45, 2: 0.25, 3: 0.2, 4: 0.4, 5: 0.8 }[month] ?? 1;
  return habit === 'S' ? 0.5 + dry * 0.5 : dry;
}
export const inFlower = (sp, month) => !!sp.fc && Array.isArray(sp.fl) && sp.fl.includes(month);

// ---- geometry parts ----------------------------------------------------------------------------
function finish(geo, color, leaf) {
  geo.deleteAttribute('uv');
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  const lf = new Float32Array(n).fill(leaf);
  for (let i = 0; i < n; i++) col.set([color.r, color.g, color.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aLeaf', new THREE.BufferAttribute(lf, 1));
  return geo;
}

const qTmp = new THREE.Quaternion();
/** Tapered limb between two points (open cylinder, 5 sides). */
function limb(a, b, r0, r1, bark, radial = 5) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 1e-4) return null;
  const g = new THREE.CylinderGeometry(r1, r0, len, radial, 1, true);
  g.translate(0, len / 2, 0);
  qTmp.setFromUnitVectors(UP, dir.normalize());
  g.applyQuaternion(qTmp);
  g.translate(a.x, a.y, a.z);
  // darker at the base of each limb
  const c = new THREE.Color(bark);
  finish(g, c, 0);
  const col = g.attributes.color, pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const k = 0.75 + 0.35 * Math.min(1, Math.max(0, (pos.getY(i) - a.y) / Math.max(1e-3, b.y - a.y + 1e-3)));
    col.setXYZ(i, c.r * k, c.g * k, c.b * k);
  }
  return g;
}

/**
 * Leaf mass: a noise-displaced icosphere whose normals lean toward the crown centre, so the
 * crown shades as one soft volume; coloured dark beneath to light on top, with optional blossom.
 */
function leafMass(r, at, { sy = 0.8, sx = 1, detail = 1, seed = 0, centre, palette, cover = 1, bloom = null, flat = false }) {
  let g = new THREE.IcosahedronGeometry(r, detail);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const d = v.clone().normalize();
    const n = noise3(d.x * 1.9 + seed, d.y * 1.9 + seed * 0.7, d.z * 1.9 - seed) * 0.65 + noise3(d.x * 4.3 - seed, d.y * 4.3, d.z * 4.3 + seed) * 0.35;
    v.multiplyScalar(1 + (n - 0.5) * 0.62);
    if (flat && v.y < 0) v.y *= 0.35; // flat-bottomed pads (pine tiers, umbrella crowns)
    p.setXYZ(i, v.x * sx + at.x, v.y * sy + at.y, v.z * sx + at.z);
  }
  g.computeVertexNormals();
  const nor = g.attributes.normal;
  const col = new Float32Array(p.count * 3);
  const c0 = new THREE.Color(palette[0]), c1 = new THREE.Color(palette[1]), c2 = new THREE.Color(palette[2]);
  const c = new THREE.Color(), bl = bloom ? new THREE.Color(bloom) : null;
  const rn = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    rn.subVectors(v, centre).normalize();
    const nn = new THREE.Vector3(nor.getX(i), nor.getY(i), nor.getZ(i)).lerp(rn, 0.5).normalize();
    nor.setXYZ(i, nn.x, nn.y, nn.z);
    // lit from above: underside dark, sunlit top pale
    const t = Math.min(1, Math.max(0, nn.y * 0.5 + 0.5 + (v.y - at.y) / (r * 3)));
    if (t < 0.5) c.copy(c0).lerp(c1, t * 2); else c.copy(c1).lerp(c2, (t - 0.5) * 2);
    c.offsetHSL(0, 0, (noise3(v.x * 7, v.y * 7, v.z * 7) - 0.5) * 0.05);
    if (cover < 1) c.lerp(DRY, (1 - cover) * 0.75);
    if (bl && nn.y > 0.2) { const f = noise3(v.x * 11 + seed, v.y * 11, v.z * 11); if (f > 0.58) c.lerp(bl, Math.min(0.75, (f - 0.58) * 4)); } // scattered blossom on the sunlit top
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aLeaf', new THREE.BufferAttribute(new Float32Array(p.count).fill(1), 1));
  return g;
}

// ---- species builder (unit height: tree top at y = 1) --------------------------------------
function crownProfile(shape, t) {
  // relative branch length at fraction t (0 = crown base, 1 = top)
  switch (shape) {
    case 'pine':
    case 'conical': return 0.12 + (1 - t) * 0.95;
    case 'columnar': return t > 0.8 ? (1 - t) * 4 : 0.75;
    case 'umbrella': return 0.25 + Math.pow(t, 0.8) * 0.8 * (t > 0.92 ? (1 - t) * 10 : 1);
    default: return Math.max(0.12, Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.95)), 0.7)); // ovoid
  }
}

function buildSpecies(sp, { lod, month, seed }) {
  const rnd = mulberry(seed);
  const parts = [];
  const near = lod === 'near';
  const cover = leafCover(sp.hab, month);
  const bloom = inFlower(sp, month) ? sp.fc : null;
  const pal = sp.leaf;
  const bark = new THREE.Color(sp.bark || '#5a4a3c');
  const w = Math.min(1.15, Math.max(0.25, sp.w || 0.7));
  const dens = (sp.dens || 0.8) * (0.35 + 0.65 * cover);
  const det = near ? 1 : 0;
  const add = (g) => { if (g) parts.push(g); };
  const trunkR = sp.arch === 'shrub' ? 0.02 : 0.016 + Math.min(0.02, (w - 0.3) * 0.02);
  const mass = (r, at, centre, o = {}) => add(leafMass(r * (0.65 + 0.35 * cover), at, { detail: det, seed: rnd() * 50, centre, palette: pal, cover, bloom, ...o }));

  if (sp.arch === 'palm') {
    const top = new THREE.Vector3(0.04, 0.9, 0.02);
    add(limb(new THREE.Vector3(0, 0, 0), top, 0.022, 0.017, bark, near ? 6 : 4));
    const fronds = near ? 14 : 7;
    for (let i = 0; i < fronds; i++) {
      const a = (i / fronds) * Math.PI * 2 + rnd() * 0.3;
      const out = 0.12 + rnd() * 0.05;
      const tip = new THREE.Vector3(top.x + Math.cos(a) * out, top.y - 0.02 - rnd() * 0.06, top.z + Math.sin(a) * out);
      const g = leafMass(0.09, tip.clone().lerp(top, 0.45), { sy: 0.18, sx: 1, detail: det, seed: i, centre: top, palette: pal, cover: 1, bloom: null });
      add(g);
    }
  } else if (sp.arch === 'bamboo') {
    const culms = near ? 14 : 6;
    for (let i = 0; i < culms; i++) {
      const a = rnd() * Math.PI * 2, lean = 0.08 + rnd() * 0.22;
      const base = new THREE.Vector3(Math.cos(a) * 0.03, 0, Math.sin(a) * 0.03);
      const mid = new THREE.Vector3(Math.cos(a) * lean * 0.4, 0.55, Math.sin(a) * lean * 0.4);
      const tip = new THREE.Vector3(Math.cos(a) * lean, 0.95 + rnd() * 0.05, Math.sin(a) * lean);
      if (near) { add(limb(base, mid, 0.006, 0.005, '#8a9a4a', 4)); add(limb(mid, tip, 0.005, 0.003, '#8a9a4a', 4)); }
      for (let k = 0; k < (near ? 3 : 1); k++) {
        const at = mid.clone().lerp(tip, 0.35 + k * 0.3);
        mass(0.07 + rnd() * 0.03, at, new THREE.Vector3(0, 0.75, 0), { sy: 1.3, sx: 0.9 });
      }
    }
  } else if (sp.arch === 'shrub') {
    const centre = new THREE.Vector3(0, 0.5, 0);
    const stems = near ? 4 : 0;
    for (let i = 0; i < stems; i++) {
      const a = rnd() * Math.PI * 2;
      add(limb(new THREE.Vector3(0, 0, 0), new THREE.Vector3(Math.cos(a) * w * 0.25, 0.55, Math.sin(a) * w * 0.25), 0.02, 0.012, bark, 4));
    }
    const n = Math.round((near ? 9 : 4) * dens) + 1;
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, rr = rnd() * w * 0.32;
      mass(0.2 + rnd() * 0.1, new THREE.Vector3(Math.cos(a) * rr, 0.38 + rnd() * 0.35, Math.sin(a) * rr), centre, { sy: 0.85 });
    }
  } else if (sp.arch === 'ex') {
    // excurrent: one straight leader with whorls of side branches
    const bole = Math.min(0.7, Math.max(0.15, sp.bole || 0.35));
    const lean = new THREE.Vector3((rnd() - 0.5) * 0.04, 0, (rnd() - 0.5) * 0.04);
    const leader = (y) => new THREE.Vector3(lean.x * y, y, lean.z * y);
    add(limb(leader(0), leader(bole), trunkR * 1.15, trunkR * 0.85, bark, near ? 7 : 5));
    add(limb(leader(bole), leader(0.97), trunkR * 0.85, trunkR * 0.25, bark, near ? 6 : 4));
    if (sp.buttress && near) for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + rnd();
      add(limb(new THREE.Vector3(Math.cos(a) * trunkR * 3, 0, Math.sin(a) * trunkR * 3), leader(0.06), trunkR * 0.5, trunkR * 0.25, bark, 3));
    }
    const whorls = near ? (sp.tiers ? 7 : 9) : (sp.tiers ? 5 : 4);
    const crownC = leader(bole + (1 - bole) * 0.45);
    const needle = !!sp.needle || sp.shape === 'pine';
    for (let k = 0; k < whorls; k++) {
      const t = (k + 0.5) / whorls;
      const y = bole + (0.97 - bole) * t;
      const len = crownProfile(sp.shape, t) * w * 0.5;
      const per = near ? (sp.tiers ? 4 : 3) : 2;
      const spin = rnd() * Math.PI * 2;
      for (let j = 0; j < per; j++) {
        const a = spin + (j / per) * Math.PI * 2 + (rnd() - 0.5) * 0.5;
        const rise = (sp.tiers ? 0.04 : 0.16) * len - (sp.droop || 0) * len * 0.35;
        const from = leader(y);
        const tip = new THREE.Vector3(from.x + Math.cos(a) * len, y + rise, from.z + Math.sin(a) * len);
        if (near) add(limb(from, tip, trunkR * 0.45, trunkR * 0.15, bark, 3));
        const r = Math.max(0.045, len * (needle ? 0.5 : 0.55)) * (0.85 + rnd() * 0.3);
        if (rnd() < 0.35 + dens * 0.65) mass(r, tip.clone().lerp(from, needle ? 0.35 : 0.15), crownC, { sy: needle || sp.tiers ? 0.42 : 0.75, flat: needle || sp.tiers });
      }
    }
    mass(Math.max(0.05, w * 0.1), leader(0.96), crownC, { sy: needle ? 1.1 : 0.9 });
  } else {
    // decurrent: trunk forks into a few leaders that carry a broad crown
    const fork = Math.min(0.6, Math.max(0.12, sp.bole || 0.3));
    const umbrella = sp.shape === 'umbrella';
    const lean = new THREE.Vector3((rnd() - 0.5) * 0.06, 0, (rnd() - 0.5) * 0.06);
    const forkP = new THREE.Vector3(lean.x * fork, fork, lean.z * fork);
    add(limb(new THREE.Vector3(0, 0, 0), forkP, trunkR * 1.2, trunkR, bark, near ? 7 : 5));
    if (sp.buttress && near) for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + rnd();
      add(limb(new THREE.Vector3(Math.cos(a) * trunkR * 3, 0, Math.sin(a) * trunkR * 3), new THREE.Vector3(0, 0.06, 0), trunkR * 0.5, trunkR * 0.25, bark, 3));
    }
    const ry = umbrella ? (1 - fork) * 0.32 : (1 - fork) * 0.5;
    const cy = 1 - ry;
    const rx = w * 0.5;
    const centre = new THREE.Vector3(forkP.x, cy, forkP.z);
    const leaders = Math.max(2, Math.min(5, sp.leaders || 3));
    const ends = [];
    for (let i = 0; i < leaders; i++) {
      const a = (i / leaders) * Math.PI * 2 + rnd() * 0.6;
      const mid = new THREE.Vector3(forkP.x + Math.cos(a) * rx * 0.45, fork + (cy - fork) * 0.75, forkP.z + Math.sin(a) * rx * 0.45);
      add(limb(forkP, mid, trunkR * 0.8, trunkR * 0.5, bark, near ? 5 : 3));
      if (near) for (let s = 0; s < 2; s++) {
        const b = a + (s ? 0.55 : -0.55) + (rnd() - 0.5) * 0.3;
        const end = new THREE.Vector3(forkP.x + Math.cos(b) * rx * 0.8, cy + ry * (0.05 + rnd() * 0.35), forkP.z + Math.sin(b) * rx * 0.8);
        add(limb(mid, end, trunkR * 0.45, trunkR * 0.15, bark, 3));
        ends.push(end);
      }
      else ends.push(mid);
    }
    // leaf masses over the upper and outer crown (Fibonacci points on an ellipsoid)
    const n = Math.round((near ? 18 : 5) * dens) + 2;
    const droop = sp.droop || 0;
    for (let i = 0; i < n; i++) {
      const yy = 1 - (i + 0.5) / n * 1.35;        // skip most of the underside
      const rr = Math.sqrt(Math.max(0, 1 - yy * yy));
      const th = i * 2.39996 + rnd() * 0.4;
      const at = new THREE.Vector3(centre.x + Math.cos(th) * rr * rx * 0.72, cy + yy * ry * 0.72, centre.z + Math.sin(th) * rr * rx * 0.72);
      if (droop > 0.4) at.y -= droop * ry * 0.5 * rr;
      const r = (near ? 0.3 : 0.5) * Math.min(rx, ry * 1.4) * (0.85 + rnd() * 0.35);
      mass(r, at, centre, { sy: droop > 0.4 ? 1.35 : umbrella ? 0.62 : 0.85, flat: umbrella });
    }
  }

  const geo = mergeGeometries(parts.map((g) => { if (!g.index) return mergeVertices(g); return g; }), false);
  parts.forEach((g) => g.dispose());
  return geo;
}

// ---- material ----------------------------------------------------------------------------------
function treeMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    mat.userData.shader = shader;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute float aLeaf;\nvarying vec3 vLocal;\nvarying float vSeed;\nvarying float vLeaf;')
      .replace('#include <begin_vertex>', /* glsl */`
        #include <begin_vertex>
        vLocal = position;
        vLeaf = aLeaf;
        vec3 ip = vec3(instanceMatrix[3]);
        vSeed = fract(sin(dot(ip.xz, vec2(12.9898, 78.233))) * 43758.5453);
        float sway = position.y * position.y * (0.012 + 0.012 * aLeaf);
        transformed.x += sin(uTime * 1.2 + ip.x * 0.071 + ip.z * 0.043 + position.y * 2.0) * sway;
        transformed.z += cos(uTime * 1.0 + ip.z * 0.067 + ip.x * 0.031) * sway;
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`
        #include <common>
        varying vec3 vLocal;
        varying float vSeed;
        varying float vLeaf;
        float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float vn(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
      `)
      .replace('#include <color_fragment>', /* glsl */`
        #include <color_fragment>
        float vd = length(vViewPosition);
        float fine = (1.0 - smoothstep(110.0, 480.0, vd));
        vec3 lp = vLocal + vSeed * 7.0;
        float leafN = vn(lp * 60.0) * 0.6 + vn(lp * 130.0) * 0.4;
        float barkN = vn(vec3(lp.x * 90.0, lp.y * 14.0, lp.z * 90.0));
        float n = mix(barkN, leafN, vLeaf);
        diffuseColor.rgb *= mix(1.0, 0.76 + n * 0.48, fine) * (0.92 + vn(lp * 14.0) * 0.16);
      `)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        #include <normal_fragment_maps>
        vec3 q3 = (vLocal + vSeed * 7.0) * 48.0;
        vec3 jn = vec3(vn(q3 + 1.3), vn(q3 + 5.7), vn(q3 + 9.1)) - 0.5;
        normal = normalize(normal + jn * 0.85 * fine * vLeaf);
      `);
  };
  return mat;
}

// ---- species selection -------------------------------------------------------------------------
const norm = (s) => String(s || '').toLowerCase().replace(/^khaet\s+/, '').replace(/\s+province$/, '').trim();

/** Pick the species that plausibly grow around this mountain. */
export function pickSpecies({ province, elev, seed, max = 9 }) {
  const rnd = mulberry(seed);
  const prov = norm(province);
  // the forest seen from a summit mostly grows well below it
  const forestElev = Number.isFinite(elev) ? Math.max(0, elev * 0.72) : null;
  const scored = [];
  for (const sp of SPECIES) {
    if (!sp.native) continue;                                   // wild forest: no introduced species
    if (sp.coast && !(forestElev != null && forestElev < 30)) continue; // mangroves stay on tidal coasts
    let w = 1;
    if (sp.prov) w *= sp.prov.some((p) => norm(p) === prov) ? 5 : 0.5;
    if (forestElev != null) {
      if (sp.elev) {
        const [lo, hi] = sp.elev;
        if (forestElev > hi + 300) w *= 0.04;
        else if (forestElev > hi) w *= 0.35;
        else if (forestElev < lo - 150) w *= 0.2;
        else w *= 1.4;
      } else w *= 0.55;
    }
    if (sp.arch === 'palm') w *= 0.3;
    if (sp.arch === 'bamboo') w *= 0.8;
    if ((sp.h || 0) < 6 && sp.arch !== 'shrub') w *= 0.5;
    scored.push({ sp, key: Math.pow(rnd(), 1 / Math.max(1e-6, w)) }); // weighted sample without replacement
  }
  scored.sort((a, b) => b.key - a.key);
  const trees = scored.filter((s) => s.sp.arch !== 'shrub').slice(0, max - 2).map((s) => s.sp);
  const shrubs = scored.filter((s) => s.sp.arch === 'shrub').slice(0, 2).map((s) => s.sp);
  return [...trees, ...shrubs];
}

/**
 * Instanced forest of real species scattered over green, gentle ground around a point.
 * Returns { group, species, scatter(cx, cz), update(seconds), dispose() }.
 */
export function createForest({ count, groundAt, surfaceAt = null, exaggeration, slopeAt, greenAt, province, elevation, seedKey = 'mountkh', date = new Date() }) {
  const month = date.getMonth() + 1;
  const seed = hashStr(String(seedKey));
  const picked = pickSpecies({ province, elev: elevation, seed });
  const mat = treeMaterial();
  const NEAR_R = 300;

  // shares: big canopy species dominate, shrubs fill the understorey
  const shareOf = (sp) => (sp.arch === 'shrub' ? 0.6 : sp.arch === 'palm' ? 0.4 : 1);
  const totalShare = picked.reduce((s, sp) => s + shareOf(sp), 0);
  const entries = picked.map((sp, i) => {
    const per = Math.max(20, Math.floor((count * shareOf(sp)) / totalShare));
    const nearCap = Math.max(10, Math.floor(per * 0.3));
    const nearGeo = buildSpecies(sp, { lod: 'near', month, seed: seed + i * 977 });
    const farGeo = buildSpecies(sp, { lod: 'far', month, seed: seed + i * 977 });
    const near = new THREE.InstancedMesh(nearGeo, mat, nearCap);
    const far = new THREE.InstancedMesh(farGeo, mat, per);
    for (const m of [near, far]) { m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false; }
    return { sp, near, far, nearCap, cap: per, placed: 0, placedNear: 0 };
  });
  const group = new THREE.Group();
  entries.forEach((e) => { group.add(e.far); group.add(e.near); });

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), eu = new THREE.Euler(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color();
  const rand = Math.random;

  const fits = (sp, h) => !sp.elev || (h >= sp.elev[0] - 150 && h <= sp.elev[1] + 250);

  const scatter = (cx, cz, maxR = 2400) => {
    entries.forEach((e) => { e.placed = 0; e.placedNear = 0; });
    const budget = count * 12;
    let done = 0;
    for (let tries = 0; tries < budget && done < entries.length; tries++) {
      const r = 60 + maxR * rand() ** 1.5;
      const a = rand() * Math.PI * 2;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      // woodland grows in stands with clearings between
      const dens = noise3(x * 0.004, 0.5, z * 0.004) * 0.7 + noise3(x * 0.02, 3.1, z * 0.02) * 0.3;
      if (rand() > Math.min(1, Math.max(0, (dens - 0.28) * 3))) continue;
      const h = groundAt(x, z);
      if (h < 4) continue;
      const slope = slopeAt(x, z);
      if (slope > 0.62 || !greenAt(x, z)) continue;

      // species: elevation-appropriate, nearby trees of the same kind cluster a little
      const pool = entries.filter((e) => e.placed < e.cap && fits(e.sp, h));
      const list = pool.length ? pool : entries.filter((e) => e.placed < e.cap);
      if (!list.length) break;
      const pick = noise3(x * 0.01 + 7, h * 0.002, z * 0.01) * 0.6 + rand() * 0.4;
      const e = list[Math.min(list.length - 1, Math.floor(pick * list.length))];
      const sp = e.sp;

      const typical = sp.typical || (sp.h || 15) * 0.62;
      let height = Math.min(42, typical * (0.6 + rand() * 0.5));
      if (sp.arch === 'shrub') height = Math.max(1.2, Math.min(5, (sp.h || 3) * (0.45 + rand() * 0.45)));
      height *= 1 - Math.min(0.35, slope * 0.5); // stunted on steep ground
      const nearOne = r < NEAR_R && e.placedNear < e.nearCap;
      const mesh = nearOne ? e.near : e.far;
      const idx = nearOne ? e.placedNear++ : e.placed;
      if (!nearOne) e.placed++;
      pos.set(x, (surfaceAt ? surfaceAt(x, z) : h * exaggeration) - 0.25, z);
      eu.set((rand() - 0.5) * 0.05, rand() * Math.PI * 2, (rand() - 0.5) * 0.05);
      q.setFromEuler(eu);
      const wj = 0.88 + rand() * 0.24;
      scl.set(height * wj, height, height * wj);
      m4.compose(pos, q, scl);
      mesh.setMatrixAt(idx, m4);
      const v = 0.82 + rand() * 0.3, warm = rand();
      col.setRGB(v * (0.94 + warm * 0.12), v, v * (0.92 + (1 - warm) * 0.1));
      mesh.setColorAt(idx, col);
      if (!nearOne && e.placed >= e.cap) done++;
    }
    entries.forEach((e) => {
      for (const [mesh, used, cap] of [[e.near, e.placedNear, e.nearCap], [e.far, e.placed, e.cap]]) {
        m4.makeScale(0, 0, 0);
        for (let k = used; k < cap; k++) mesh.setMatrixAt(k, m4);
        mesh.count = cap;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    });
  };

  const species = entries.map((e) => ({
    id: e.sp.id, sci: e.sp.sci, km: e.sp.km, en: e.sp.en, hab: e.sp.hab, h: e.sp.h, arch: e.sp.arch,
    flowering: inFlower(e.sp, month), flowerColour: e.sp.fc || null, leafCover: leafCover(e.sp.hab, month),
  }));

  return {
    group,
    species,
    scatter,
    update(seconds) { const s = mat.userData.shader; if (s) s.uniforms.uTime.value = seconds; },
    dispose() {
      entries.forEach((e) => { e.near.geometry.dispose(); e.far.geometry.dispose(); e.near.dispose(); e.far.dispose(); });
      mat.dispose();
    },
  };
}
