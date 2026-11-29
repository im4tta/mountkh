// Real satellite photo of a peak: a grid of Esri World Imagery tiles centred on it.
const SAT = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;

export function peakTiles(lat, lon, z = 16, cols = 3) {
  const n = 2 ** z;
  const wx = ((lon + 180) / 360) * n;
  const rad = (lat * Math.PI) / 180;
  const wy = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  const cx = Math.floor(wx);
  const cy = Math.floor(wy);
  const half = (cols - 1) / 2;
  const tiles = [];
  for (let r = 0; r < cols; r++) {
    for (let c = 0; c < cols; c++) {
      const x = cx - half + c;
      const y = cy - half + r;
      tiles.push({ key: `${z}/${x}/${y}`, url: SAT(z, x, y), left: c * 256, top: r * 256 });
    }
  }
  return { tiles, px: (half + (wx - cx)) * 256, py: (half + (wy - cy)) * 256, size: cols * 256 };
}
