/** Tiny route outline from track points, scaled to fit with true aspect. */
export default function RouteThumb({ points, size = 64, className = '' }) {
  if (!points || points.length < 2) return <div className={`grid place-items-center rounded-2xl bg-[var(--paper-2)] ${className}`} style={{ width: size, height: size }} />;
  const lat0 = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const xy = points.map((p) => [p.lon * k, -p.lat]);
  const xs = xy.map((p) => p[0]), ys = xy.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY, 1e-6);
  const pad = 8, s = (100 - pad * 2) / span;
  const ox = 50 - ((minX + maxX) / 2) * s, oy = 50 - ((minY + maxY) / 2) * s;
  const d = xy.map((p, i) => `${i ? 'L' : 'M'}${(p[0] * s + ox).toFixed(1)} ${(p[1] * s + oy).toFixed(1)}`).join(' ');
  const a = xy[0], b = xy[xy.length - 1];
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={`rounded-2xl bg-[var(--forest-soft)] ${className}`} aria-hidden="true">
      <path d={d} fill="none" stroke="var(--forest)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={a[0] * s + ox} cy={a[1] * s + oy} r="3.6" fill="var(--card)" stroke="var(--forest)" strokeWidth="2" />
      <circle cx={b[0] * s + ox} cy={b[1] * s + oy} r="3.6" fill="var(--rust)" />
    </svg>
  );
}
