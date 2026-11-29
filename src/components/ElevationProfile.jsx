import { useId } from 'react';

/** Elevation-vs-distance area chart. `data` = [{ d (metres), elev (metres | null) }]. */
export default function ElevationProfile({ data, height = 128, label }) {
  const gid = useId().replace(/:/g, '');
  const pts = (data || []).filter((p) => Number.isFinite(p.elev));
  if (pts.length < 2) return null;
  const w = 340, h = height, pad = { l: 34, r: 8, t: 10, b: 20 };
  const dMax = Math.max(1, pts[pts.length - 1].d);
  const eMin = Math.min(...pts.map((p) => p.elev));
  const eMax = Math.max(...pts.map((p) => p.elev));
  const span = Math.max(20, eMax - eMin);
  const lo = eMin - span * 0.12, hi = eMax + span * 0.12;
  const x = (d) => pad.l + (d / dMax) * (w - pad.l - pad.r);
  const y = (e) => pad.t + (1 - (e - lo) / (hi - lo)) * (h - pad.t - pad.b);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.d).toFixed(1)} ${y(p.elev).toFixed(1)}`).join(' ');
  const area = `${line} L${x(dMax).toFixed(1)} ${h - pad.b} L${pad.l} ${h - pad.b} Z`;
  const km = dMax / 1000;
  const top = pts.reduce((a, p) => (p.elev > a.elev ? p : a), pts[0]);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="block w-full" role="img" aria-label={label}>
      <defs>
        <linearGradient id={`g${gid}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--accent)" stopOpacity="0.55" />
          <stop offset="1" stopColor="var(--accent)" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      {[eMin, (eMin + eMax) / 2, eMax].map((e, i) => (
        <g key={i}>
          <line x1={pad.l} x2={w - pad.r} y1={y(e)} y2={y(e)} stroke="var(--rule)" strokeDasharray="3 4" />
          <text x={pad.l - 5} y={y(e) + 3} textAnchor="end" fontSize="9" fill="var(--muted)">{Math.round(e)}</text>
        </g>
      ))}
      <path d={area} fill={`url(#g${gid})`} />
      <path d={line} fill="none" stroke="var(--forest)" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(top.d)} cy={y(top.elev)} r="4.2" fill="var(--card)" stroke="var(--rust)" strokeWidth="2.2" />
      <text x={pad.l} y={h - 5} fontSize="9" fill="var(--muted)">0</text>
      <text x={w - pad.r} y={h - 5} textAnchor="end" fontSize="9" fill="var(--muted)">{km < 10 ? km.toFixed(1) : Math.round(km)} km</text>
    </svg>
  );
}
