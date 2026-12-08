// Leaflet map setup: base layers, optional TomTom traffic overlays and the cursor readout.
import { BASE_LAYERS, ENDPOINTS } from '../config.js';
import { settings, updateSettings, apiKey } from '../store.js';
import { recordApi } from '../utils/net.js';
import { fmtLat, fmtLon } from '../utils/geo.js';

let map;
let baseLayer;
let labelLayer;
let trafficLayers = [];

export function createMap() {
  const { lat, lon, zoom } = settings.view;
  map = L.map('map', {
    center: [lat, lon],
    zoom,
    minZoom: 3,
    maxZoom: 18,
    zoomControl: false,
    worldCopyJump: true,
    zoomSnap: 0.5,
    attributionControl: true,
  });
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  setBaseLayer(settings.base);

  const readout = document.getElementById('readout');
  const renderReadout = (latlng) => {
    const c = latlng || map.getCenter();
    readout.innerHTML = `<span class="text-cyan-400/80">${latlng ? 'CURSOR' : 'CENTER'}</span>&nbsp; ${fmtLat(c.lat)} &nbsp;${fmtLon(c.lng)} &nbsp;<span class="text-slate-600">|</span>&nbsp; Z${map.getZoom().toFixed(1)}`;
  };
  map.on('mousemove', (e) => renderReadout(e.latlng));
  map.on('mouseout moveend', () => renderReadout());
  map.on('moveend', () => {
    const c = map.getCenter();
    updateSettings({ view: { lat: +c.lat.toFixed(4), lon: +c.lng.toFixed(4), zoom: map.getZoom() } });
  });
  renderReadout();
  return map;
}

export function setBaseLayer(key) {
  const def = BASE_LAYERS[key] || BASE_LAYERS.dark;
  if (baseLayer) map.removeLayer(baseLayer);
  if (labelLayer) { map.removeLayer(labelLayer); labelLayer = null; }
  baseLayer = L.tileLayer(def.url, { ...def.options, className: key === 'dark' ? '' : 'tile-dim', crossOrigin: true }).addTo(map);
  baseLayer.bringToBack();
  if (def.labels) {
    if (!map.getPane('labels')) {
      const pane = map.createPane('labels');
      pane.style.zIndex = 250; // above base tiles, below traffic overlays and markers
      pane.style.pointerEvents = 'none';
    }
    labelLayer = L.tileLayer(def.labels, { maxZoom: def.options.maxZoom, maxNativeZoom: def.options.maxNativeZoom, pane: 'labels', crossOrigin: true }).addTo(map);
  }
  if (settings.base !== key) updateSettings({ base: key });
}

// TomTom live traffic flow + incidents, only when a key is configured and the overlay is enabled.
export function syncTrafficOverlay(vehicleLayerOn) {
  const want = Boolean(apiKey('tomtomKey') && settings.tomtomOverlay && vehicleLayerOn);
  trafficLayers.forEach((l) => map.removeLayer(l));
  trafficLayers = [];
  if (!want) return false;
  const key = encodeURIComponent(apiKey('tomtomKey'));
  const opts = { subdomains: 'abcd', maxZoom: 22, opacity: 0.85, zIndex: 5, attribution: 'Traffic &copy; <a href="https://www.tomtom.com">TomTom</a>' };
  const flow = L.tileLayer(ENDPOINTS.tomtomFlow.replace('{key}', key), opts);
  const incidents = L.tileLayer(ENDPOINTS.tomtomIncidents.replace('{key}', key), { ...opts, opacity: 1, zIndex: 6 });
  let errors = 0;
  let lastRecord = 0;
  flow.on('tileload', () => {
    errors = 0;
    if (Date.now() - lastRecord > 5000) { lastRecord = Date.now(); recordApi('api.tomtom.com', { ok: true, via: 'map tiles', error: '' }); }
  });
  flow.on('tileerror', () => {
    errors += 1;
    if (errors === 6) { flow.fire('ot-key-error'); recordApi('api.tomtom.com', { ok: false, via: 'map tiles', error: 'tiles rejected (key invalid or over quota)' }); }
  });
  trafficLayers = [flow, incidents];
  trafficLayers.forEach((l) => l.addTo(map));
  return flow;
}

export function getView() {
  const b = map.getBounds();
  const c = map.getCenter();
  const lon = ((c.lng + 540) % 360) - 180;
  const shift = c.lng - lon;
  return {
    center: { lat: c.lat, lon },
    bounds: { south: b.getSouth(), north: b.getNorth(), west: b.getWest() - shift, east: b.getEast() - shift },
    zoom: map.getZoom(),
  };
}
