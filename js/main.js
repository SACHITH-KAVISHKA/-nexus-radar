// OmniTrack Live — bootstrap: map, HUD, feeds and the polling scheduler.
import { settings, runtime, on, emit, setStatus } from './store.js';
import { createMap, setBaseLayer, syncTrafficOverlay, getView } from './map/mapView.js';
import { EntityLayer } from './map/entityLayer.js';
import { startBackground } from './ui/background.js';
import { renderHeader } from './ui/header.js';
import { renderSidebar } from './ui/sidebar.js';
import { createInspector } from './ui/inspector.js';
import { openSettings, setRefreshHandler } from './ui/settings.js';
import { toast } from './ui/toast.js';
import { probeProxy, loadServerConfig } from './utils/net.js';
import { haversine } from './utils/geo.js';
import { createAviationFeed } from './feeds/aviation.js';
import { createMaritimeFeed } from './feeds/maritime.js';
import { createGroundFeed } from './feeds/ground.js';

function fatal(message) {
  document.body.insertAdjacentHTML('beforeend', `<div class="fixed inset-0 z-[100] grid place-items-center p-6 text-center bg-[#060913]">
    <div class="hud-panel max-w-md p-6"><div class="text-lg font-semibold text-white mb-2">OmniTrack Live couldn't start</div>
    <p class="text-sm text-slate-400">${message}</p></div></div>`);
}

async function boot() {
  if (!window.L) {
    fatal('The map library (Leaflet) failed to load from the CDN. Check your internet connection or content blocker and reload.');
    return;
  }

  const map = createMap();
  startBackground(document.getElementById('bg-canvas'), map);

  const inspectorRef = {};
  const entityLayer = new EntityLayer(map, {
    onSelect: (r) => inspectorRef.inspector?.open(r),
    onCounts: (counts) => { runtime.counts = counts; emit('counts', counts); },
  });
  Object.assign(entityLayer.enabled, settings.layers);
  inspectorRef.inspector = createInspector({ entityLayer });

  const onData = (kind, entities) => entityLayer.setData(kind, entities);
  const feeds = {
    plane: createAviationFeed({ onData }),
    ship: createMaritimeFeed({ onData }),
    vehicle: createGroundFeed({ onData }),
  };

  // ---------- scheduler ----------
  let timer = null;
  let lastPollView = null;

  async function pollKinds(kinds) {
    if (runtime.paused) return;
    const view = getView();
    lastPollView = view;
    await Promise.allSettled(kinds.filter((k) => settings.layers[k]).map((k) => feeds[k].poll(view).catch((err) => {
      console.error(`[${k}] feed error`, err);
      setStatus(k, { state: 'error', source: 'Error', detail: err.message });
    })));
  }

  function schedule() {
    clearInterval(timer);
    const period = settings.interval * 1000;
    const startAt = Date.now();
    emit('schedule', { nextAt: startAt + period, period });
    timer = setInterval(() => {
      pollKinds(['plane', 'ship', 'vehicle']);
      emit('schedule', { nextAt: Date.now() + period, period });
    }, period);
  }

  const refreshNow = () => { pollKinds(['plane', 'ship', 'vehicle']); schedule(); };
  setRefreshHandler(refreshNow);

  // Re-poll after the user pans far enough that the current data no longer covers the view.
  let moveTimer;
  map.on('moveend', () => {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      if (!lastPollView) return;
      const v = getView();
      const moved = haversine(lastPollView.center.lat, lastPollView.center.lon, v.center.lat, v.center.lon);
      const viewKm = haversine(v.bounds.south, v.bounds.west, v.bounds.north, v.bounds.east);
      const zoomChanged = Math.abs(v.zoom - lastPollView.zoom) >= 1;
      if (moved > viewKm * 0.2 || zoomChanged) refreshNow();
    }, 700);
  });

  // ---------- HUD ----------
  renderHeader({
    onPreset: (p) => {
      entityLayer.select(null);
      map.flyTo([p.lat, p.lon], p.zoom, { duration: 2.2 });
      toast(`Jumping to ${p.name}`, { type: 'info', key: `preset-${p.id}-${Date.now()}`, ttl: 2200 });
    },
    onSettings: openSettings,
  });

  let trafficLayer = null;
  const syncTraffic = () => {
    trafficLayer = syncTrafficOverlay(settings.layers.vehicle);
    trafficLayer?.on?.('ot-key-error', () => toast('TomTom tiles failed to load — the API key may be invalid or over quota.', { type: 'error', title: 'TomTom traffic', key: 'tt-err' }));
  };

  renderSidebar({
    entityLayer,
    onRefresh: refreshNow,
    onBaseLayer: setBaseLayer,
    onSettings: openSettings,
    onTrafficToggle: () => { syncTraffic(); pollKinds(['vehicle']); },
    onLayerToggle: (kind, enabled) => {
      entityLayer.enabled[kind] = enabled;
      if (enabled) pollKinds([kind]);
      else {
        if (entityLayer.getSelected()?.entity.kind === kind) entityLayer.select(null);
        entityLayer.clearKind(kind);
        setStatus(kind, { state: 'idle', source: 'Layer hidden' });
      }
      if (kind === 'vehicle') syncTraffic();
    },
  });

  on('settings', ({ patch }) => {
    if ('interval' in patch) schedule();
    if ('tomtomKey' in patch || 'tomtomOverlay' in patch) syncTraffic();
    if ('simFallback' in patch || 'useProxy' in patch || 'aisstreamKey' in patch || 'tomtomKey' in patch) refreshNow();
  });
  on('paused', (paused) => {
    if (paused) toast('Live feed paused. Markers keep extrapolating from their last fix.', { type: 'info', key: `pause-${Date.now()}`, ttl: 3000 });
    else refreshNow();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !runtime.paused) refreshNow();
  });

  window.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea')) return;
    if (e.key === 'Escape') entityLayer.select(null);
    if (e.key === '/') { e.preventDefault(); document.getElementById('sb-search')?.focus(); }
  });

  // Detect the CORS proxy and pull any server-provided API keys before the first poll.
  await Promise.all([probeProxy(), loadServerConfig()]);
  syncTraffic();
  // Keys set later on the server (e.g. new Vercel env vars) are picked up without a reload.
  setInterval(async () => {
    const before = JSON.stringify(runtime.serverKeys);
    await loadServerConfig();
    if (JSON.stringify(runtime.serverKeys) !== before) { syncTraffic(); refreshNow(); }
  }, 10 * 60_000);
  pollKinds(['plane', 'ship', 'vehicle']);
  schedule();
  toast('Fetching live aircraft, vessels and road traffic from the internet. Click any marker for telemetry.', { type: 'success', title: 'OmniTrack Live online', key: 'boot', ttl: 4500 });

  // Expose for debugging in the console.
  window.omnitrack = { map, entityLayer, feeds, settings, runtime };
}

boot().catch((err) => {
  console.error(err);
  fatal(err.message);
});
