import * as THREE from 'three';

// Forest for the summit view. Three species (broadleaf, pine, shrub) as instanced meshes sharing one
// foliage material. Each crown is a cluster of noise-displaced lumps whose normals are bent toward the
// crown centre so it reads as one soft mass, while a leaf-scale noise in the shader breaks the lighting
// up. Colours are baked per vertex (dark underside, sunlit top). Distance fades the leaf noise to avoid
// shimmer. A little wind sway runs in the vertex shader.

// ---- tiny deterministic value noise -------------------------------------------------------------
const hash3 = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const smooth = (t) => t * t * (3 - 2 * t);
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = smooth(x - xi), yf = smooth(y - yi), zf = smooth(z - zi);
  const l = (a, b, t) => a + (b - a) * t;
  return l(
    l(l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), xf), l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), xf), yf),
    l(l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), xf), l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), xf), yf),
    zf,
  );
}

// ---- geometry builders --------------------------------------------------------------------------
class Parts {
  constructor() { this.pos = []; this.nor = []; this.col = []; }
  /** geo: indexed geometry with normals; centre: crown centre used to bend normals; bottom/top: colours. */
  add(geo, { centre = null, bend = 0.55, bottom, top, tint = 0 }) {
    const p = geo.attributes.position, n = geo.attributes.normal, idx = geo.index;
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < p.count; i++) { minY = Math.min(minY, p.getY(i)); maxY = Math.max(maxY, p.getY(i)); }
    const cb = new THREE.Color(bottom), ct = new THREE.Color(top), c = new THREE.Color(), v = new THREE.Vector3(), r = new THREE.Vector3();
    const total = idx ? idx.count : p.count;
    for (let i = 0; i < total; i++) {
      const k = idx ? idx.getX(i) : i;
      const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
      v.set(n.getX(k), n.getY(k), n.getZ(k));
      if (centre) { r.set(x - centre.x, y - centre.y, z - centre.z).normalize(); v.lerp(r, bend).normalize(); }
      this.pos.push(x, y, z);
      this.nor.push(v.x, v.y, v.z);
      const t = (y - minY) / Math.max(1e-4, maxY - minY);
      c.copy(cb).lerp(ct, Math.pow(t, 0.8));
      c.offsetHSL(tint * 0.03, 0, (noise3(x * 9, y * 9, z * 9) - 0.5) * 0.06);
      this.col.push(c.r, c.g, c.b);
    }
  }
  geometry(heightNormalise = true) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (heightNormalise) {
      geo.computeBoundingBox();
      const h = geo.boundingBox.max.y;
      geo.scale(1 / h, 1 / h, 1 / h);
    }
    return geo;
  }
}

function lump(r, { x, y, z, sy = 0.85, seed = 0, amp = 0.28, freq = 1.6, detail = 3 }) {
  let g = new THREE.IcosahedronGeometry(r, detail);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const dir = v.clone().normalize();
    const n = noise3(dir.x * freq + seed, dir.y * freq + seed * 1.7, dir.z * freq + seed * 0.6) * 0.65 + noise3(dir.x * freq * 2.6 + seed, dir.y * freq * 2.6, dir.z * freq * 2.6) * 0.35;
    v.multiplyScalar(1 + (n - 0.5) * 2 * amp);
    v.y *= sy;
    p.setXYZ(i, v.x + x, v.y + y, v.z + z);
  }
  g = mergeByPosition(g);
  g.computeVertexNormals();
  return g;
}

function mergeByPosition(g) {
  // weld duplicate vertices of the (non-indexed) icosahedron so normals are smooth within a lump
  const p = g.attributes.position;
  const map = new Map(), out = [], index = [];
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
    let id = map.get(key);
    if (id === undefined) { id = out.length / 3; map.set(key, id); out.push(p.getX(i), p.getY(i), p.getZ(i)); }
    index.push(id);
  }
  const w = new THREE.BufferGeometry();
  w.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  w.setIndex(index);
  return w;
}

function trunkGeo(h, r0, r1) {
  const g = new THREE.CylinderGeometry(r1, r0, h, 6, 3);
  g.translate(0, h / 2, 0);
  return g;
}

/** Rounded broadleaf: a few leaf masses over a visible trunk. */
function broadleaf(seed) {
  const parts = new Parts();
  parts.add(trunkGeo(0.55, 0.055, 0.085), { bottom: '#2b1f15', top: '#41301f', bend: 0 });
  const masses = [
    [0.42, 0, 0.62, 0, 0.78], [0.34, 0.32, 0.55, 0.1, 0.78], [0.34, -0.3, 0.57, -0.1, 0.78],
    [0.32, 0.06, 0.55, 0.32, 0.78], [0.31, -0.1, 0.58, -0.31, 0.78], [0.3, 0.1, 0.9, 0.04, 0.85], [0.24, -0.14, 1.0, 0.1, 0.9],
    [0.26, 0.28, 0.82, -0.2, 0.85],
  ];
  const centre = new THREE.Vector3(0, 0.7, 0);
  masses.forEach(([r, x, y, z, sy], i) => {
    parts.add(lump(r, { x, y, z, sy, seed: seed + i * 3.1, amp: 0.3 }), { centre, bend: 0.5, bottom: '#0e2a17', top: '#5a9a3a', tint: i % 3 - 1 });
  });
  return parts.geometry();
}

/** Tall, tiered pine (Pinus merkusii grows on Cambodian highlands). */
function pine(seed) {
  const parts = new Parts();
  parts.add(trunkGeo(0.55, 0.035, 0.05), { bottom: '#2f2218', top: '#4a3626', bend: 0 });
  const tiers = 7;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const r = 0.5 * (1 - t * 0.8) + 0.05;
    const h = 0.34 - t * 0.1;
    const y0 = 0.22 + t * 0.66;
    let g = new THREE.ConeGeometry(r, h, 10, 2, true);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const a = Math.atan2(p.getZ(k), p.getX(k));
      const rr = Math.hypot(p.getX(k), p.getZ(k));
      const jitter = 1 + (noise3(Math.cos(a) * 2 + seed, Math.sin(a) * 2 + i, p.getY(k) * 3) - 0.5) * 0.28;
      p.setXYZ(k, Math.cos(a) * rr * jitter, p.getY(k) + y0 + noise3(a * 2, i, seed) * 0.03 - (rr / Math.max(r, 1e-3)) * 0.04, Math.sin(a) * rr * jitter);
    }
    g.deleteAttribute('uv'); g.deleteAttribute('normal');
    g = mergeByPosition(g);
    g.computeVertexNormals();
    parts.add(g, { centre: new THREE.Vector3(0, y0, 0), bend: 0.45, bottom: '#0b2218', top: '#3f7a4a' });
  }
  return parts.geometry();
}

function shrub(seed) {
  const parts = new Parts();
  [[0.5, 0, 0.38, 0, 0.7], [0.36, 0.34, 0.3, 0.1, 0.7], [0.34, -0.3, 0.3, -0.1, 0.7]].forEach(([r, x, y, z, sy], i) => {
    parts.add(lump(r, { x, y, z, sy, seed: seed + i * 2.3, amp: 0.3, detail: 2 }), { centre: new THREE.Vector3(0, 0.3, 0), bend: 0.5, bottom: '#17381d', top: '#6aa341' });
  });
  return parts.geometry();
}

// ---- material -----------------------------------------------------------------------------------
function foliageMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    mat.userData.shader = shader;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vLocal;\nvarying float vSeed;')
      .replace('#include <begin_vertex>', /* glsl */`
        #include <begin_vertex>
        vLocal = position;
        vec3 ip = vec3(instanceMatrix[3]);
        vSeed = fract(sin(dot(ip.xz, vec2(12.9898, 78.233))) * 43758.5453);
        float sway = position.y * position.y * 0.022;
        transformed.x += sin(uTime * 1.25 + ip.x * 0.071 + ip.z * 0.043) * sway;
        transformed.z += cos(uTime * 1.05 + ip.z * 0.067 + ip.x * 0.031) * sway;
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`
        #include <common>
        varying vec3 vLocal;
        varying float vSeed;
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
        float fine = 1.0 - smoothstep(120.0, 520.0, vd);
        vec3 lp = vLocal + vSeed * 7.0;
        float leaf = vn(lp * 34.0) * 0.6 + vn(lp * 71.0) * 0.4;
        float clump = vn(lp * 9.0);
        diffuseColor.rgb *= mix(1.0, 0.78 + leaf * 0.44, fine) * (0.9 + clump * 0.2);
      `)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        #include <normal_fragment_maps>
        vec3 q3 = (vLocal + vSeed * 7.0) * 26.0;
        vec3 jn = vec3(vn(q3 + 1.3), vn(q3 + 5.7), vn(q3 + 9.1)) - 0.5;
        normal = normalize(normal + jn * 0.9 * fine);
      `);
  };
  return mat;
}

/**
 * Instanced forest scattered over green, gentle ground around a point, in clumps with clearings.
 * Returns { group, scatter(cx, cz), update(seconds), dispose() }.
 */
export function createForest({ count, groundAt, exaggeration, slopeAt, greenAt }) {
  const mat = foliageMaterial();
  const species = [
    { geo: [broadleaf(1.3), broadleaf(7.9), broadleaf(14.2)], share: 0.55, width: [0.7, 1.0], height: [6, 13] },
    { geo: [pine(2.2), pine(9.4)], share: 0.22, width: [0.42, 0.55], height: [9, 17] },
    { geo: [shrub(3.3), shrub(11.1)], share: 0.23, width: [1.0, 1.5], height: [1.6, 3.2] },
  ];
  // one mesh per (species, variant) so each stays a single draw call
  const meshes = [];
  species.forEach((sp) => {
    const per = Math.floor((count * sp.share) / sp.geo.length);
    sp.geo.forEach((geo) => {
      const mesh = new THREE.InstancedMesh(geo, mat, per);
      mesh.frustumCulled = false;
      mesh.castShadow = false; mesh.receiveShadow = false;
      meshes.push({ mesh, sp, cap: per });
    });
  });
  const group = new THREE.Group();
  meshes.forEach((e) => group.add(e.mesh));

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), eu = new THREE.Euler(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color();
  const rand = (a, b) => a + Math.random() * (b - a);

  const scatter = (cx, cz, maxR = 2400) => {
    const placed = meshes.map(() => 0);
    const full = () => meshes.every((e, i) => placed[i] >= e.cap);
    let tries = 0;
    const budget = count * 10;
    while (!full() && tries < budget) {
      tries++;
      const r = 70 + maxR * Math.random() ** 1.5;
      const a = Math.random() * Math.PI * 2;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      // woodland comes in stands with clearings between
      const dens = noise3(x * 0.004, 0.5, z * 0.004) * 0.7 + noise3(x * 0.02, 3.1, z * 0.02) * 0.3;
      if (Math.random() > Math.min(1, Math.max(0, (dens - 0.28) * 3))) continue;
      const h = groundAt(x, z);
      if (h < 4) continue;
      const slope = slopeAt(x, z);
      if (slope > 0.62 || !greenAt(x, z)) continue;

      // pines like cooler, higher ground; shrubs fill the understorey close by
      const pPine = Math.min(0.7, Math.max(0, (h - 250) / 900));
      const roll = Math.random();
      const si = roll < pPine ? 1 : (Math.random() < 0.3 ? 2 : 0);
      const sp = species[si];
      const candidates = meshes.map((e, i) => (e.sp === sp && placed[i] < e.cap ? i : -1)).filter((i) => i >= 0);
      if (!candidates.length) continue;
      const mi = candidates[Math.floor(Math.random() * candidates.length)];

      const height = rand(...sp.height) * (1 - Math.min(0.35, slope * 0.5)); // smaller on steeper ground
      const width = height * rand(...sp.width);
      pos.set(x, h * exaggeration - 0.3, z);
      eu.set((Math.random() - 0.5) * 0.06, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.06);
      q.setFromEuler(eu);
      scl.set(width, height, width);
      m.compose(pos, q, scl);
      const { mesh } = meshes[mi];
      mesh.setMatrixAt(placed[mi], m);
      const v = 0.78 + Math.random() * 0.4;
      const warm = Math.random();
      col.setRGB(v * (0.92 + warm * 0.2), v, v * (0.9 + (1 - warm) * 0.12));
      mesh.setColorAt(placed[mi], col);
      placed[mi]++;
    }
    meshes.forEach(({ mesh, cap }, i) => {
      for (let k = placed[i]; k < cap; k++) { m.makeScale(0, 0, 0); mesh.setMatrixAt(k, m); }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  };

  return {
    group,
    scatter,
    update(seconds) { const s = mat.userData.shader; if (s) s.uniforms.uTime.value = seconds; },
    dispose() { meshes.forEach(({ mesh }) => { mesh.geometry.dispose(); mesh.dispose(); }); mat.dispose(); },
  };
}
