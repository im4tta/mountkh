import { useMemo } from 'react';
import { peakTiles } from '../lib/peakImage';

/** Fills its (relative, overflow-hidden) parent with satellite imagery centred on the peak. */
export default function PeakImage({ mountain, z = 16, cols = 3, scale = 1, className = '', eager = false }) {
  const g = useMemo(() => peakTiles(mountain.lat, mountain.lon, z, cols), [mountain.lat, mountain.lon, z, cols]);
  return (
    <div className={`absolute inset-0 overflow-hidden bg-[linear-gradient(160deg,#3b6b57,#1c3548)] ${className}`} aria-hidden="true">
      <div
        style={{
          position: 'absolute', left: '50%', top: '50%', width: g.size, height: g.size,
          transform: `translate(-50%,-50%) scale(${scale}) translate(${g.size / 2 - g.px}px, ${g.size / 2 - g.py}px)`,
        }}
      >
        {g.tiles.map((tile) => (
          <img
            key={tile.key}
            src={tile.url}
            alt=""
            width={256}
            height={256}
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            draggable={false}
            onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
            style={{ position: 'absolute', left: tile.left, top: tile.top, width: 256, height: 256 }}
          />
        ))}
      </div>
    </div>
  );
}
