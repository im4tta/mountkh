import { lazy, Suspense, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { I18N } from './lib/i18n';
import { useLocalStorage } from './hooks/useLocalStorage';
import { elevationOf, haversine } from './lib/utils';
import Header from './components/Header';
import FilterPanel from './components/FilterPanel';
import ListView from './components/ListView';
import MapView from './components/MapView';
import ProvincesView from './components/ProvincesView';
import ErrorBoundary from './components/ErrorBoundary';
import { m, AnimatePresence } from 'motion/react';
import Onboarding from './components/Onboarding';
import SavedView from './components/SavedView';
import { answer as guideAnswer } from './lib/guide';
import { copyText } from './lib/utils';
import { readRouteFile, ROUTE_ACCEPT } from './lib/routeImport';
import { simplify, trackDistance } from './lib/hiking';

const TerrainView = lazy(() => import('./components/TerrainView'));
const SummitView = lazy(() => import('./components/SummitView'));
const HikeView = lazy(() => import('./components/HikeView'));
const ProfileView = lazy(() => import('./components/ProfileView'));
const GuideView = lazy(() => import('./components/GuideView'));
const RouteView = lazy(() => import('./components/RouteView'));
import { useHikeRecorder } from './hooks/useHikeRecorder';
import { peaksPassed, MIN_SAVE_M } from './lib/hiking';
import DetailPanel from './components/DetailPanel';
import Sidebar from './components/Sidebar';
import StatsBar from './components/StatsBar';
import Toast from './components/Toast';
import Splash from './components/Splash';

function useTheme() {
  const [theme, setTheme] = useLocalStorage('mountkh_theme', 'light');
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);
  const toggle = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  return [theme === 'dark' ? 'dark' : 'light', toggle];
}

export default function App() {
  const [theme, toggleTheme] = useTheme();
  const [lang, setLang] = useLocalStorage('mountkh_lang', 'km');
  const [favorites, setFavorites] = useLocalStorage('mountkh_favs', []);
  const [mountainsRaw, setMountainsRaw] = useState([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState('all');
  const [fcode, setFcode] = useState('');
  const [country, setCountry] = useState('');
  const [province, setProvince] = useState('');
  const [elevBand, setElevBand] = useState('');
  const [sort, setSort] = useState('elev-desc');
  const [favFilter, setFavFilter] = useState(false);
  const [myPos, setMyPos] = useState(null); // kept in memory only, never stored or sent anywhere
  const [locating, setLocating] = useState(false);

  const [view, setView] = useState('list');
  const [provider, setProvider] = useState('google');
  const [homeSkin, setHomeSkin] = useLocalStorage('mountkh_home_v3', 'trail');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [detailMountain, setDetailMountain] = useState(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [mapFocus, setMapFocus] = useState(null);
  const [summitMountain, setSummitMountain] = useState(null);
  const [toast, setToast] = useState('');
  const [hikes, setHikes] = useLocalStorage('mountkh_hikes_v1', []);
  const [bagged, setBagged] = useLocalStorage('mountkh_bagged_v1', {});
  const [pendingHike, setPendingHike] = useState(null);
  const [onboarded, setOnboarded] = useLocalStorage('mountkh_onboarded_v1', false);
  const [chat, setChat] = useState([]); // guide conversation, kept for the session only
  const [guideBusy, setGuideBusy] = useState(false);
  const [routes, setRoutes] = useLocalStorage('mountkh_routes_v1', []); // imported route files
  const [dropActive, setDropActive] = useState(false);
  const routeInputRef = useRef(null);
  const [routeSpec, setRouteSpec] = useState(null); // 3D trail view: { kind: 'trail', peak } | { kind: 'hike', hike }
  const rec = useHikeRecorder();

  const t = useCallback((key) => I18N[lang]?.[key] ?? I18N.en[key] ?? key, [lang]);

  useEffect(() => {
    let cancelled = false;
    fetch('/mountains-kh.json')
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((data) => {
        if (cancelled) return;
        setMountainsRaw(data.map((m) => ({ ...m, _name: m.name || m.ascii || '' })));
        setLoading(false);
      })
      .catch((err) => { console.error(err); if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const distances = useMemo(() => {
    if (!myPos) return null;
    const out = {};
    for (const m of mountainsRaw) out[m.id] = haversine(myPos.lat, myPos.lon, m.lat, m.lon);
    return out;
  }, [myPos, mountainsRaw]);

  const filtered = useMemo(() => {
    let res = mountainsRaw.slice();
    const q = search.trim().toLowerCase();
    if (q) res = res.filter((m) => m._name.toLowerCase().includes(q) || m.ascii?.toLowerCase().includes(q) || m.alt?.toLowerCase().includes(q));
    if (fcode) res = res.filter((m) => m.fcode === fcode);
    if (country) res = res.filter((m) => m.country === country);
    if (province) res = res.filter((m) => m.province === province);
    if (favFilter) res = res.filter((m) => favorites.includes(String(m.id)));
    if (activeTab === 'mountain') res = res.filter((m) => m.fcode === 'MT');
    else if (activeTab === 'hill') res = res.filter((m) => m.fcode === 'HLL' || m.fcode === 'HLLS');
    else if (activeTab === 'peak') res = res.filter((m) => m.fcode === 'PK');
    else if (activeTab === 'favorites') res = res.filter((m) => favorites.includes(String(m.id)));
    else if (activeTab === 'elevation') res = res.filter((m) => (elevationOf(m) || 0) > 0);
    else if (activeTab === 'high') res = res.filter((m) => (elevationOf(m) || 0) >= 1000);
    if (elevBand === 'low') res = res.filter((m) => { const e = elevationOf(m); return e > 0 && e < 300; });
    else if (elevBand === 'mid') res = res.filter((m) => { const e = elevationOf(m); return e >= 300 && e < 1000; });
    else if (elevBand === 'high') res = res.filter((m) => (elevationOf(m) || 0) >= 1000);

    if (sort === 'elev-desc') res.sort((a, b) => (elevationOf(b) || 0) - (elevationOf(a) || 0));
    else if (sort === 'elev-asc') res.sort((a, b) => (elevationOf(a) ?? Infinity) - (elevationOf(b) ?? Infinity));
    else if (sort === 'near' && distances) res.sort((a, b) => (distances[a.id] ?? Infinity) - (distances[b.id] ?? Infinity));
    else res.sort((a, b) => a._name.localeCompare(b._name));
    return res;
  }, [mountainsRaw, search, fcode, country, province, favFilter, activeTab, elevBand, sort, favorites, distances]);

  const featured = useMemo(
    () => mountainsRaw.slice().sort((a, b) => (elevationOf(b) || 0) - (elevationOf(a) || 0)).slice(0, 8),
    [mountainsRaw]
  );
  const mountainsById = useMemo(() => new Map(mountainsRaw.map((x) => [String(x.id), x])), [mountainsRaw]);
  const provinces = useMemo(() => [...new Set(mountainsRaw.map((m) => m.province).filter(Boolean))].sort(), [mountainsRaw]);
  const highest = useMemo(() => mountainsRaw.reduce((max, m) => Math.max(max, elevationOf(m) || 0), 0), [mountainsRaw]);
  const withElevCount = useMemo(() => mountainsRaw.filter((m) => (elevationOf(m) || 0) > 0).length, [mountainsRaw]);

  const filterCount = [search.trim(), fcode, country, province, elevBand, favFilter ? 'f' : '', activeTab !== 'all' ? 't' : ''].filter(Boolean).length;
  const trailHome = view === 'list' && homeSkin === 'trail';
  const showIntro = filterCount === 0 && sort !== 'name' && sort !== 'near';

  const clearFilters = useCallback(() => {
    setSearch(''); setFcode(''); setCountry(''); setProvince(''); setElevBand(''); setFavFilter(false); setActiveTab('all');
  }, []);

  const toggleFav = useCallback((id) => {
    setFavorites((prev) => {
      const key = String(id);
      return prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key];
    });
  }, [setFavorites]);

  const showToast = useCallback((msg) => setToast(msg), []);

  // Sort by distance needs the user's position; ask only when they pick it.
  const changeSort = useCallback((value) => {
    if (value !== 'near' || myPos) { setSort(value); return; }
    if (!navigator.geolocation) { setToast(t('nearFail')); return; }
    setLocating(true);
    setToast(t('nearLocating'));
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLocating(false); setMyPos({ lat: pos.coords.latitude, lon: pos.coords.longitude }); setSort('near'); setToast(''); },
      () => { setLocating(false); setToast(t('nearFail')); },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 },
    );
  }, [myPos, t]);
  const toggleNear = useCallback(() => changeSort(sort === 'near' ? 'elev-desc' : 'near'), [changeSort, sort]);

  // One-off position fix (map locate button, guide questions). Resolves null on failure.
  const locate = useCallback(() => new Promise((resolve) => {
    if (!navigator.geolocation) { setToast(t('nearFail')); resolve(null); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { const p = { lat: pos.coords.latitude, lon: pos.coords.longitude, at: Date.now() }; setLocating(false); setMyPos(p); resolve(p); },
      () => { setLocating(false); setToast(t('nearFail')); resolve(null); },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 },
    );
  }), [t]);

  const askGuide = useCallback(async (question) => {
    setView('guide');
    setDetailOpen(false);
    const now = Date.now();
    setChat((c) => [...c, { id: `u${now}`, role: 'user', text: question, at: now }]);
    setGuideBusy(true);
    let res = guideAnswer(question, { mountains: mountainsRaw, myPos });
    if (res.needsLocation) {
      const p = await locate();
      res = p ? guideAnswer(question, { mountains: mountainsRaw, myPos: p }) : { key: 'gNeedLoc', vars: {}, peaks: [] };
    }
    await new Promise((r) => setTimeout(r, 350)); // a beat so the reply reads as a reply
    setGuideBusy(false);
    setChat((c) => [...c, {
      id: `g${Date.now()}`, role: 'guide', at: Date.now(), key: res.key, vars: res.vars || {},
      peakIds: (res.peaks || []).filter((p) => !res.peak).map((p) => p.id),
      dists: (res.peaks || []).map((p) => p._dist ?? null),
      peakId: res.peak?.id ?? null,
    }]);
  }, [mountainsRaw, myPos, locate]);

  // ---- route files (GPX, KML, GeoJSON, TCX): parsed on the device, opened in the 3D trail view ----
  const saveRoute = useCallback((r) => {
    setRoutes((prev) => [{
      id: r.id, name: r.name, format: r.format, startedAt: r.startedAt, duration: r.duration,
      waypoints: r.waypoints, points: simplify(r.points, 1500), distance: trackDistance(r.points), savedAt: Date.now(),
    }, ...prev.filter((x) => x.id !== r.id)]);
    setToast(t('routeSaved'));
  }, [setRoutes, t]);

  const importRouteFile = useCallback(async (file) => {
    try {
      const r = await readRouteFile(file);
      const route = { id: `r${Date.now()}`, ...r };
      setDetailOpen(false);
      setRouteSpec({ kind: 'file', route, onSave: () => saveRoute(route) });
    } catch (e) {
      setToast(t(`importErr_${e?.code || 'invalid'}`));
    }
  }, [saveRoute, t]);

  const openRoutePicker = useCallback(() => routeInputRef.current?.click(), []);

  // drop a route file anywhere on the app (desktop)
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
    const enter = (e) => { if (!hasFiles(e)) return; depth++; setDropActive(true); };
    const over = (e) => { if (hasFiles(e)) e.preventDefault(); };
    const leave = (e) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) setDropActive(false); };
    const drop = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); depth = 0; setDropActive(false);
      const f = e.dataTransfer.files?.[0];
      if (f) importRouteFile(f);
    };
    window.addEventListener('dragenter', enter); window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave); window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragenter', enter); window.removeEventListener('dragover', over); window.removeEventListener('dragleave', leave); window.removeEventListener('drop', drop); };
  }, [importRouteFile]);

  // "Open with MountKH" for .gpx/.kml/.geojson/.tcx when installed (manifest file_handlers)
  useEffect(() => {
    if (!('launchQueue' in window)) return;
    window.launchQueue.setConsumer(async (params) => {
      const handle = params?.files?.[0];
      if (handle) importRouteFile(await handle.getFile());
    });
  }, [importRouteFile]);

  const sharePeak = useCallback(async (mt) => {
    const url = `${location.origin}${location.pathname}#m/${mt.id}`;
    try {
      if (navigator.share) { await navigator.share({ title: `${mt._name} · MountKH`, url }); return; }
    } catch (e) { if (e?.name === 'AbortError') return; }
    if (await copyText(url)) setToast(t('linkCopied'));
  }, [t]);

  const goHome = useCallback(() => {
    clearFilters();
    setSort('elev-desc');
    setView('list');
    setDetailOpen(false);
    setDetailMountain(null);
    setSidebarOpen(false);
    setFiltersOpen(false);
    setMapFocus(null);
    try { history.replaceState(null, '', `${location.pathname}${location.search}`); } catch { /* ignore */ }
  }, [clearFilters]);

  const showDetail = useCallback((m) => {
    setDetailMountain(m);
    setDetailOpen(true);
    try { history.replaceState(null, '', `${location.pathname}${location.search}#m/${m.id}`); } catch { /* ignore */ }
  }, []);

  const hideDetail = useCallback(() => {
    setDetailOpen(false);
    try { history.replaceState(null, '', `${location.pathname}${location.search}`); } catch { /* ignore */ }
  }, []);

  const showOnMap = useCallback((m) => {
    setDetailOpen(false);
    setView('map');
    if (Number.isFinite(m?.lat) && Number.isFinite(m?.lon)) setMapFocus({ lat: m.lat, lon: m.lon, id: m.id, at: Date.now() });
  }, []);

  const showSummit = useCallback((m) => {
    setDetailOpen(false);
    setSummitMountain(m);
  }, []);

  // ---- hiking ----
  const startHike = useCallback((m) => {
    setDetailOpen(false);
    if (rec.status === 'idle' && m) rec.setTarget(m);
    setView('hike');
  }, [rec]);

  const finishHike = useCallback(() => setPendingHike(rec.finish()), [rec]);

  const saveHike = useCallback(() => {
    const h = pendingHike;
    if (!h || h.distance < MIN_SAVE_M) return;
    const passed = peaksPassed(h.points, mountainsRaw, 80);
    setHikes((prev) => [h, ...prev.filter((x) => x.id !== h.id)]);
    if (passed.length) setBagged((prev) => {
      const next = { ...prev };
      passed.forEach((m) => { next[String(m.id)] ??= { at: h.endedAt, hikeId: h.id }; });
      return next;
    });
    setPendingHike(null);
    setToast(t('hikeSaved'));
  }, [pendingHike, mountainsRaw, setHikes, setBagged, t]);

  const toggleBagged = useCallback((m) => {
    setBagged((prev) => {
      const key = String(m.id);
      const next = { ...prev };
      if (next[key]) delete next[key]; else next[key] = { at: Date.now(), hikeId: null };
      return next;
    });
  }, [setBagged]);

  // Reaching a summit while recording bags it straight away
  const fixLat = rec.live.fix?.lat, fixLon = rec.live.fix?.lon, fixAcc = rec.live.fix?.acc;
  useEffect(() => {
    if (rec.status !== 'recording' || fixLat == null || !mountainsRaw.length || fixAcc > 40) return;
    const here = peaksPassed([{ lat: fixLat, lon: fixLon }], mountainsRaw, 60);
    const fresh = here.filter((m) => !bagged[String(m.id)]);
    if (!fresh.length) return;
    setBagged((prev) => {
      const next = { ...prev };
      fresh.forEach((m) => { next[String(m.id)] ??= { at: Date.now(), hikeId: `h-live` }; });
      return next;
    });
    setToast(`${t('baggedToast')} ${fresh.map((m) => m._name || m.name).join(', ')}`);
  }, [rec.status, fixLat, fixLon, fixAcc, mountainsRaw, bagged, setBagged, t]);

  const shuffle = useCallback(() => {
    const pool = filtered.length ? filtered : mountainsRaw;
    if (pool.length) showDetail(pool[Math.floor(Math.random() * pool.length)]);
  }, [filtered, mountainsRaw, showDetail]);

  useEffect(() => {
    if (!mountainsRaw.length) return;
    const openFromHash = () => {
      const match = location.hash.match(/^#m\/(\d+)$/);
      if (!match) return;
      const m = mountainsRaw.find((item) => String(item.id) === match[1]);
      if (m) { setDetailMountain(m); setDetailOpen(true); }
    };
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
  }, [mountainsRaw]);

  useEffect(() => {
    const handler = (e) => { if (e.key === 'Escape') { hideDetail(); setSidebarOpen(false); setFiltersOpen(false); } };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [hideDetail]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    if (import.meta.env.PROD) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    } else {
      navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
    }
  }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  return (
    <div className="app-root flex h-full flex-col">
      {loading && <Splash visible={loading} />}

      <Header
        search={search} onSearch={setSearch}
        activeTab={activeTab} onTabChange={setActiveTab}
        view={view} onViewChange={setView} recStatus={rec.status}
        theme={theme} onToggleTheme={toggleTheme}
        lang={lang} onToggleLang={() => setLang((l) => (l === 'km' ? 'en' : 'km'))}
        onMenu={() => setSidebarOpen(true)} onHome={goHome}
        sort={sort} onSortChange={changeSort} nearBusy={locating} onToggleNear={toggleNear}
        filtersOpen={filtersOpen} onToggleFilters={() => setFiltersOpen((v) => !v)}
        filterCount={filterCount} onClearFilters={clearFilters}
        onShuffle={shuffle} t={t}
        hideMobile={trailHome || ['hike', 'me', 'guide', 'saved', 'map'].includes(view)}
      />

      <FilterPanel
        open={filtersOpen} onClose={() => setFiltersOpen(false)} resultCount={filtered.length} t={t} lang={lang}
        fcode={fcode} onFcodeChange={setFcode}
        country={country} onCountryChange={setCountry}
        province={province} onProvinceChange={setProvince} provinces={provinces}
        sort={sort} onSortChange={changeSort}
        elevBand={elevBand} onElevBandChange={setElevBand}
        favFilter={favFilter} onFavFilterChange={setFavFilter}
        onClear={clearFilters} filterCount={filterCount}
      />

      {!['provinces', 'hike', 'me', 'guide', 'saved'].includes(view) && (
        <div className={trailHome || view === 'map' ? 'max-md:hidden' : ''}><StatsBar
          total={mountainsRaw.length} showing={filtered.length} search={search.trim()} provider={provider}
          province={province} onClearProvince={() => setProvince('')} lang={lang} t={t}
        /></div>
      )}

      <main className="app-main relative min-h-0 flex-1">
        <ErrorBoundary resetKey={`${view}-${provider}`}>
          <m.div key={view} className="h-full" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}>
        {view === 'list' ? (
          <ListView
            mountains={filtered} featured={featured} skin={homeSkin}
            total={mountainsRaw.length} highest={highest} withElev={withElevCount}
            favorites={favorites} onToggleFav={toggleFav} onSelect={showDetail}
            search={search} onSearch={setSearch}
            activeTab={activeTab} onTabChange={setActiveTab}
            lang={lang} t={t} onClear={clearFilters}
            onExploreMap={() => setView('map')} showIntro={showIntro} focus={!!province || sort === 'near'} distances={distances}
            onSummit={showSummit} onProvinces={() => setView('provinces')}
            sort={sort} onNear={toggleNear} nearBusy={locating} filterCount={filterCount} onToggleFilters={() => setFiltersOpen((v) => !v)}
            onMenu={() => setSidebarOpen(true)} onToggleTheme={toggleTheme} onToggleLang={() => setLang((l) => (l === 'km' ? 'en' : 'km'))} theme={theme}
            allMountains={mountainsRaw} province={province}
            onPickProvince={(p) => { setProvince(p); setActiveTab('all'); }}
            onAsk={askGuide} onOpenMe={() => setView('me')} onStartHike={startHike} onShare={sharePeak}
          />
        ) : view === 'provinces' ? (
          <ProvincesView
            mountains={mountainsRaw} lang={lang} t={t} activeProvince={province}
            onPick={(p) => { setProvince(p); setActiveTab('all'); setView('list'); }}
          />
        ) : view === 'hike' ? (
          <Suspense fallback={null}>
            <HikeView
              rec={rec} mountains={mountainsRaw} pending={pendingHike}
              onFinish={finishHike} onSave={saveHike} onDiscard={() => setPendingHike(null)}
              onView3d={(h) => setRouteSpec({ kind: 'hike', hike: h })}
              lang={lang} t={t}
            />
          </Suspense>
        ) : view === 'me' ? (
          <Suspense fallback={null}>
            <ProfileView
              hikes={hikes} bagged={bagged} mountains={mountainsRaw} favoritesCount={favorites.length}
              onDeleteHike={(id) => setHikes((prev) => prev.filter((h) => h.id !== id))}
              onOpenPeak={showDetail}
              onShowSaved={() => { setActiveTab('favorites'); setView('list'); }}
              onView3d={(h) => setRouteSpec({ kind: 'hike', hike: h })}
              routes={routes} onImport={openRoutePicker}
              onOpenRoute={(r) => setRouteSpec({ kind: 'file', route: r, saved: true })}
              onDeleteRoute={(id) => setRoutes((prev) => prev.filter((r) => r.id !== id))}
              lang={lang} t={t}
            />
          </Suspense>
        ) : view === 'guide' ? (
          <Suspense fallback={null}>
            <GuideView
              messages={chat} busy={guideBusy} onAsk={askGuide} onNew={() => setChat([])}
              onMenu={() => setSidebarOpen(true)} mountains={mountainsRaw} byId={mountainsById}
              onSelect={showDetail} onStartHike={startHike} onSummit={showSummit} lang={lang} t={t}
            />
          </Suspense>
        ) : view === 'saved' ? (
          <SavedView mountains={mountainsRaw} favorites={favorites} onToggleFav={toggleFav} onSelect={showDetail} lang={lang} t={t} />
        ) : view === 'map' ? (
          <MapView
            mountains={filtered} provider={provider} onProviderChange={setProvider}
            onSelect={showDetail} theme={theme} focusTarget={mapFocus} t={t} myPos={myPos} lang={lang}
            search={search} onSearch={setSearch} activeTab={activeTab} onTabChange={setActiveTab}
            onLocate={locate} locating={locating} onTerrain={() => setView('terrain')}
          />
        ) : (
          <Suspense fallback={<div className="grid h-full place-items-center bg-[var(--paper)]"><div className="text-xs font-semibold text-[var(--muted)]">Loading 3D terrain…</div></div>}>
            <TerrainView
              mountains={filtered} onSelect={showDetail} theme={theme}
              focusTarget={mapFocus} onSummit={showSummit} t={t}
            />
          </Suspense>
        )}
          </m.div>
        </ErrorBoundary>
      </main>

      <DetailPanel
        mountain={detailMountain} open={detailOpen} onClose={hideDetail}
        isFav={detailMountain ? favorites.includes(String(detailMountain.id)) : false}
        onToggleFav={toggleFav} t={t} lang={lang} theme={theme}
        onShowOnMap={showOnMap} onShowSummit={showSummit} onToast={showToast}
        onStartHike={startHike} onToggleBagged={toggleBagged}
        onShowTrail={(m) => { setDetailOpen(false); setRouteSpec({ kind: 'trail', peak: m }); }}
        isBagged={detailMountain ? !!bagged[String(detailMountain.id)] : false}
      />

      <Sidebar
        open={sidebarOpen} onClose={() => setSidebarOpen(false)}
        total={mountainsRaw.length} highest={highest} withElev={withElevCount}
        favoritesCount={favorites.length} t={t} lang={lang}
        homeSkin={homeSkin} onHomeSkin={setHomeSkin}
        provider={provider} onProviderChange={setProvider}
        theme={theme} onToggleTheme={toggleTheme}
      />

      <AnimatePresence>
        {!onboarded && !loading && mountainsRaw.length > 0 && (
          <Onboarding key="onb" mountains={mountainsRaw} onDone={() => setOnboarded(true)} lang={lang} onToggleLang={() => setLang((l) => (l === 'km' ? 'en' : 'km'))} t={t} />
        )}
      </AnimatePresence>

      {summitMountain && (
        <Suspense fallback={<div className="fixed inset-0 z-[1100] grid place-items-center bg-[#0d1512] text-xs text-white">Loading summit view…</div>}>
          <SummitView
            mountain={summitMountain} mountains={mountainsRaw}
            onJump={setSummitMountain} lang={lang}
            onDetails={(m) => { setSummitMountain(null); showDetail(m); }}
            onClose={() => setSummitMountain(null)} t={t}
          />
        </Suspense>
      )}

      {routeSpec && (
        <Suspense fallback={<div className="fixed inset-0 z-[1150] grid place-items-center bg-[#0d1410] text-xs text-white">…</div>}>
          <ErrorBoundary resetKey={routeSpec}>
            <RouteView spec={routeSpec} onClose={() => setRouteSpec(null)} lang={lang} t={t} />
          </ErrorBoundary>
        </Suspense>
      )}

      <input
        ref={routeInputRef} type="file" accept={ROUTE_ACCEPT} className="hidden" tabIndex={-1} aria-hidden="true"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importRouteFile(f); }}
      />
      {dropActive && (
        <div className="pointer-events-none fixed inset-3 z-[1300] grid place-items-center rounded-[32px] border-2 border-dashed border-white/80 bg-[#0c0c0d]/70 text-white backdrop-blur-sm">
          <p className="max-w-xs text-center text-[17px] font-semibold">{t('dropRoute')}</p>
        </div>
      )}

      <Toast message={toast} onHide={() => setToast('')} />
    </div>
  );
}
