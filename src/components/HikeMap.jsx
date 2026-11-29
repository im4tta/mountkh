import { useEffect } from 'react';
import { MapContainer, TileLayer, Polyline, CircleMarker, useMap, AttributionControl } from 'react-leaflet';
import L from 'leaflet';

function View({ points, me, follow, peak }) {
  const map = useMap();
  useEffect(() => {
    if (follow && me) { map.setView([me.lat, me.lon], Math.max(map.getZoom(), 16), { animate: true }); return; }
    const pts = [...(points || []).map((p) => [p.lat, p.lon])];
    if (peak) pts.push([peak.lat, peak.lon]);
    if (me) pts.push([me.lat, me.lon]);
    if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [28, 28], maxZoom: 17, animate: false });
    else if (pts.length === 1) map.setView(pts[0], 15);
  // refit when the track grows (follow) or the shape changes
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow ? me?.lat : (points?.length || 0), follow ? me?.lon : 0, peak?.id]);
  return null;
}

/** Track + position + target on an OSM base map. */
export default function HikeMap({ points, me, peak, follow = false, className = '' }) {
  const line = (points || []).map((p) => [p.lat, p.lon]);
  const start = points?.[0];
  return (
    <div className={`overflow-hidden rounded-[28px] border border-[var(--rule)] ${className}`}>
      <MapContainer center={[12.6, 104.9]} zoom={7} zoomControl={false} attributionControl={false} className="h-full w-full" style={{ minHeight: 220 }}>
        <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19} attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' />
        <AttributionControl position="bottomright" prefix={false} />
        {line.length > 1 && <Polyline positions={line} pathOptions={{ color: '#fff', weight: 8, opacity: 0.85, lineCap: 'round', lineJoin: 'round' }} />}
        {line.length > 1 && <Polyline positions={line} pathOptions={{ color: '#2f6fe4', weight: 5, lineCap: 'round', lineJoin: 'round' }} />}
        {start && <CircleMarker center={[start.lat, start.lon]} radius={6} pathOptions={{ color: '#2f6fe4', weight: 3, fillColor: '#fff', fillOpacity: 1 }} />}
        {peak && <CircleMarker center={[peak.lat, peak.lon]} radius={8} pathOptions={{ color: '#fff', weight: 3, fillColor: '#e2552b', fillOpacity: 1 }} />}
        {me && <CircleMarker center={[me.lat, me.lon]} radius={8} pathOptions={{ color: '#fff', weight: 3, fillColor: '#1d6bf0', fillOpacity: 1 }} />}
        <View points={points} me={me} follow={follow} peak={peak} />
      </MapContainer>
    </div>
  );
}
