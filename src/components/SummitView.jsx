import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import * as SunCalc from 'suncalc';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { createSky, phaseLabel, moonPhaseName, dirFromAzAlt } from '../lib/skyDome';
import { decodePng, canDecodePng } from '../lib/pngDecode';
import { StereoEffect } from 'three/examples/jsm/effects/StereoEffect.js';
import { Compass, Loader2, RotateCcw, X, Play, Pause, Mountain, Footprints, Sun, Moon, Sunrise, Sunset, MoveVertical, Radio, Smartphone, Glasses, LocateFixed, Film, TreeDeciduous, Flower2, Leaf } from 'lucide-react';
import { createOrientationTracker, requestWakeLock } from '../lib/orientation';
import SummitTargetCard from './SummitTargetCard';
import GifSheet from './GifSheet';
import { createTerrainMaterial, buildNormalCanvas } from '../lib/terrainShading';
import { createForest } from '../lib/trees';
import { encodeGif, drawCaption } from '../lib/gifRecorder';
import { elevationOf, haversine } from '../lib/utils';

const ZOOM = 12;
const GRID = 4;
const TILE = 256;
const SIZE = GRID * TILE;
const SAT_ZOOM = ZOOM + 1; // imagery one level sharper than the elevation grid
const SAT_GRID = GRID * 2;
const SAT_SIZE = SAT_GRID * TILE;
const MOBILE = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
const SEGMENTS = MOBILE ? 256 : 384;
// ground probes around the eye (metres) used to size the camera's near plane
const NEAR_PROBES = [[0, 0], ...Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4) * 300, Math.sin(k * Math.PI / 4) * 300]), ...Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4 + 0.4) * 900, Math.sin(k * Math.PI / 4 + 0.4) * 900])];
const EXAGGERATION = 1.35;
// Low coastal plains sit almost on the sea surface (y = 0) and z-fight with it from a distance:
// keep land a few metres above the water and the sea floor below it. The DEM gives the sea as <= 0.
const shoreLift = (h) => (h > 0.25 ? 3 : -4);
const EYE_HEIGHT = 6;
const TZ = 'Asia/Phnom_Penh';
const TZ_OFFSET_MIN = 7 * 60; // Cambodia, Thailand, Laos and Vietnam are all UTC+7, no DST
const EYE_MIN = 2;
const EYE_MAX = 3000;
const eyeFromSlider = (v) => EYE_MIN * (EYE_MAX / EYE_MIN) ** v; // log scale 0..1
const sliderFromEye = (m) => Math.log(m / EYE_MIN) / Math.log(EYE_MAX / EYE_MIN);
const localMinutesNow = () => {
  const d = new Date();
  return ((d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60 + TZ_OFFSET_MIN) % 1440 + 1440) % 1440;
};
// Date for a given local minute-of-day, on today's local date.
const dateForLocalMinutes = (min) => {
  const now = new Date();
  const local = new Date(now.getTime() + TZ_OFFSET_MIN * 60000);
  const midnightUtc = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - TZ_OFFSET_MIN * 60000;
  return new Date(midnightUtc + min * 60000);
};
const fmtTime = (date) => (date && !Number.isNaN(date.getTime())
  ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(date)
  : '—');
const fmtClock = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(Math.floor(min % 60)).padStart(2, '0')}`;

const DEM_URL = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
const SAT_URL = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;

function tileX(lon, z) { return Math.floor((lon + 180) / 360 * 2 ** z); }
function tileY(lat, z) { return Math.floor((1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z); }
function lonFromTile(x, z) { return x / 2 ** z * 360 - 180; }
function latFromTile(y, z) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI; }

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${url}`));
    img.src = url;
  });
}

// Read a DEM canvas's exact RGB bytes. A 2D canvas's getImageData is colour-managed
// on iOS Safari, which corrupts Terrarium-encoded heights. WebGL with colour-space
// conversion disabled returns the raw bytes on every browser.
let rawGl = null;
function readRawPixels(source) {
  const w = source.naturalWidth || source.width;
  const h = source.naturalHeight || source.height;
  if (!rawGl) rawGl = document.createElement('canvas').getContext('webgl', { premultipliedAlpha: false });
  const gl = rawGl;
  if (!gl) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); ctx.drawImage(source, 0, 0);
    return ctx.getImageData(0, 0, w, h).data;
  }
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const out = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
  gl.deleteFramebuffer(fb);
  gl.deleteTexture(tex);
  return out;
}

// Remove isolated spikes/holes left by bad DEM pixels (3x3 median-ish clamp).
function despike(heights) {
  const out = new Float32Array(heights);
  for (let y = 1; y < SIZE - 1; y++) {
    for (let x = 1; x < SIZE - 1; x++) {
      const i = y * SIZE + x;
      let min = Infinity, max = -Infinity, sum = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const v = heights[i + dy * SIZE + dx];
        if (v < min) min = v; if (v > max) max = v; sum += v;
      }
      const v = heights[i];
      if (v > max + 60 || v < min - 60 || v < -100 || v > 9000) out[i] = sum / 8;
    }
  }
  return out;
}

// Exact DEM bytes: pure-JS PNG decode where possible, WebGL readback otherwise.
async function loadDem(url) {
  if (canDecodePng) {
    try {
      const res = await fetch(url, { mode: 'cors' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const png = await decodePng(await res.arrayBuffer());
      if (png.width === TILE && png.height === TILE) return png.data;
    } catch (err) {
      console.warn('PNG decode fallback', err);
    }
  }
  return readRawPixels(await loadImage(url));
}

function sampleHeight(heights, px, py) {
  const x = Math.max(0, Math.min(SIZE - 1.001, px));
  const y = Math.max(0, Math.min(SIZE - 1.001, py));
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const i = y0 * SIZE + x0;
  const a = heights[i], b = heights[i + 1], c = heights[i + SIZE], d = heights[i + SIZE + 1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

function headingLabel(deg) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}

function sunVector(lat, lon, date = new Date()) {
  const pos = SunCalc.getPosition(date, lat, lon);
  return dirFromAzAlt(pos.azimuth, pos.altitude);
}

function contourSegments(heights, level, mPerPixel, exaggeration) {
  const step = 4;
  const points = [];
  const edge = (ax, ay, bx, by, ha, hb) => {
    if ((ha < level) === (hb < level)) return null;
    const t = (level - ha) / (hb - ha || 1);
    return [ax + (bx - ax) * t, ay + (by - ay) * t];
  };
  const toWorld = ([px, py]) => new THREE.Vector3(
    (px - SIZE / 2) * mPerPixel,
    level * exaggeration + 3,
    (py - SIZE / 2) * mPerPixel,
  );
  for (let y = 0; y < SIZE - step; y += step) {
    for (let x = 0; x < SIZE - step; x += step) {
      const h00 = heights[y * SIZE + x];
      const h10 = heights[y * SIZE + x + step];
      const h01 = heights[(y + step) * SIZE + x];
      const h11 = heights[(y + step) * SIZE + x + step];
      const crossings = [
        edge(x, y, x + step, y, h00, h10),
        edge(x + step, y, x + step, y + step, h10, h11),
        edge(x + step, y + step, x, y + step, h11, h01),
        edge(x, y + step, x, y, h01, h00),
      ].filter(Boolean);
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        points.push(toWorld(crossings[i]), toWorld(crossings[i + 1]));
      }
    }
  }
  return points;
}

function Reticle({ locked }) {
  return (
    <svg viewBox="0 0 48 48" className={`h-12 w-12 transition-transform duration-200 ${locked ? 'scale-125' : ''}`} aria-hidden="true">
      <circle cx="24" cy="24" r="20" fill="none" stroke="rgba(255,255,255,.35)" strokeWidth="2" />
      <circle cx="24" cy="24" r="20" fill="none" stroke={locked ? '#ff9d76' : '#fff'} strokeWidth="3" strokeLinecap="round"
        pathLength="100" strokeDasharray="100" className="reticle-ring" transform="rotate(-90 24 24)" />
      <circle cx="24" cy="24" r="1.8" fill="#fff" />
    </svg>
  );
}

export default function SummitView({ mountain, mountains = [], onJump, onClose, onDetails, t, lang }) {
  const mountRef = useRef(null);
  const labelsRef = useRef(null);
  const walkRef = useRef(null);
  const jumpRef = useRef(onJump);
  const stateRef = useRef({ yaw: 0, pitch: -6, fov: 70, auto: false, eye: EYE_HEIGHT, live: true, minutes: localMinutesNow(), gyroOn: false, gyro: null, gyroBase: null, yawOffset: 0, vr: false });
  const trackerRef = useRef(null);
  const releaseWakeRef = useRef(null);
  const rendererRef = useRef(null);
  const hudRef = useRef(null);
  const infoBuilderRef = useRef(null);
  const recRef = useRef(null);
  const gifDoneRef = useRef(null);
  const [status, setStatus] = useState('loading');
  const [auto, setAuto] = useState(false);
  const [walking, setWalking] = useState(false);
  const headingRef = useRef(null);
  const compassRef = useRef(null);
  const elevationRef = useRef(null);
  const sunRef = useRef(null);

  jumpRef.current = onJump;
  const [peakElev, setPeakElev] = useState(null);
  const [eyeSlider, setEyeSlider] = useState(sliderFromEye(EYE_HEIGHT));
  const [live, setLive] = useState(true);
  const [minutes, setMinutes] = useState(localMinutesNow());
  const [sky, setSky] = useState(null);
  const [panel, setPanel] = useState(null); // 'time' | null
  const [gyroOn, setGyroOn] = useState(false);
  const [vr, setVr] = useState(false);
  const [target, setTarget] = useState(null);
  const [pinned, setPinned] = useState(null);
  const [note, setNote] = useState('');
  const [locating, setLocating] = useState(false);
  const [gif, setGif] = useState(null);
  const [forestSpecies, setForestSpecies] = useState([]);

  useEffect(() => {
    if (!mountain || !mountRef.current) return;
    let disposed = false;
    let frame = 0;
    let renderer;

    const start = async () => {
      try {
        setStatus('loading');
        setTarget(null);
        setPinned(null);
        const z = ZOOM;
        const cx = tileX(mountain.lon, z);
        const cy = tileY(mountain.lat, z);
        const startX = cx - GRID / 2;
        const startY = cy - GRID / 2;

        const raw = new Float32Array(SIZE * SIZE);
        const satCanvas = document.createElement('canvas');
        satCanvas.width = satCanvas.height = SAT_SIZE;
        const satCtx = satCanvas.getContext('2d');
        satCtx.fillStyle = '#3d5a34';
        satCtx.fillRect(0, 0, SAT_SIZE, SAT_SIZE);

        const jobs = [];
        for (let row = 0; row < GRID; row++) {
          for (let col = 0; col < GRID; col++) {
            const x = Math.round(startX + col);
            const y = Math.round(startY + row);
            jobs.push(loadDem(DEM_URL(z, x, y)).then((px) => {
              for (let ty = 0; ty < TILE; ty++) {
                const rowOff = (row * TILE + ty) * SIZE + col * TILE;
                for (let tx = 0; tx < TILE; tx++) {
                  const k = (ty * TILE + tx) * 4;
                  raw[rowOff + tx] = px[k] * 256 + px[k + 1] + px[k + 2] / 256 - 32768;
                }
              }
            }));
          }
        }
        // Imagery: a missing tile only leaves a patch of the base colour, it never aborts the view.
        for (let row = 0; row < SAT_GRID; row++) {
          for (let col = 0; col < SAT_GRID; col++) {
            const x = startX * 2 + col;
            const y = startY * 2 + row;
            jobs.push(loadImage(SAT_URL(SAT_ZOOM, x, y)).then((img) => { satCtx.drawImage(img, col * TILE, row * TILE, TILE, TILE); }).catch(() => {}));
          }
        }
        await Promise.all(jobs);
        if (disposed) return;

        const heights = despike(raw);

        const gridCenterLon = lonFromTile(startX + GRID / 2, z);
        const gridCenterLat = latFromTile(startY + GRID / 2, z);
        const mPerPixel = 156543.03392 * Math.cos(mountain.lat * Math.PI / 180) / 2 ** z;
        const worldWidth = SIZE * mPerPixel;
        const toLocal = (lat, lon) => ({
          x: (lon - gridCenterLon) * 111320 * Math.cos(lat * Math.PI / 180),
          z: -(lat - gridCenterLat) * 110540,
        });
        const { x: peakX, z: peakZ } = toLocal(mountain.lat, mountain.lon);

        const px = Math.max(0, Math.min(SIZE - 1, SIZE / 2 + peakX / mPerPixel));
        const py = Math.max(0, Math.min(SIZE - 1, SIZE / 2 + peakZ / mPerPixel));
        // Snap to the highest DEM point within ~250 m: listed coordinates are often slightly off the top.
        let bestX = px, bestY = py, demElev = sampleHeight(heights, px, py);
        const r = mountain.noSnap ? 0 : Math.ceil(250 / mPerPixel);
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > r * r) continue;
          const hh = sampleHeight(heights, px + dx, py + dy);
          if (hh > demElev) { demElev = hh; bestX = px + dx; bestY = py + dy; }
        }
        const summitX = (bestX - SIZE / 2) * mPerPixel;
        const summitZ = (bestY - SIZE / 2) * mPerPixel;
        const elev = demElev;
        const elevOffset = (elevationOf(mountain) || 0) > 0 ? elevationOf(mountain) - demElev : 0;
        setPeakElev(Math.round(elevationOf(mountain) || demElev));

        const geometry = new THREE.PlaneGeometry(worldWidth, worldWidth, SEGMENTS, SEGMENTS);
        geometry.rotateX(-Math.PI / 2);
        const position = geometry.attributes.position;
        for (let i = 0; i < position.count; i++) {
          const x = position.getX(i);
          const z = position.getZ(i);
          const h = sampleHeight(heights, SIZE / 2 + x / mPerPixel, SIZE / 2 + z / mPerPixel);
          position.setY(i, h * EXAGGERATION + shoreLift(h));
        }
        geometry.computeVertexNormals();

        const texture = new THREE.CanvasTexture(satCanvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        const shading = createTerrainMaterial({ map: texture, normalCanvas: buildNormalCanvas(heights, SIZE, mPerPixel, EXAGGERATION) });
        const material = shading.material;
        const terrain = new THREE.Mesh(geometry, material);

        const scene = new THREE.Scene();
        scene.fog = new THREE.FogExp2(0xb9d3e3, 1.75 / (worldWidth * 0.55));
        const skyDome = createSky(worldWidth * 1.4);
        scene.add(skyDome.group);
        scene.background = new THREE.Color(0x0a1426);
        scene.add(terrain);
        const ambient = new THREE.HemisphereLight(0xdceaff, 0x5a4a35, 1.25);
        scene.add(ambient);

        // Real sun position for the current date/time at the peak.
        const sun = new THREE.DirectionalLight(0xfff3dd, 1.5);
        sun.castShadow = true;
        sun.shadow.mapSize.set(MOBILE ? 1024 : 2048, MOBILE ? 1024 : 2048);
        const shadowExtent = worldWidth * 0.55;
        sun.shadow.camera.left = -shadowExtent;
        sun.shadow.camera.right = shadowExtent;
        sun.shadow.camera.top = shadowExtent;
        sun.shadow.camera.bottom = -shadowExtent;
        sun.shadow.camera.near = 1;
        sun.shadow.camera.far = worldWidth * 3;
        sun.shadow.bias = -0.0004;
        scene.add(sun);
        scene.add(sun.target);
        const moonLight = new THREE.DirectionalLight(0xaabbee, 0);
        moonLight.target.position.set(summitX, 0, summitZ);
        scene.add(moonLight);
        scene.add(moonLight.target);
        sun.target.position.set(summitX, 0, summitZ);
        terrain.receiveShadow = true;
        sunRef.current = sun;

        // Real water shader (Three.js Water) at sea level.
        const normals = new THREE.TextureLoader().load('/textures/waternormals.jpg');
        normals.wrapS = normals.wrapT = THREE.RepeatWrapping;
        const waterGeo = new THREE.PlaneGeometry(worldWidth, worldWidth);
        waterGeo.rotateX(-Math.PI / 2);
        const water = new Water(waterGeo, {
          textureWidth: MOBILE ? 256 : 512,
          textureHeight: MOBILE ? 256 : 512,
          waterNormals: normals,
          sunDirection: sunVector(mountain.lat, mountain.lon),
          sunColor: 0xffe6bd,
          waterColor: 0x1f5e6b,
          distortionScale: 2.4,
          alpha: 0.86,
          fog: true,
        });
        water.position.y = 0;
        let minH = Infinity;
        for (let i = 0; i < heights.length; i += 7) if (heights[i] < minH) minH = heights[i];
        water.visible = minH < 12; // inland views never see the sea: skip its extra render pass
        scene.add(water);

        // Elevation contour at the elevation of the current spot.
        const levelGroup = new THREE.Group();
        scene.add(levelGroup);
        let levelLine = null;
        let lastLevel = Math.round(elev);
        const setLevelLine = (level) => {
          if (levelLine) {
            levelGroup.remove(levelLine);
            levelLine.geometry.dispose();
            levelLine.material.dispose();
          }
          const pts = contourSegments(heights, level - elevOffset, mPerPixel, EXAGGERATION);
          if (!pts.length) { levelLine = null; return; }
          levelLine = new THREE.LineSegments(
            new THREE.BufferGeometry().setFromPoints(pts),
            new THREE.LineBasicMaterial({ color: 0xf2b24c, transparent: true, opacity: 0.9 }),
          );
          levelGroup.add(levelLine);
        };
        setLevelLine(elev);

        const camera = new THREE.PerspectiveCamera(stateRef.current.fov, 1, 2, worldWidth * 3);
        camera.rotation.order = 'YXZ';
        camera.position.set(summitX, elev * EXAGGERATION + shoreLift(elev) + stateRef.current.eye, summitZ);
        const groundAt = (x, z) => sampleHeight(heights, SIZE / 2 + x / mPerPixel, SIZE / 2 + z / mPerPixel);
        const surfaceAt = (x, z) => { const h = groundAt(x, z); return h * EXAGGERATION + shoreLift(h); }; // rendered ground height
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();

        // Forest canopy on green, gentle ground around the viewpoint
        const maskSize = 512;
        const maskCanvas = document.createElement('canvas');
        maskCanvas.width = maskCanvas.height = maskSize;
        const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
        maskCtx.drawImage(satCanvas, 0, 0, maskSize, maskSize);
        const mask = maskCtx.getImageData(0, 0, maskSize, maskSize).data;
        const greenAt = (x, zz) => {
          const mx = Math.floor(((x + worldWidth / 2) / worldWidth) * maskSize);
          const my = Math.floor(((zz + worldWidth / 2) / worldWidth) * maskSize);
          if (mx < 0 || my < 0 || mx >= maskSize || my >= maskSize) return false;
          const k = (my * maskSize + mx) * 4;
          const r = mask[k], g = mask[k + 1], b = mask[k + 2];
          return g > r * 1.03 && g > b * 1.04 && (r + g + b) / 3 < 160;
        };
        const slopeAt = (x, zz) => Math.hypot(groundAt(x + 30, zz) - groundAt(x - 30, zz), groundAt(x, zz + 30) - groundAt(x, zz - 30)) / 60;
        const forest = createForest({ count: MOBILE ? 4500 : 9000, groundAt, surfaceAt, exaggeration: EXAGGERATION, slopeAt, greenAt, province: mountain.province, elevation: elev, seedKey: mountain.id });
        setForestSpecies(forest.species);
        forest.scatter(camera.position.x, camera.position.z);
        scene.add(forest.group);
        let forestAt = { x: camera.position.x, z: camera.position.z };

        // Nearby peaks: the 10 closest get full labels, the rest are dots that expand when pointed at.
        const labelData = [];
        const nearby = mountains
          .filter((m) => m.id !== mountain.id && Number.isFinite(m.lat) && Number.isFinite(m.lon))
          .map((m) => ({ m, d: haversine(mountain.lat, mountain.lon, m.lat, m.lon) }))
          .filter((item) => item.d <= 35000)
          .sort((a, b) => a.d - b.d)
          .slice(0, 45);
        nearby.forEach(({ m, d }, rank) => {
          const local = toLocal(m.lat, m.lon);
          const ppx = SIZE / 2 + local.x / mPerPixel;
          const ppy = SIZE / 2 + local.z / mPerPixel;
          if (ppx < 0 || ppx >= SIZE || ppy < 0 || ppy >= SIZE) return;
          const h = sampleHeight(heights, ppx, ppy);
          const vec = new THREE.Vector3(local.x, h * EXAGGERATION + 40, local.z);
          const el = document.createElement('button');
          el.type = 'button';
          el.className = `summit-peak-label${rank >= 10 ? ' is-dot' : ''}`;
          const name = document.createElement('strong');
          name.textContent = m._name || m.name || '';
          const meta = document.createElement('small');
          meta.textContent = `${elevationOf(m) ? `${elevationOf(m).toLocaleString()} m` : '—'} · ${(d / 1000).toFixed(1)} km`;
          el.append(name, meta);
          const entry = { vec, el, m, local, rank, dot: rank >= 10, isTarget: false };
          el.addEventListener('click', (event) => { event.stopPropagation(); setPinned(buildInfo(entry)); });
          const projectedInitial = vec.clone().project(camera);
          el.style.transform = `translate(-50%, -50%) translate(${(projectedInitial.x * 0.5 + 0.5) * window.innerWidth}px, ${(-projectedInitial.y * 0.5 + 0.5) * window.innerHeight}px)`;
          labelsRef.current?.appendChild(el);
          labelData.push(entry);
        });

        // Info about a peak relative to where the camera is right now.
        const buildInfo = (entry) => {
          const dx = entry.local.x - camera.position.x;
          const dz = entry.local.z - camera.position.z;
          const dist = Math.hypot(dx, dz);
          const bearing = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
          const elevPeak = elevationOf(entry.m) || null;
          const eyeAlt = groundAt(camera.position.x, camera.position.z) + elevOffset + stateRef.current.eye;
          const rel = elevPeak != null ? elevPeak - eyeAlt : null;
          // Straight line from the eye to the summit: is it blocked by terrain?
          let hidden = false;
          const steps = 36;
          for (let i = 1; i < steps; i++) {
            const f = i / steps;
            const rx = camera.position.x + (entry.vec.x - camera.position.x) * f;
            const rz = camera.position.z + (entry.vec.z - camera.position.z) * f;
            const ry = camera.position.y + (entry.vec.y - camera.position.y) * f;
            if (groundAt(rx, rz) * EXAGGERATION > ry + 3) { hidden = true; break; }
          }
          return {
            m: entry.m, dist, bearing, dir: headingLabel(bearing), elev: elevPeak, rel, hidden,
            vAngle: rel != null ? (Math.atan2(rel, dist) * 180) / Math.PI : null,
          };
        };
        infoBuilderRef.current = buildInfo;

        renderer = new THREE.WebGLRenderer({ antialias: !MOBILE || window.devicePixelRatio < 2, powerPreference: 'high-performance' });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, MOBILE ? 1.75 : 2));
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.9;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFShadowMap;
        renderer.shadowMap.autoUpdate = false; // the sun and terrain are static between sun updates
        renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;touch-action:none;cursor:grab';
        texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        mountRef.current.appendChild(renderer.domElement);
        rendererRef.current = renderer;
        renderer.domElement.style.opacity = '0';
        renderer.domElement.style.transition = 'opacity 700ms ease-out';
        requestAnimationFrame(() => requestAnimationFrame(() => { renderer.domElement.style.opacity = '1'; }));
        const stereo = new StereoEffect(renderer);

        const resize = () => {
          if (!mountRef.current) return;
          const w = mountRef.current.clientWidth;
          const h = mountRef.current.clientHeight;
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        };
        resize();
        window.addEventListener('resize', resize);

        const raycaster = new THREE.Raycaster();
        const ndc = new THREE.Vector2();
        const projected = new THREE.Vector3();
        let dragging = false;
        let lastX = 0, lastY = 0, pointerStartX = 0, pointerStartY = 0, moved = 0;
        const pointers = new Map();
        let pinchDist = 0;
        let velYaw = 0, velPitch = 0;
        const setFov = (fov) => {
          stateRef.current.fov = Math.max(30, Math.min(95, fov));
        };
        const down = (e) => {
          if (recRef.current) return;
          pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          renderer.domElement.setPointerCapture?.(e.pointerId);
          if (pointers.size === 2) {
            const [a, b] = [...pointers.values()];
            pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
            moved = 999;
            return;
          }
          dragging = true; moved = 0; velYaw = velPitch = 0;
          lastX = pointerStartX = e.clientX; lastY = pointerStartY = e.clientY;
          renderer.domElement.style.cursor = 'grabbing';
        };
        const move = (e) => {
          if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pointers.size === 2) {
            const [a, b] = [...pointers.values()];
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            if (pinchDist) setFov(stateRef.current.fov * (pinchDist / d));
            pinchDist = d;
            return;
          }
          if (!dragging) return;
          const dx = e.clientX - lastX;
          const dy = e.clientY - lastY;
          lastX = e.clientX; lastY = e.clientY;
          moved += Math.abs(dx) + Math.abs(dy);
          if (walkRef.current) { walkRef.current = null; setWalking(false); }
          const k = stateRef.current.fov / 74;
          const dYaw = -dx * 0.2 * k;
          const dPitch = -dy * 0.15 * k;
          if (stateRef.current.gyroOn) { stateRef.current.yawOffset += dYaw; return; }
          stateRef.current.yaw += dYaw;
          stateRef.current.pitch = Math.max(-80, Math.min(80, stateRef.current.pitch + dPitch));
          velYaw = dYaw * 60; velPitch = dPitch * 60;
        };
        const up = (e) => {
          pointers.delete(e.pointerId);
          if (pointers.size) return;
          pinchDist = 0;
          if (!dragging) return;
          dragging = false;
          renderer.domElement.style.cursor = 'grab';
          if (moved > 8 || Math.abs(e.clientX - pointerStartX) + Math.abs(e.clientY - pointerStartY) > 8) return;
          velYaw = velPitch = 0;
          if (stateRef.current.gyroOn || stateRef.current.vr) return;
          const rect = renderer.domElement.getBoundingClientRect();
          ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(ndc, camera);
          const hit = raycaster.intersectObject(terrain, false)[0];
          if (!hit) return;
          const from = camera.position.clone();
          const to = hit.point.clone();
          const dist = Math.hypot(to.x - from.x, to.z - from.z);
          const dur = Math.max(1200, Math.min(9000, (dist / 90) * 1000));
          const yaw = Math.atan2(-(to.x - from.x), -(to.z - from.z)) * 180 / Math.PI;
          walkRef.current = { from, to, start: performance.now(), dur, yaw, yawFrom: stateRef.current.yaw };
          stateRef.current.auto = false;
          setAuto(false);
          setWalking(true);
        };
        const wheel = (e) => {
          e.preventDefault();
          setFov(stateRef.current.fov + e.deltaY * 0.03);
        };
        renderer.domElement.addEventListener('pointerdown', down);
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
        renderer.domElement.addEventListener('wheel', wheel, { passive: false });

        const view = { yaw: stateRef.current.yaw, pitch: stateRef.current.pitch };
        let last = performance.now();
        let sunTimer = 1;
        let lastSkyKey = '';
        const refreshSun = () => {
          const st = stateRef.current;
          if (st.live) st.minutes = localMinutesNow();
          const date = dateForLocalMinutes(st.minutes);
          const info = skyDome.update(date, mountain.lat, mountain.lon);
          const sv = info.sunDir;
          sun.position.copy(sv).multiplyScalar(worldWidth * 0.8).add(sun.target.position);
          sun.color.copy(info.light);
          sun.intensity = info.sun;
          sun.visible = info.sun > 0.01;
          renderer.shadowMap.needsUpdate = true;
          moonLight.position.copy(info.moonDir).multiplyScalar(worldWidth * 0.8).add(moonLight.target.position);
          moonLight.intensity = info.moonUp ? 0.15 + 0.45 * info.moonFrac * info.night : 0;
          ambient.color.copy(info.zenith).lerp(new THREE.Color(0xffffff), 0.55);
          ambient.intensity = info.amb;
          scene.fog.color.copy(info.horizon);
          scene.background.copy(info.horizon);
          renderer.toneMappingExposure = 0.85 + info.night * 0.25;
          water.material.uniforms.sunDirection.value.copy(info.altDeg > 0 ? sv : info.moonDir);
          water.material.uniforms.sunColor.value.copy(info.altDeg > 0 ? info.light : new THREE.Color(0x8899bb));
          const key = `${Math.floor(st.minutes)}|${st.live}`;
          if (key !== lastSkyKey) {
            lastSkyKey = key;
            const times = SunCalc.getTimes(date, mountain.lat, mountain.lon);
            setSky({
              time: fmtClock(st.minutes),
              phase: phaseLabel(info.altDeg, info.rising),
              isNight: info.altDeg < -6,
              sunAlt: Math.round(info.altDeg),
              sunrise: fmtTime(times.sunrise),
              sunset: fmtTime(times.sunset),
              moon: moonPhaseName(info.moonPhase),
              moonPct: Math.round(info.moonFrac * 100),
              moonUp: info.moonUp,
            });
            if (st.live) setMinutes(st.minutes);
          }
        };
        refreshSun();
        // ---- 360 GIF capture: one frame per loop pass, camera stepped deterministically
        const cap = document.createElement('canvas');
        const capCtx = cap.getContext('2d', { willReadFrequently: true });
        const captionName = mountain._name || '';
        const captionElev = Math.round(elevationOf(mountain) || demElev);
        const captureFrame = (rec) => {
          const src = renderer.domElement;
          const w = src.height > src.width ? 320 : 440;
          const h = Math.round((w * src.height) / src.width / 2) * 2;
          if (cap.width !== w || cap.height !== h) { cap.width = w; cap.height = h; }
          capCtx.drawImage(src, 0, 0, w, h);
          drawCaption(capCtx, w, h, captionName, captionElev);
          rec.w = w; rec.h = h;
          return capCtx.getImageData(0, 0, w, h).data;
        };
        const perf = { sum: 0, n: 0, dpr: renderer.getPixelRatio() };
        const aim = { candId: null, since: 0, lockedId: null, missAt: 0, losCheck: 0 };
        const qInv = new THREE.Quaternion();
        const toVec = new THREE.Vector3();
        const loop = (now) => {
          forest.update(now / 1000);
          if (disposed) return;
          const dt = Math.min((now - last) / 1000, 0.1);
          last = now;
          const sref = stateRef.current;
          const rec = recRef.current;
          if (rec && !rec.armed) { rec.startYaw = view.yaw; sref.yaw = view.yaw; rec.armed = true; }
          if (sref.gyroOn && sref.gyro && !rec) {
            const g = sref.gyro;
            if (!g.absolute && sref.gyroBase == null) sref.gyroBase = sref.yaw - g.yaw;
            const want = g.yaw + (g.absolute ? 0 : sref.gyroBase) + sref.yawOffset;
            sref.yaw += ((want - sref.yaw + 540) % 360) - 180;
            sref.pitch = g.pitch;
          }
          if (stateRef.current.auto) stateRef.current.yaw += dt * 8;
          if (!dragging && (Math.abs(velYaw) > 0.01 || Math.abs(velPitch) > 0.01)) {
            stateRef.current.yaw += velYaw * dt;
            stateRef.current.pitch = Math.max(-80, Math.min(80, stateRef.current.pitch + velPitch * dt));
            const decay = Math.exp(-dt * 5);
            velYaw *= decay; velPitch *= decay;
          }
          sunTimer += dt;
          if (sunTimer >= 1 || stateRef.current.skyDirty) { sunTimer = 0; stateRef.current.skyDirty = false; refreshSun(); }
          if (water.visible) water.material.uniforms.time.value += dt * 0.35;
          skyDome.tick(dt);

          // Adaptive resolution: hold a smooth frame rate by trading pixels, not motion
          perf.sum += dt; perf.n += 1;
          if (perf.n >= 30) {
            const avg = perf.sum / perf.n;
            const maxDpr = stateRef.current.maxDpr || Math.min(window.devicePixelRatio, MOBILE ? 1.75 : 2);
            let next = perf.dpr;
            if (avg > 0.027) next = Math.max(0.8, perf.dpr - 0.15);
            else if (avg < 0.019) next = Math.min(maxDpr, perf.dpr + 0.1);
            if (!window.__fixedDpr && Math.abs(next - perf.dpr) > 0.01) { perf.dpr = next; renderer.setPixelRatio(next); }
            perf.sum = 0; perf.n = 0;
          }

          const walk = walkRef.current;
          if (walk) {
            const p = Math.min(1, (now - walk.start) / walk.dur);
            const eased = p * p * (3 - 2 * p);
            camera.position.x = walk.from.x + (walk.to.x - walk.from.x) * eased;
            camera.position.z = walk.from.z + (walk.to.z - walk.from.z) * eased;
            let dYaw = ((walk.yaw - walk.yawFrom) % 360 + 540) % 360 - 180;
            stateRef.current.yaw = walk.yawFrom + dYaw * Math.min(1, p * 3);
            if (p >= 1) {
              walkRef.current = null; setWalking(false);
              if (Math.hypot(camera.position.x - forestAt.x, camera.position.z - forestAt.z) > 500) {
                forestAt = { x: camera.position.x, z: camera.position.z };
                forest.scatter(forestAt.x, forestAt.z);
              }
            }
          }

          // Keep the eye above the ground (smoothed so slopes don't jitter).
          const targetY = surfaceAt(camera.position.x, camera.position.z) + stateRef.current.eye;
          camera.position.y += (targetY - camera.position.y) * Math.min(1, dt * 10);
          const floorY = surfaceAt(camera.position.x, camera.position.z) + EYE_MIN;
          if (camera.position.y < floorY) camera.position.y = floorY;

          // Depth precision: push the near plane out when the eye is high above everything nearby,
          // so distant shorelines and water don't flicker. Clearance checks the ground around the eye
          // (and leaves room for treetops), so nothing close is ever clipped.
          {
            let top = -Infinity;
            for (const [ox, oz] of NEAR_PROBES) top = Math.max(top, surfaceAt(camera.position.x + ox, camera.position.z + oz));
            const clearance = camera.position.y - top - 45;
            const near = Math.min(400, Math.max(2, clearance * 0.3));
            if (Math.abs(near - camera.near) > camera.near * 0.15) { camera.near = near; camera.updateProjectionMatrix(); }
          }

          // Ease view angles and zoom toward their targets for smooth motion.
          const ease = 1 - Math.exp(-dt * (stateRef.current.gyroOn ? 40 : 14));
          if (rec) { view.yaw = stateRef.current.yaw; view.pitch = stateRef.current.pitch; } else {
            view.yaw += (stateRef.current.yaw - view.yaw) * ease;
            view.pitch += (stateRef.current.pitch - view.pitch) * ease;
          }
          if (Math.abs(stateRef.current.fov - camera.fov) > 0.01) {
            camera.fov += (stateRef.current.fov - camera.fov) * ease;
            camera.updateProjectionMatrix();
          }
          camera.rotation.set(-view.pitch * Math.PI / 180, view.yaw * Math.PI / 180, 0, 'YXZ');
          skyDome.followCamera(camera);
          if (stateRef.current.vr) stereo.render(scene, camera); else renderer.render(scene, camera);

          if (rec && rec.armed) {
            rec.frames.push(captureFrame(rec));
            const n = rec.frames.length;
            if (n >= rec.total) { recRef.current = null; gifDoneRef.current?.(rec); }
            else {
              stateRef.current.yaw = rec.startYaw - (n / rec.total) * 360; // clockwise turn, seamless loop
              setGif((g) => (g && g.phase === 'recording' ? { ...g, n } : g));
            }
          }

          // ---- Point-and-identify: which peak is closest to the view centre?
          // Tall, narrow target zone: aiming anywhere along a peak's slope counts, sideways must be closer.
          qInv.copy(camera.quaternion).invert();
          const reachX = Math.max(3, camera.fov * 0.075);
          const reachY = reachX * 2.6;
          let cand = null, candScore = 1;
          labelData.forEach((entry) => {
            toVec.copy(entry.vec).sub(camera.position).normalize().applyQuaternion(qInv);
            if (toVec.z >= 0) return; // behind the camera
            const score = Math.hypot(((Math.atan2(toVec.x, -toVec.z) * 180) / Math.PI) / reachX, ((Math.asin(toVec.y) * 180) / Math.PI) / reachY);
            if (score < candScore) { candScore = score; cand = entry; }
          });
          if (cand) {
            aim.missAt = 0;
            if (aim.candId !== cand.m.id) { aim.candId = cand.m.id; aim.since = now; }
            const progress = aim.lockedId === cand.m.id ? 1 : Math.min(1, (now - aim.since) / 280);
            if (hudRef.current) hudRef.current.style.setProperty('--p', progress.toFixed(3));
            if (progress >= 1 && aim.lockedId !== cand.m.id) {
              aim.lockedId = cand.m.id;
              setPinned(null);
              setTarget(buildInfo(cand));
            }
          } else {
            aim.candId = null;
            if (hudRef.current) hudRef.current.style.setProperty('--p', '0');
            if (aim.lockedId != null) {
              if (!aim.missAt) aim.missAt = now;
              if (now - aim.missAt > 500) { aim.lockedId = null; setTarget(null); }
            }
          }

          const groundRound = Math.round(groundAt(camera.position.x, camera.position.z) + elevOffset);
          if (Math.abs(groundRound - lastLevel) > 20) { lastLevel = groundRound; setLevelLine(groundRound); }
          if (elevationRef.current) elevationRef.current.textContent = `${groundRound.toLocaleString()} m`;

          const vw = renderer.domElement.clientWidth;
          const vh = renderer.domElement.clientHeight;
          labelData.forEach((entry) => {
            const { vec, el } = entry;
            const isTarget = aim.lockedId === entry.m.id;
            if (isTarget !== entry.isTarget) {
              entry.isTarget = isTarget;
              el.classList.toggle('is-target', isTarget);
              el.classList.toggle('is-dot', !isTarget && entry.dot);
            }
            projected.copy(vec).project(camera);
            if (projected.z < -1 || projected.z > 1 || Math.abs(projected.x) > 1.05 || Math.abs(projected.y) > 1.05) {
              el.style.display = 'none';
              return;
            }
            el.style.display = 'flex';
            el.style.transform = `translate(-50%, -50%) translate(${(projected.x * 0.5 + 0.5) * vw}px, ${(-projected.y * 0.5 + 0.5) * vh}px)`;
          });

          // Camera yaw is counter-clockwise; compass heading is clockwise from north.
          const h = Math.round(((-view.yaw % 360) + 360) % 360) % 360;
          if (headingRef.current) headingRef.current.textContent = `${headingLabel(h)} · ${h}°`;
          if (compassRef.current) compassRef.current.style.transform = `rotate(${-h}deg)`;
          frame = requestAnimationFrame(loop);
        };
        frame = requestAnimationFrame(loop);
        setStatus('ready');

        return () => {
          rendererRef.current = null;
          infoBuilderRef.current = null;
          window.removeEventListener('resize', resize);
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', up);
          renderer.domElement.removeEventListener('pointerdown', down);
          renderer.domElement.removeEventListener('wheel', wheel);
          cancelAnimationFrame(frame);
          walkRef.current = null;
          labelData.forEach(({ el }) => el.remove());
          if (labelsRef.current) labelsRef.current.innerHTML = '';
          if (levelLine) { levelLine.geometry.dispose(); levelLine.material.dispose(); }
          water.geometry.dispose();
          water.material.dispose();
          skyDome.dispose();
          normals.dispose();
          geometry.dispose();
          shading.dispose();
          texture.dispose();
          forest.dispose();
          renderer.dispose();
          if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
        };
      } catch (err) {
        console.error('Summit view failed', err);
        if (!disposed) setStatus('error');
      }
    };

    const cleanupPromise = start();
    return () => { disposed = true; cleanupPromise.then((fn) => fn && fn()); };
  }, [mountain, mountains]);

  const toggleAuto = () => {
    stateRef.current.auto = !stateRef.current.auto;
    setAuto(stateRef.current.auto);
  };
  const reset = () => {
    stateRef.current.yaw = 0;
    stateRef.current.pitch = -6;
    stateRef.current.fov = 70;
    stateRef.current.eye = EYE_HEIGHT;
    setEyeSlider(sliderFromEye(EYE_HEIGHT));
  };
  const onEye = (v) => {
    setEyeSlider(v);
    stateRef.current.eye = eyeFromSlider(v);
  };
  const onTime = (min) => {
    setLive(false);
    setMinutes(min);
    stateRef.current.live = false;
    stateRef.current.minutes = min;
    stateRef.current.skyDirty = true;
  };
  const goLive = () => {
    setLive(true);
    stateRef.current.live = true;
    stateRef.current.skyDirty = true;
  };
  const noteTimer = useRef(0);
  const showNote = (msg) => {
    setNote(msg);
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(''), 6000);
  };
  const stopGyro = () => {
    trackerRef.current?.stop();
    const sref = stateRef.current;
    sref.gyroOn = false; sref.gyro = null; sref.gyroBase = null;
    setGyroOn(false);
    releaseWakeRef.current?.(); releaseWakeRef.current = null;
  };
  // Must run straight from a tap: iOS asks for motion permission on the first await.
  const startGyro = async () => {
    if (!trackerRef.current) {
      trackerRef.current = createOrientationTracker((sample) => {
        const sref = stateRef.current;
        sref.gyro = sample;
        sref.sensorSeen = true;
        if (!sample.absolute && !sref.warnedRelative) { sref.warnedRelative = true; showNote(t('vrNoCompass')); }
      });
    }
    const result = await trackerRef.current.start();
    if (result === 'denied') { showNote(t('vrDenied')); return false; }
    if (result === 'unsupported') { showNote(t('vrNoSensor')); return false; }
    const sref = stateRef.current;
    sref.gyro = null; sref.gyroBase = null; sref.yawOffset = 0; sref.sensorSeen = false; sref.warnedRelative = false;
    sref.gyroOn = true;
    setGyroOn(true);
    releaseWakeRef.current = await requestWakeLock();
    setTimeout(() => { if (stateRef.current.gyroOn && !stateRef.current.sensorSeen) { stopGyro(); showNote(t('vrNoSensor')); } }, 2500);
    return true;
  };
  const toggleGyro = () => (stateRef.current.gyroOn ? stopGyro() : startGyro());
  const enterVr = async () => {
    if (!stateRef.current.gyroOn) startGyro();
    const sref = stateRef.current;
    sref.vrFov = sref.fov; sref.fov = 88; sref.vr = true;
    setVr(true); setPanel(null);
    sref.maxDpr = 1.25;
    rendererRef.current?.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
    try { await document.documentElement.requestFullscreen?.(); } catch { /* not allowed (iOS Safari) */ }
    try { await screen.orientation?.lock?.('landscape'); } catch { /* not supported */ }
  };
  const exitVr = () => {
    const sref = stateRef.current;
    sref.vr = false; sref.fov = sref.vrFov || 70;
    setVr(false);
    sref.maxDpr = undefined;
    rendererRef.current?.setPixelRatio(Math.min(window.devicePixelRatio, MOBILE ? 1.75 : 2));
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    try { screen.orientation?.unlock?.(); } catch { /* ignore */ }
  };
  const locateMe = () => {
    if (!navigator.geolocation) { showNote(t('vrLocFail')); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        jumpRef.current?.({ id: 'me', _name: t('vrHere'), lat: pos.coords.latitude, lon: pos.coords.longitude, noSnap: true, fcode: 'PT', country: 'KH', province: '' });
      },
      () => { setLocating(false); showNote(t('vrLocFail')); },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  };
  useEffect(() => () => {
    trackerRef.current?.stop();
    releaseWakeRef.current?.();
    clearTimeout(noteTimer.current);
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    try { screen.orientation?.unlock?.(); } catch { /* ignore */ }
  }, []);
  gifDoneRef.current = async (rec) => {
    setGif({ phase: 'encoding', n: 0, total: rec.frames.length });
    try {
      const blob = await encodeGif(rec.frames, {
        width: rec.w, height: rec.h, fps: 10,
        onProgress: (n) => setGif((g) => (g && g.phase === 'encoding' ? { ...g, n } : g)),
      });
      setGif({ phase: 'done', url: URL.createObjectURL(blob), blob, size: blob.size });
    } catch (err) {
      console.error('GIF failed', err);
      setGif({ phase: 'error' });
    }
  };
  const startGif = () => {
    if (recRef.current || gif) return;
    const sref = stateRef.current;
    sref.auto = false; setAuto(false);
    walkRef.current = null; setWalking(false);
    setPanel(null);
    recRef.current = { frames: [], total: 40, armed: false, startYaw: 0 };
    setGif({ phase: 'recording', n: 0, total: 40 });
  };
  const cancelGif = () => { recRef.current = null; setGif(null); };
  const closeGif = () => setGif(null);
  const shown = pinned || target;
  const dockBtn = (on) => `grid h-11 w-11 place-items-center rounded-full transition-colors ${on ? 'bg-[#7ea6ff] text-[#0a1230]' : 'bg-white/10 hover:bg-white/20'}`;
  const eyeM = eyeFromSlider(eyeSlider);
  const eyeLabel = eyeM >= 1000 ? `${(eyeM / 1000).toFixed(1)} km` : `${Math.round(eyeM)} m`;
  const glass = 'border border-white/15 bg-black/45 backdrop-blur-md';

  return (
    <div className="fixed inset-0 z-[1100] bg-[#0d1512] text-white">
      <div ref={mountRef} className="absolute inset-0" />

      {status === 'loading' && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-[#0d1512]">
          <div className="text-center">
            <Loader2 className="mx-auto h-9 w-9 animate-spin text-[var(--forest)]" />
            <p className="mt-4 text-sm font-semibold">{t('summitBuilding')}</p>
            <p className="mt-1 text-[11px] text-white/60">{t('summitBuildingSub')}</p>
          </div>
        </div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-[#0d1512] p-6">
          <div className="max-w-sm text-center">
            <Mountain className="mx-auto h-10 w-10 text-[var(--rust)]" />
            <h2 className="serif mt-4 text-xl font-bold">{t('summitErrorTitle')}</h2>
            <p className="mt-2 text-xs text-white/60">{t('summitErrorBody')}</p>
          </div>
        </div>
      )}

      <div className={`pointer-events-none absolute inset-0 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:p-6 ${vr ? 'hidden' : ''}`}>
        <div className="flex items-start justify-between gap-3">
          <div className={`pointer-events-auto min-w-0 max-w-[290px] rounded-xl px-4 py-3 ${glass}`}>
            <div className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#8fc7a9]">{t('summitTitle')}</div>
            <h2 className="serif mt-1 truncate text-lg font-bold leading-tight">{mountain?._name}</h2>
            <div className="mt-2 flex items-baseline gap-2 border-t border-white/15 pt-2">
              <span ref={elevationRef} className="text-base font-bold text-[#e3c07a]">{peakElev ? `${peakElev.toLocaleString()} m` : '—'}</span>
              <span className="text-[10px] font-semibold uppercase tracking-wide text-white/55">{t('summitGround')} · {t('summitEye')} +{eyeLabel}</span>
            </div>
            <button
              onClick={() => setPanel((v) => (v === 'time' ? null : 'time'))}
              className="mt-2 flex w-full items-center gap-2 rounded-lg bg-white/5 px-2.5 py-2 text-left hover:bg-white/10"
              aria-expanded={panel === 'time'}
            >
              {sky?.isNight ? <Moon className="h-4 w-4 shrink-0 text-[#cfd8ff]" /> : <Sun className="h-4 w-4 shrink-0 text-[#ffd27a]" />}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold tabular-nums">{sky?.time ?? '--:--'} <span className="text-[10px] font-semibold text-white/50">ICT</span></span>
                <span className="block truncate text-[10px] text-white/65">{sky ? t(sky.phase) : t('summitLoadingSky')}</span>
              </span>
              {live && <span className="flex items-center gap-1 rounded-full bg-[#e5533d]/90 px-1.5 py-0.5 text-[9px] font-bold uppercase"><Radio className="h-2.5 w-2.5" />{t('summitLive')}</span>}
            </button>
            {forestSpecies.length > 0 && (
              <button
                onClick={() => setPanel((v) => (v === 'trees' ? null : 'trees'))}
                className="mt-1.5 flex min-h-11 w-full items-center gap-2 rounded-lg bg-white/5 px-2.5 py-1.5 text-left hover:bg-white/10"
                aria-expanded={panel === 'trees'}
              >
                <TreeDeciduous className="h-4 w-4 shrink-0 text-[#8fc7a9]" />
                <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-white/80">{forestSpecies.length} {t('treesSpecies')}</span>
                {forestSpecies.some((sp) => sp.flowering) && <Flower2 className="h-3.5 w-3.5 shrink-0 text-[#f4b6cf]" aria-hidden="true" />}
              </button>
            )}
          </div>
          <div className="pointer-events-auto flex shrink-0 flex-col items-center gap-2">
            <button onClick={onClose} className={`grid h-11 w-11 place-items-center rounded-full ${glass} hover:bg-white/10`} title={t('close')} aria-label={t('close')}><X className="h-4 w-4" /></button>
            <button onClick={toggleAuto} className={`grid h-11 w-11 place-items-center rounded-full ${glass} hover:bg-white/10`} title={t('summitAuto')} aria-label={t('summitAuto')} aria-pressed={auto}>
              {auto ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>
            <button onClick={startGif} disabled={!!gif || status !== 'ready'} className={`grid h-11 w-11 place-items-center rounded-full ${glass} hover:bg-white/10 disabled:opacity-40`} title={t('gifRecord')} aria-label={t('gifRecord')}><Film className="h-4 w-4" /></button>
            <button onClick={reset} className={`grid h-11 w-11 place-items-center rounded-full ${glass} hover:bg-white/10`} title={t('summitReset')} aria-label={t('summitReset')}><RotateCcw className="h-4 w-4" /></button>
          </div>
        </div>

        {panel === 'trees' && forestSpecies.length > 0 && (
          <div className={`pointer-events-auto absolute left-3 right-[4.75rem] top-[calc(max(0.75rem,env(safe-area-inset-top))+14.25rem)] z-30 max-h-[52vh] max-w-[360px] overflow-y-auto overscroll-contain rounded-xl p-4 sm:left-6 ${glass} animate-pop-in`}>
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/60">{t('treesTitle')}</div>
            <p className="mt-1 text-[11px] leading-snug text-white/60">{t('treesNote')}</p>
            <ul className="mt-3 space-y-1.5">
              {forestSpecies.map((sp) => (
                <li key={sp.id} className="rounded-lg bg-white/5 px-3 py-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[13px] font-bold">{sp.km || sp.en || sp.sci}</span>
                    <span className="shrink-0 text-[10px] tabular-nums text-white/55">{sp.arch === 'shrub' ? t('treesShrub') : `${t('treesUpTo')} ${Math.round(sp.h)} m`}</span>
                  </div>
                  <div className="truncate text-[11px] italic text-white/60">{sp.sci}{sp.en ? <span className="not-italic"> · {sp.en}</span> : null}</div>
                  <div className="mt-1 flex flex-wrap gap-1 text-[10px] font-semibold">
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-white/75">{t(sp.hab === 'D' ? 'treesDeciduous' : sp.hab === 'S' ? 'treesSemi' : 'treesEvergreen')}</span>
                    {sp.flowering && <span className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[#1b1b1b]" style={{ background: sp.flowerColour }}><Flower2 className="h-3 w-3" aria-hidden="true" />{t('treesFlowering')}</span>}
                    {sp.leafCover < 0.6 && <span className="flex items-center gap-1 rounded-full bg-[#9a8442]/70 px-2 py-0.5"><Leaf className="h-3 w-3" aria-hidden="true" />{t('treesLeafless')}</span>}
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[10px] leading-snug text-white/45">{t('treesCredit')} <a href="https://thebur.site/tools/cambodian-tree-gallery/" target="_blank" rel="noreferrer" className="underline decoration-white/30 underline-offset-2 hover:text-white/80">thebur.site</a></p>
          </div>
        )}

        {panel === 'time' && sky && (
          <div className={`pointer-events-auto absolute left-3 right-[4.75rem] top-[calc(max(0.75rem,env(safe-area-inset-top))+11.5rem)] max-w-[360px] rounded-xl p-4 sm:left-6 ${glass} animate-pop-in`}>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/60">{t('summitSunMoon')}</span>
              <button onClick={goLive} disabled={live} className="rounded-full border border-white/20 px-2.5 py-1 text-[10px] font-bold uppercase disabled:border-[#e5533d] disabled:text-[#ff8a75]">{live ? t('summitLive') : t('summitLiveNow')}</button>
            </div>
            <input
              type="range" min="0" max="1439" step="5"
              value={Math.round(minutes)}
              onChange={(e) => onTime(Number(e.target.value))}
              aria-label={t('summitTimeOfDay')}
              className="summit-time mt-4 w-full"
            />
            <div className="mt-1 flex justify-between text-[9px] font-semibold text-white/45"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
            <div className="mt-3 grid grid-cols-3 gap-1.5 text-center text-[10px]">
              <div className="rounded-lg bg-white/5 py-2"><Sunrise className="mx-auto h-4 w-4 text-[#ffd27a]" /><div className="mt-1 font-bold tabular-nums">{sky.sunrise}</div><div className="text-white/50">{t('summitSunrise')}</div></div>
              <div className="rounded-lg bg-white/5 py-2"><Sunset className="mx-auto h-4 w-4 text-[#ff9a6a]" /><div className="mt-1 font-bold tabular-nums">{sky.sunset}</div><div className="text-white/50">{t('summitSunset')}</div></div>
              <div className="rounded-lg bg-white/5 py-2"><Moon className="mx-auto h-4 w-4 text-[#cfd8ff]" /><div className="mt-1 font-bold">{sky.moonPct}%</div><div className="px-1 leading-tight text-white/50">{t(sky.moon)}</div></div>
            </div>
            <p className="mt-2 text-[10px] text-white/50">{t('summitSunAlt')} {sky.sunAlt}° · {sky.moonUp ? t('summitMoonUp') : t('summitMoonDown')}</p>
          </div>
        )}

        <div className={`pointer-events-auto absolute right-3 top-[calc(max(0.75rem,env(safe-area-inset-top))+14.25rem)] flex flex-col items-center gap-2 rounded-full px-2 py-3 sm:right-6 ${glass}`}>
          <MoveVertical className="h-4 w-4 text-white/70" />
          <input
            type="range" min="0" max="1" step="0.001"
            value={eyeSlider}
            onChange={(e) => onEye(Number(e.target.value))}
            aria-label={t('summitEyeHeight')}
            className="summit-eye"
          />
          <span className="w-12 text-center text-[10px] font-bold tabular-nums">{eyeLabel}</span>
        </div>

        <div className="pointer-events-none absolute bottom-[calc(5.75rem+env(safe-area-inset-bottom))] left-3 right-[4.75rem] z-20 flex flex-col items-center gap-2 sm:left-6 sm:right-6">
          {note && <div className="pointer-events-auto max-w-[440px] rounded-xl border border-white/20 bg-black/65 px-3 py-2 text-center text-[12px] leading-snug backdrop-blur-md animate-pop-in" role="status">{note}</div>}
          {shown && panel !== 'trees'
            ? <SummitTargetCard info={shown} t={t} lang={lang} onClose={pinned ? () => setPinned(null) : null}
                onStand={() => jumpRef.current?.(shown.m)} onDetails={onDetails ? () => onDetails(shown.m) : null} />
            : gyroOn && <div className="rounded-full border border-white/15 bg-black/45 px-3.5 py-1.5 text-[12px] font-semibold text-white/80 backdrop-blur-md">{t('vrAim')}</div>}
        </div>

        <div className={`pointer-events-auto absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full p-1.5 ${glass}`}>
          <div className="flex items-center gap-2 pl-3 pr-2">
            <Compass ref={compassRef} className="h-5 w-5 shrink-0 text-[#e69167]" />
            <span ref={headingRef} className="serif w-[4.4rem] text-sm font-bold tracking-wider">N · 0°</span>
            {walking && <Footprints className="h-4 w-4 text-[#8fc7a9]" aria-label={t('summitWalking')} />}
          </div>
          <button onClick={toggleGyro} aria-pressed={gyroOn} aria-label={t('vrGyro')} title={t('vrGyro')} className={dockBtn(gyroOn)}><Smartphone className="h-[18px] w-[18px]" /></button>
          <button onClick={enterVr} aria-label={t('vrCardboard')} title={t('vrCardboard')} className={dockBtn(false)}><Glasses className="h-[18px] w-[18px]" /></button>
          <button onClick={locateMe} disabled={locating} aria-label={t('vrLocate')} title={t('vrLocate')} className={dockBtn(mountain?.id === 'me')}>
            {locating ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <LocateFixed className="h-[18px] w-[18px]" />}
          </button>
        </div>

        <div ref={labelsRef} className="pointer-events-none absolute inset-0 overflow-hidden" />

      </div>

      <GifSheet gif={gif} fileName={`mountkh-${mountain?.id ?? 'view'}-360.gif`} title={mountain?._name} onCancel={cancelGif} onClose={closeGif} t={t} />

      <div ref={hudRef} className="pointer-events-none absolute inset-0">
        {vr ? (
          <div className="flex h-full">
            {[0, 1].map((i) => (
              <div key={i} className="relative w-1/2">
                <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-center"><Reticle locked={!!target} /></div>
                <div className="absolute inset-x-0 bottom-[12%] flex justify-center">
                  {shown && <SummitTargetCard compact info={shown} t={t} lang={lang} />}
                </div>
              </div>
            ))}
            <button onClick={exitVr} className="pointer-events-auto absolute left-1/2 top-2 -translate-x-1/2 rounded-full border border-white/25 bg-black/60 px-4 py-1.5 text-[11px] font-bold">{t('vrExit')}</button>
          </div>
        ) : (
          <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-center"><Reticle locked={!!target} /></div>
        )}
      </div>
    </div>
  );
}
