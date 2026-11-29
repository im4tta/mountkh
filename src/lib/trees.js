import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// One tree: slim trunk + two overlapping crown blobs, smooth-shaded, colours baked as vertex colours
// (dark underside, lighter top). Instance colour only scales brightness per tree.
function treeGeometry() {
  const parts = [];
  const paint = (geo, bottom, top) => {
    const pos = geo.attributes.position;
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) { minY = Math.min(minY, pos.getY(i)); maxY = Math.max(maxY, pos.getY(i)); }
    const colors = new Float32Array(pos.count * 3);
    const cb = new THREE.Color(bottom), ct = new THREE.Color(top), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      c.copy(cb).lerp(ct, (pos.getY(i) - minY) / Math.max(1e-3, maxY - minY));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  };
  const trunk = new THREE.CylinderGeometry(0.09, 0.14, 0.55, 5, 1);
  trunk.translate(0, 0.275, 0);
  parts.push(paint(trunk, '#2a1d12', '#3a2a1a'));
  const crown = (r, x, y, z, sy, bottom, top) => {
    let g = new THREE.IcosahedronGeometry(r, 1);
    g.deleteAttribute('uv'); g.deleteAttribute('normal');
    g = mergeVertices(g);
    g.scale(1, sy, 1);
    g.translate(x, y, z);
    return paint(g, bottom, top);
  };
  parts.push(crown(0.5, 0, 0.95, 0, 0.95, '#12301a', '#4f8a36'));
  parts.push(crown(0.34, 0.2, 1.3, 0.08, 0.9, '#173a1f', '#63a042'));
  // merge manually (same attributes)
  parts.forEach((g) => g.deleteAttribute('uv'));
  const pos = [], col = [];
  parts.forEach((g) => {
    const idx = g.index;
    const p = g.attributes.position, c = g.attributes.color;
    const n = idx ? idx.count : p.count;
    for (let i = 0; i < n; i++) {
      const k = idx ? idx.getX(i) : i;
      pos.push(p.getX(k), p.getY(k), p.getZ(k));
      col.push(c.getX(k), c.getY(k), c.getZ(k));
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const merged = mergeVertices(geo, 0.02); // share vertices so the crowns shade smoothly
  merged.computeVertexNormals();
  return merged;
}

/**
 * Instanced forest scattered over green, gentle ground around a point.
 * One draw call; gives the foreground real depth and scale.
 */
export function createForest({ count, groundAt, exaggeration, slopeAt, greenAt }) {
  const geo = treeGeometry();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();

  const scatter = (cx, cz, maxR = 2400) => {
    let placed = 0;
    let tries = 0;
    while (placed < count && tries < count * 8) {
      tries++;
      const r = 50 + maxR * Math.random() ** 1.6;
      const a = Math.random() * Math.PI * 2;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      const h = groundAt(x, z);
      if (h < 4) continue;
      if (slopeAt(x, z) > 0.6 || !greenAt(x, z)) continue;
      const height = 6 + Math.random() * 9;
      const width = height * (0.5 + Math.random() * 0.25);
      pos.set(x, h * exaggeration - 0.4, z);
      e.set(0, Math.random() * Math.PI * 2, 0);
      q.setFromEuler(e);
      scl.set(width, height / 1.6, width);
      m.compose(pos, q, scl);
      mesh.setMatrixAt(placed, m);
      const v = 0.72 + Math.random() * 0.45;
      col.setRGB(v, v, v);
      mesh.setColorAt(placed, col);
      placed++;
    }
    for (let i = placed; i < count; i++) { m.makeScale(0, 0, 0); mesh.setMatrixAt(i, m); }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };

  return { mesh, scatter, dispose: () => { geo.dispose(); mat.dispose(); mesh.dispose(); } };
}
