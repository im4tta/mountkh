import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Navigation, Layers, X, Compass, Loader2 } from 'lucide-react';
import { MapContainer, TileLayer, Marker, Polyline, Tooltip, useMap, AttributionControl } from 'react-leaflet';
import L from 'leaflet';
import { elevationOf, elevationTone, haversine, formatDistance } from '../lib/utils';
import { peakTiles } from '../lib/peakImage';
import { formatNumber, provinceLabel } from '../lib/provinces';
import PeakImage from './PeakImage';

const PHOTO_PINS = 24; // peaks shown as photo pins at once; the rest are dots
const CHIPS = [['all', 'mapForYou'], ['mountain', 'tabMountain'], ['hill', 'tabHill'], ['peak', 'tabPeak'], ['high', 'tabHigh'], ['favorites', 'tabFavorites']];

const meIcon = L.divIcon({ className: 'bg-transparent border-0', html: '<div class="me-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] });

const TILES = {
  google: {
    url: 'https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
    attribution: 'Map data &copy; <a href="https://www.google.com/maps">Google</a>', maxZoom: 20,
  },
  osm: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', subdomains: 'abc',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 18,
  },
};

const cssColor = (v, fb) => getComputedStyle(document.documentElement).getPropertyValue(v.startsWith('var(') ? v.slice(4, -1) : v).trim() || fb;

function photoIcon(m, selected) {
  const g = peakTiles(m.lat, m.lon, 15, 1);
  const size = selected ? 56 : 44;
  const bg = `background-image:url('${g.tiles[0].url}');background-size:256px 256px;background-position:${-(g.px - size / 2)}px ${-(g.py - size / 2)}px`;
  return L.divIcon({
    className: 'bg-transparent border-0',
    html: `<div class="photo-pin${selected ? ' is-selected' : ''}" style="--s:${size}px"><span style="${bg}"></span><i></i></div>`,
    iconSize: [size, size + 10],
    iconAnchor: [size / 2, size + 8],
  });
}

/** Photo pins for the highest peaks in view, canvas dots for everything else. Rebuilt on pan/zoom. */
function PeakLayer({ mountains, onSelect, selectedId, onVisible }) {
  const map = useMap();
  const renderer = useMemo(() => L.canvas({ padding: 0.3 }), []);
  useEffect(() => {
    const group = L.layerGroup().addTo(map);
    const draw = () => {
      group.clearLayers();
      const b = map.getBounds().pad(0.1);
      const inView = mountains.filter((m) => b.contains([m.lat, m.lon]));
      const ranked = inView.slice().sort((a, c) => (elevationOf(c) || 0) - (elevationOf(a) || 0));
      // highest first, but keep photo pins at least ~64 px apart on screen so they never pile up
      const pins = new Set();
      const placed = [];
      if (selectedId) { const s = mountains.find((m) => m.id === selectedId); if (s) { pins.add(s.id); placed.push(map.latLngToContainerPoint([s.lat, s.lon])); } }
      for (const m of ranked) {
        if (pins.size >= PHOTO_PINS) break;
        const pt = map.latLngToContainerPoint([m.lat, m.lon]);
        if (placed.some((q) => Math.abs(q.x - pt.x) < 64 && Math.abs(q.y - pt.y) < 64)) continue;
        pins.add(m.id); placed.push(pt);
      }
      for (const m of inView) {
        if (pins.has(m.id)) continue;
        L.circleMarker([m.lat, m.lon], {
          renderer, radius: 4.5, weight: 2, color: '#fff', fillOpacity: 1,
          fillColor: cssColor(elevationTone(elevationOf(m)).color, '#2f7bf6'),
        }).on('click', () => onSelect(m)).addTo(group);
      }
      for (const m of mountains) {
        if (!pins.has(m.id)) continue;
        L.marker([m.lat, m.lon], { icon: photoIcon(m, m.id === selectedId), zIndexOffset: m.id === selectedId ? 1000 : Math.round(elevationOf(m) || 0), title: m._name, alt: m._name })
          .on('click', () => onSelect(m)).addTo(group);
      }
      onVisible(ranked);
    };
    draw();
    map.on('moveend zoomend', draw);
    return () => { map.off('moveend zoomend', draw); group.remove(); };
  }, [map, mountains, onSelect, selectedId, renderer, onVisible]);
  return null;
}

function FlyController({ target }) {
  const map = useMap();
  useEffect(() => {
    if (target && Number.isFinite(target.lat) && Number.isFinite(target.lon)) map.flyTo([target.lat, target.lon], Math.max(map.getZoom(), target.zoom || 12), { duration: 0.9 });
  }, [target, map]);
  return null;
}

function FitOnce({ items, skip }) {
  const map = useMap();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || skip || !items.length) return;
    done.current = true;
    map.fitBounds(L.featureGroup(items.slice(0, 800).map((i) => L.circleMarker([i.lat, i.lon]))).getBounds().pad(0.05), { maxZoom: 9 });
  }, [items, map, skip]);
  return null;
}

export default function MapView({
  mountains, provider, onProviderChange, onSelect, theme, focusTarget, t, myPos, lang = 'km',
  search = '', onSearch, activeTab = 'all', onTabChange, onLocate, locating = false, onTerrain,
}) {
  const [visible, setVisible] = useState([]);
  const [sheet, setSheet] = useState(false);
  const [fly, setFly] = useState(null);
  const tile = TILES[provider] || TILES.google;
  const selected = focusTarget ? mountains.find((m) => m.id === focusTarget.id) : null;

  useEffect(() => { if (focusTarget) setFly({ ...focusTarget }); }, [focusTarget]);
  useEffect(() => { if (myPos && myPos.at) setFly({ lat: myPos.lat, lon: myPos.lon, zoom: 11 }); }, [myPos]);

  const route = myPos && selected ? [[myPos.lat, myPos.lon], [selected.lat, selected.lon]] : null;
  const top = visible.slice(0, 12);

  return (
    <div className="gw-map relative h-full w-full overflow-hidden">
      <MapContainer center={[12.5, 104.5]} zoom={7} zoomControl={false} attributionControl={false} scrollWheelZoom preferCanvas style={{ height: '100%', width: '100%' }}>
        <TileLayer key={`${provider}-${theme}`} url={tile.url} subdomains={tile.subdomains} attribution={tile.attribution} maxZoom={tile.maxZoom} />
        <AttributionControl position="bottomleft" prefix={false} />
        <PeakLayer mountains={mountains} onSelect={onSelect} selectedId={selected?.id} onVisible={setVisible} />
        {route && (
          <>
            <Polyline positions={route} pathOptions={{ color: '#fff', weight: 8, opacity: 0.9, lineCap: 'round' }} />
            <Polyline positions={route} pathOptions={{ color: '#0c0c0d', weight: 4, lineCap: 'round' }}>
              <Tooltip permanent direction="center" className="route-tip" opacity={1}>{formatDistance(haversine(route[0][0], route[0][1], route[1][0], route[1][1]))}</Tooltip>
            </Polyline>
            <Marker position={route[1]} icon={L.divIcon({ className: 'bg-transparent border-0', html: '', iconSize: [0, 0] })} interactive={false}>
              <Tooltip permanent direction="right" offset={[22, -30]} className="route-tip" opacity={1}>▲ {formatNumber(elevationOf(selected) || 0, lang)} m</Tooltip>
            </Marker>
          </>
        )}
        {myPos && <Marker position={[myPos.lat, myPos.lon]} icon={meIcon} zIndexOffset={2000} interactive={false} keyboard={false} />}
        <FlyController target={fly} />
        <FitOnce items={mountains} skip={!!focusTarget} />
      </MapContainer>

      {/* top: search + locate, category chips */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-[500] px-4 pt-[max(0.9rem,env(safe-area-inset-top))]">
        <div className="mx-auto flex max-w-[40rem] items-center gap-2.5">
          <label className="pointer-events-auto flex h-[3.4rem] min-w-0 flex-1 items-center gap-2.5 rounded-full bg-[var(--card)] px-5 shadow-[0_8px_24px_rgba(12,12,13,0.12)]">
            <Search className="h-5 w-5 shrink-0 text-[var(--muted)]" />
            <input
              type="search" value={search} onChange={(e) => onSearch?.(e.target.value)} enterKeyHint="search"
              placeholder={t('mapSearch')} aria-label={t('mapSearch')}
              className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[var(--muted)] [&::-webkit-search-cancel-button]:hidden"
            />
            {search && <button onClick={() => onSearch?.('')} className="-mr-2 grid h-9 w-9 place-items-center rounded-full text-[var(--muted)]" aria-label={t('clearSearch')}><X className="h-4 w-4" /></button>}
          </label>
          <button onClick={onLocate} className="pointer-events-auto grid h-[3.4rem] w-[3.4rem] shrink-0 place-items-center rounded-full bg-[var(--card)] shadow-[0_8px_24px_rgba(12,12,13,0.12)]" aria-label={t('mapLocate')}>
            {locating ? <Loader2 className="h-5 w-5 animate-spin" /> : <Navigation className="h-5 w-5 -rotate-12 fill-current" />}
          </button>
        </div>
        <div className="hide-scrollbar pointer-events-auto mx-auto -mx-4 mt-3 flex max-w-[40rem] gap-2 overflow-x-auto px-4 pb-2">
          {CHIPS.map(([key, label]) => (
            <button key={key} onClick={() => onTabChange?.(key)} aria-pressed={activeTab === key} className="pill-chip !min-h-11 !border-transparent !px-5 !text-[15px] shadow-[0_4px_14px_rgba(12,12,13,0.1)]">{t(label)}</button>
          ))}
        </div>
      </div>

      {/* right: layers + 3D */}
      <div className="absolute bottom-[calc(5.75rem+env(safe-area-inset-bottom))] right-4 z-[500] flex flex-col overflow-hidden rounded-[22px] bg-[var(--card)] shadow-[0_8px_24px_rgba(12,12,13,0.14)] md:bottom-24">
        <button onClick={() => onProviderChange(provider === 'google' ? 'osm' : 'google')} className="grid h-14 w-14 place-items-center border-b border-[var(--rule)]" aria-label={t('mapStyle')} title={provider === 'google' ? t('osm') : t('googleMaps')}><Layers className="h-5 w-5" /></button>
        <button onClick={onTerrain} className="grid h-14 w-14 place-items-center text-[16px] font-bold" aria-label={t('terrainView') || '3D'}>3D</button>
      </div>

      {/* bottom sheet */}
      <div className={`absolute inset-x-0 bottom-0 z-[600] rounded-t-[28px] bg-[var(--card)] shadow-[0_-10px_30px_rgba(12,12,13,0.1)] transition-[transform] duration-300 ease-out ${sheet ? '' : 'translate-y-[calc(100%-4.6rem)]'}`}>
        <button onClick={() => setSheet((v) => !v)} className="flex w-full flex-col items-center pb-3 pt-2.5" aria-expanded={sheet}>
          <span className="h-1.5 w-10 rounded-full bg-[var(--rule-strong)]" aria-hidden="true" />
          <span className="mt-3 text-[16px]">{t(CHIPS.find(([k]) => k === activeTab)?.[1] || 'mapForYou')} · <span className="font-semibold tabular-nums">{formatNumber(visible.length, lang)}</span> {t('mapPlaces')}</span>
        </button>
        <div className="hide-scrollbar flex gap-3 overflow-x-auto px-4 pb-4">
          {top.map((m) => (
            <button key={m.id} onClick={() => onSelect(m)} className="w-[9.5rem] shrink-0 overflow-hidden rounded-[22px] bg-[var(--paper)] text-left ring-1 ring-[var(--rule)]">
              <span className="relative block h-24"><PeakImage mountain={m} z={15} cols={2} scale={1.2} /></span>
              <span className="block px-3 py-2">
                <span className="block truncate text-[13px] font-semibold">{m._name}</span>
                <span className="block truncate text-[11px] tabular-nums text-[var(--muted)]">{elevationOf(m) ? `${formatNumber(elevationOf(m), lang)} m` : '—'} · {provinceLabel(m.province, lang)}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {!mountains.length && (
        <div className="pointer-events-none absolute inset-0 z-[550] grid place-items-center">
          <div className="pointer-events-auto max-w-xs rounded-[28px] bg-[var(--card)] px-6 py-8 text-center shadow-[var(--shadow-lift)]">
            <Compass className="mx-auto h-8 w-8 text-[var(--forest)]" />
            <p className="mt-3 text-lg font-bold">{t('noResultsTitle')}</p>
            <p className="mt-1 text-[12px] text-[var(--muted)]">{t('noResultsBody')}</p>
          </div>
        </div>
      )}
    </div>
  );
}
