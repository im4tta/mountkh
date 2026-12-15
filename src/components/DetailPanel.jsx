import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  X, Heart, ExternalLink, Copy, Map as MapIcon,
  Check, Loader2, AlertCircle, ChevronLeft, MapPin, Navigation, Footprints,
} from 'lucide-react';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import L from 'leaflet';
import {
  FCODE_META, COUNTRY_META, elevationOf, elevationPercent,
  getMountainNames, findNameMatch, haversine, copyText,
} from '../lib/utils';
import { mountainMarkerSvg } from '../lib/iconmcp';
import MountainGlyph from './MountainGlyph';
import ElevationSources from './ElevationSources';
import ElevationGauge from './ElevationGauge';
import PeakImage from './PeakImage';
import HikePlan from './HikePlan';
import { provinceLabel, formatNumber } from '../lib/provinces';
const ExportCard = lazy(() => import('./ExportCard'));

const pinIcon = L.divIcon({
  className: 'bg-transparent border-0',
  html: mountainMarkerSvg('#b4542e', { size: 34, selected: true }),
  iconSize: [34, 40],
  iconAnchor: [17, 38],
  popupAnchor: [0, -34],
});

function Fact({ label, value, mono }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-[var(--rule)] py-2.5">
      <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">{label}</dt>
      <dd className={`min-w-0 truncate text-right text-[12px] font-medium text-[var(--ink)] ${mono ? 'font-mono text-[11px]' : ''}`} title={String(value)}>{value}</dd>
    </div>
  );
}

export default function DetailPanel({
  mountain, open, onClose, isFav, onToggleFav,
  t, lang, theme, onShowOnMap, onShowSummit, onToast, onStartHike, isBagged, onToggleBagged, onShowTrail,
}) {
  // Drag the header down to dismiss the bottom sheet (phones only).
  const startSheetDrag = (e) => {
    if (!isSheet) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = { y: e.clientY, lastY: e.clientY, lastT: performance.now(), v: 0 };
    setDragging(true);
  };
  const moveSheetDrag = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const now = performance.now();
    d.v = ((e.clientY - d.lastY) / Math.max(1, now - d.lastT)) * 1000;
    d.lastY = e.clientY; d.lastT = now;
    setDragY(Math.max(0, e.clientY - d.y));
  };
  const endSheetDrag = () => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    const dismiss = dragY > 110 || d.v > 700;
    setDragging(false);
    setDragY(0);
    if (dismiss) onClose();
  };

  const meta = FCODE_META[mountain?.fcode] || FCODE_META.PT;
  const country = COUNTRY_META[mountain?.country] || COUNTRY_META.KH;
  const elev = elevationOf(mountain);
  const altNames = mountain?.alt ? mountain.alt.split(',').filter(Boolean) : [];
  const [verify, setVerify] = useState({ text: t('loadingMap'), state: 'loading' });
  const [exportOpen, setExportOpen] = useState(false);
  const mapRef = useRef(null);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef(null);
  const [isSheet, setIsSheet] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const on = () => setIsSheet(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  useEffect(() => {
    if (!open || !mountain) return;
    let cancelled = false;
    setVerify({ text: t('loadingMap'), state: 'loading' });
    const run = async () => {
      try {
        if (typeof window.google?.maps?.Geocoder !== 'undefined') {
          const g = await verifyWithGoogle(mountain);
          if (cancelled) return;
          if (g.found) return setVerify({ text: `✓ ${g.name} · ${t('onGoogleMaps')}`, state: 'success' });
        }
        const osm = await verifyWithNominatim(mountain);
        if (cancelled) return;
        setVerify(osm.found
          ? { text: `✓ ${osm.name} · ${t('onOsm')}`, state: 'success' }
          : { text: `GeoNames · ${t('verified')}`, state: 'success' });
      } catch { if (!cancelled) setVerify({ text: t('mapError'), state: 'error' }); }
    };
    const timer = setTimeout(run, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [open, mountain, t]);

  useEffect(() => {
    if (open && mapRef.current) { const id = setTimeout(() => mapRef.current?.invalidateSize(), 280); return () => clearTimeout(id); }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!mountain) return null;

  const fillTpl = (tpl, v) => tpl.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
  const description = fillTpl(elev ? t('detailDesc') : t('detailDescNoElev'), {
    name: mountain._name, type: (lang === 'km' ? meta.labelKm : meta.label).toLowerCase(),
    province: provinceLabel(mountain.province, lang) || (lang === 'km' ? country.labelKm : country.label),
    elev: elev ? formatNumber(elev, lang) : '',
  });
  const coordText = `${mountain.lat.toFixed(5)}, ${mountain.lon.toFixed(5)}`;
  const shareUrl = `${location.origin}${location.pathname}#m/${mountain.id}`;

  const handleShare = async () => {
    try {
      if (navigator.share) {
        try {
          await navigator.share({ title: mountain._name, text: `${mountain._name} · ${elev ? `${elev} m` : ''}`, url: shareUrl });
          onToast(t('linkCopied'));
          return;
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
      }
      await copyText(shareUrl);
      onToast(t('linkCopied'));
    } catch (err) {
      console.warn('Share fell back to inline link', err);
      onToast(shareUrl);
    }
  };

  const handleCopyCoords = async () => {
    try { await copyText(coordText); onToast(t('copied')); }
    catch { onToast(coordText); }
  };

  return (
    <>
      {open && <div className="fixed inset-0 z-[1000] bg-[#1d2a23]/50 backdrop-blur-[2px] animate-pop-in" onClick={onClose} />}
      <aside
        style={isSheet ? { transform: dragY ? `translateY(${dragY}px)` : undefined, transition: dragging ? 'none' : 'translate 300ms ease-out, transform 260ms cubic-bezier(0.2, 0.8, 0.2, 1)' } : undefined}
        role="dialog"
        aria-modal="true"
        aria-label={mountain._name}
        className={`fixed z-[1001] flex flex-col overflow-hidden border-[var(--rule)] bg-[var(--paper)] shadow-[var(--shadow-lift)]
          inset-x-0 bottom-0 h-[95dvh] rounded-t-[32px] border-t
          lg:inset-y-0 lg:left-auto lg:right-0 lg:h-auto lg:w-[480px] lg:rounded-none lg:border-l lg:border-t-0
          ${open ? 'translate-y-0 lg:translate-x-0' : 'pointer-events-none translate-y-full lg:translate-y-0 lg:translate-x-full'}`}
      >
        <div className="scroll-area flex-1 overscroll-contain">
          {/* Hero: real satellite imagery of the peak */}
          <div className="relative h-[24rem] overflow-hidden bg-[#1c3548] sm:h-[28rem] lg:h-[22rem]">
            <PeakImage mountain={mountain} z={16} cols={3} scale={1.25} />
            <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/60" />

            <div
              className="absolute inset-x-16 top-0 h-14 cursor-grab lg:hidden"
              style={{ touchAction: 'none' }}
              onPointerDown={startSheetDrag}
              onPointerMove={moveSheetDrag}
              onPointerUp={endSheetDrag}
              onPointerCancel={endSheetDrag}
              aria-hidden="true"
            >
              <span className="absolute left-1/2 top-2.5 h-1 w-10 -translate-x-1/2 rounded-full bg-white/70" />
            </div>

            <div className="absolute inset-x-4 top-4 flex items-center justify-between">
              <button onClick={onClose} className="round-btn glass" aria-label={t('back')}><ChevronLeft className="h-6 w-6" /></button>
              <button onClick={() => onToggleFav(mountain.id)} className="round-btn glass" aria-label={isFav ? t('removeFavorite') : t('addFavorite')} aria-pressed={isFav}>
                <Heart className={`h-6 w-6 ${isFav ? 'fill-white' : ''}`} />
              </button>
            </div>

            <div className="absolute right-4 top-20 flex flex-col items-end gap-2.5 text-[13px] text-white">
              <span className="flex items-center gap-2 rounded-full bg-white/25 py-1.5 pl-4 pr-1.5 backdrop-blur-md">
                {lang === 'km' ? meta.labelKm : meta.label}
                <span className="grid h-9 w-9 place-items-center rounded-full bg-white/90 text-[#0d1a2c]"><MountainGlyph name="mountain" className="h-5 w-5" /></span>
              </span>
              <span className="flex items-center gap-2 rounded-full bg-white/25 py-1.5 pl-4 pr-1.5 backdrop-blur-md">
                {provinceLabel(mountain.province, lang) || '—'}, {lang === 'km' ? country.labelKm : country.label}
                <span className="grid h-9 w-9 place-items-center rounded-full bg-[#0d1a2c] text-white"><MapPin className="h-4 w-4" /></span>
              </span>
            </div>

            <div className="absolute bottom-[6.6rem] left-3 flex items-center gap-2">
              <span className="grid h-14 w-14 place-items-center rounded-full bg-white ring-[5px] ring-white/60"><MountainGlyph name="mountain" className="h-6 w-6 text-[#ee6a43]" /></span>
              <span className="rounded-full bg-black/35 px-4 py-2 text-[14px] font-semibold text-white backdrop-blur-md">{elev ? `${formatNumber(elev, lang)} m` : '—'} <span className="font-normal opacity-80">· {t('elevation')}</span></span>
            </div>

            <div className="absolute inset-x-3 bottom-3">
              <div className="caption-bubble">
                <div className="text-[1.15rem] font-bold leading-tight">{mountain._name}</div>
                <p className="mt-1 text-[13px] leading-snug text-[var(--ink-soft)]">{description}</p>
                <button onClick={() => onShowOnMap(mountain)} className="round-btn dark absolute -top-6 right-3 !h-[3.25rem] !w-[3.25rem] ring-[6px] ring-[var(--card)]" aria-label={t('mapView')}><Navigation className="h-5 w-5" /></button>
              </div>
            </div>
            <span className="absolute bottom-0.5 right-2 text-[8px] text-white/60">{t('trailImagery')}</span>
          </div>

          <div className="px-5 pb-32 pt-6 sm:px-6">
          <button
            onClick={() => onToggleBagged(mountain)}
            aria-pressed={!!isBagged}
            className={`mb-1 mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-full border text-[14px] font-bold transition-colors ${isBagged ? 'border-transparent bg-[var(--ink)] text-[var(--card)]' : 'border-[var(--rule-strong)] bg-[var(--card)]'}`}
          >
            <Check className="h-5 w-5" />{isBagged ? t('baggedYes') : t('baggedMark')}
          </button>

          <ElevationGauge elev={elev} t={t} />

          <HikePlan mountain={mountain} onStartHike={onStartHike} onShowTrail={onShowTrail} t={t} lang={lang} />

          <ElevationSources mountain={mountain} listed={elev} t={t} />

          <dl className="mt-7">
            <Fact label={t('coordinates')} value={coordText} mono />
            <Fact label={t('province')} value={mountain.province || '—'} />
            <Fact label={t('country')} value={lang === 'km' ? country.labelKm : country.label} />
            <Fact label={t('type')} value={lang === 'km' ? meta.labelKm : meta.label} />
            <Fact label={t('asciiName')} value={mountain.ascii || '—'} />
            <Fact label={t('geoid')} value={mountain.id} mono />
          </dl>

          {altNames.length > 0 && (
            <div className="mt-6">
              <p className="eyebrow mb-2">{t('alternateNames')}</p>
              <div className="flex flex-wrap gap-1.5">
                {altNames.slice(0, 12).map((name) => <span key={name} className="chip">{name}</span>)}
              </div>
            </div>
          )}

          <div className="mt-7 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <button onClick={() => onToggleFav(mountain.id)} className={`btn ${isFav ? 'btn-solid' : ''}`}>
              <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} /> {isFav ? t('removeFavorite') : t('addFavorite')}
            </button>
            <button onClick={() => onShowOnMap(mountain)} className="btn"><MapIcon className="h-4 w-4" /> {t('mapView')}</button>
            <button onClick={handleCopyCoords} className="btn"><Copy className="h-4 w-4" /> {t('copyCoords')}</button>
            <button onClick={handleShare} className="btn"><MountainGlyph name="share" className="h-4 w-4" /> {t('share')}</button>
            <button onClick={() => setExportOpen(true)} className="btn"><MountainGlyph name="download" className="h-4 w-4" /> {t('exportPng')}</button>
            <button onClick={() => onShowSummit(mountain)} className="btn btn-solid"><MountainGlyph name="mountain" className="h-4 w-4" /> {t('summitView')}</button>
            {onShowTrail && <button onClick={() => onShowTrail(mountain)} className="btn btn-solid"><Footprints className="h-4 w-4" /> {t('routeTrail3d')}</button>}
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${mountain.lat},${mountain.lon}`)}`} target="_blank" rel="noopener noreferrer" className="btn">
              <ExternalLink className="h-4 w-4" /> {t('googleMaps')}
            </a>
          </div>

          <div className="mt-7 overflow-hidden border border-[var(--rule)]">
            <div className="h-44 w-full">
              <MapContainer ref={mapRef} center={[mountain.lat, mountain.lon]} zoom={11} zoomControl={false} scrollWheelZoom={false} style={{ height: '100%', width: '100%' }}>
                <TileLayer
                  url="https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}"
                  subdomains={['mt0', 'mt1', 'mt2', 'mt3']}
                  attribution='&copy; <a href="https://www.google.com/maps">Google</a>'
                  maxZoom={20}
                />
                <Marker position={[mountain.lat, mountain.lon]} icon={pinIcon}><Popup>{mountain._name}</Popup></Marker>
              </MapContainer>
            </div>
            <div className="flex items-center gap-2 border-t border-[var(--rule)] bg-[var(--paper-2)] px-3 py-2 text-[10px] text-[var(--muted)]">
              {verify.state === 'loading' && <Loader2 className="h-3 w-3 animate-spin text-[var(--forest)]" />}
              {verify.state === 'success' && <Check className="h-3 w-3 text-[var(--forest)]" />}
              {verify.state === 'error' && <AlertCircle className="h-3 w-3 text-[var(--rust)]" />}
              <span className="truncate">{verify.text}</span>
            </div>
          </div>
          </div>
        </div>

        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-4 border-t border-[var(--rule)] bg-[color-mix(in_srgb,var(--card)_94%,transparent)] px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl">
          <div>
            <div className="text-[1.6rem] font-bold leading-none tabular-nums">{elev ? formatNumber(elev, lang) : '—'}<span className="ml-1 text-[13px] font-medium text-[var(--muted)]">m</span></div>
            <div className="mt-1 text-[12px] text-[var(--muted)]">{t('elevation')}</div>
          </div>
          <button onClick={() => onShowSummit(mountain)} className="btn-accent flex-1 max-w-[14rem]">{t('detailCta')}</button>
        </div>
      </aside>
      {exportOpen && (
        <Suspense fallback={<div className="fixed inset-0 z-[1200] grid place-items-center bg-[#1d2a23]/60 text-white"><Loader2 className="h-8 w-8 animate-spin" /></div>}>
          <ExportCard
            mountain={mountain}
            shareUrl={shareUrl}
            t={t}
            lang={lang}
            onClose={() => setExportOpen(false)}
            onToast={onToast}
          />
        </Suspense>
      )}
    </>
  );
}

async function verifyWithNominatim(m) {
  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(m.ascii || m._name)}&format=json&limit=8&accept-language=en`;
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return { found: false };
    const data = await res.json();
    if (!Array.isArray(data) || !data.length) return { found: false };
    const names = getMountainNames(m);
    for (const r of data) {
      const d = haversine(m.lat, m.lon, parseFloat(r.lat), parseFloat(r.lon));
      if (d > 10000) continue;
      const geoNames = [r.display_name, r.name, r.display_name?.split(',')[0]].filter(Boolean);
      if (findNameMatch(names, geoNames).matched) return { found: true, name: geoNames[0] };
      if (d <= 3000) return { found: true, name: geoNames[0] || r.display_name };
    }
    return { found: false };
  } catch { return { found: false }; }
}

async function verifyWithGoogle(m) {
  if (typeof window.google === 'undefined' || !window.google.maps) return { found: false };
  return new Promise((resolve) => {
    new window.google.maps.Geocoder().geocode({ location: { lat: m.lat, lng: m.lon } }, (results, status) => {
      if (status !== 'OK' || !results?.length) return resolve({ found: false });
      const names = getMountainNames(m);
      for (const r of results) {
        const geoNames = [r.formatted_address, ...r.address_components.map((c) => c.long_name)].filter(Boolean);
        if (findNameMatch(names, geoNames).matched) return resolve({ found: true, name: geoNames[0] });
      }
      const first = results[0];
      if (first?.geometry && haversine(m.lat, m.lon, first.geometry.location.lat(), first.geometry.location.lng()) <= 3000) {
        return resolve({ found: true, name: first.formatted_address });
      }
      resolve({ found: false });
    });
  });
}
