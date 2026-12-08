// Static configuration: palette, presets, endpoints and defaults.

export const COLORS = {
  plane: '#06b6d4',
  ship: '#10b981',
  vehicle: '#f59e0b',
};

export const KIND_META = {
  plane: { label: 'Planes', sub: 'ADS-B aviation', icon: 'plane', color: COLORS.plane },
  ship: { label: 'Ships & Boats', sub: 'AIS maritime', icon: 'ship', color: COLORS.ship },
  vehicle: { label: 'Vehicles & Traffic', sub: 'Road telemetry', icon: 'car', color: COLORS.vehicle },
};

export const PRESETS = [
  { id: 'channel', name: 'English Channel', short: 'Channel', lat: 50.95, lon: 1.35, zoom: 9 },
  { id: 'singapore', name: 'Singapore Strait', short: 'Singapore', lat: 1.24, lon: 103.86, zoom: 11 },
  { id: 'nyc', name: 'New York / JFK', short: 'New York', lat: 40.6, lon: -73.86, zoom: 10 },
  { id: 'helsinki', name: 'Helsinki / Baltic Sea', short: 'Helsinki', lat: 60.12, lon: 24.95, zoom: 10 },
  { id: 'colombo', name: 'Colombo Port & Airspace', short: 'Colombo', lat: 6.94, lon: 79.83, zoom: 10 },
  { id: 'tokyo', name: 'Tokyo Bay', short: 'Tokyo Bay', lat: 35.5, lon: 139.8, zoom: 10 },
];

export const BASE_LAYERS = {
  // Keyless dark canvas (CARTO's free dark tiles now require an API key).
  dark: {
    name: 'Dark',
    icon: 'map',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    labels: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
    options: { maxZoom: 18, maxNativeZoom: 16, attribution: 'Basemap &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors' },
  },
  satellite: {
    name: 'Satellite',
    icon: 'satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    options: { maxZoom: 19, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' },
  },
  osm: {
    name: 'OpenStreetMap',
    icon: 'globe',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    options: { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' },
  },
};

export const ENDPOINTS = {
  adsbLol: (lat, lon, radiusNm) => `https://api.adsb.lol/v2/point/${lat.toFixed(4)}/${lon.toFixed(4)}/${radiusNm}`,
  adsbFi: (lat, lon, radiusNm) => `https://opendata.adsb.fi/api/v2/lat/${lat.toFixed(4)}/lon/${lon.toFixed(4)}/dist/${radiusNm}`,
  opensky: (b) => `https://opensky-network.org/api/states/all?lamin=${b.south.toFixed(3)}&lomin=${b.west.toFixed(3)}&lamax=${b.north.toFixed(3)}&lomax=${b.east.toFixed(3)}`,
  digitrafficLocations: (fromMs) => `https://meri.digitraffic.fi/api/ais/v1/locations?from=${Math.round(fromMs)}`,
  digitrafficVessels: 'https://meri.digitraffic.fi/api/ais/v1/vessels',
  aisstream: 'wss://stream.aisstream.io/v0/stream',
  // Public Overpass mirrors are often overloaded; they are tried in order, then OSRM, then a synthetic grid.
  overpass: [
    'https://overpass-api.de/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ],
  osrmRoute: (pts) => `https://router.project-osrm.org/route/v1/driving/${pts.map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`).join(';')}?overview=full&geometries=geojson&steps=true`,
  // Fintraffic Digitraffic road: keyless live traffic measurement stations (Finland).
  tmsStations: 'https://tie.digitraffic.fi/api/tms/v1/stations',
  tmsData: 'https://tie.digitraffic.fi/api/tms/v1/stations/data',
  tomtomFlow: 'https://{s}.api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key={key}',
  tomtomIncidents: 'https://{s}.api.tomtom.com/traffic/map/4/tile/incidents/s3/{z}/{x}/{y}.png?key={key}',
};

// Area covered by the Fintraffic Digitraffic AIS network (Finnish coast, Gulf of Finland, Baltic).
export const DIGITRAFFIC_BOUNDS = { south: 53.5, west: 9.0, north: 66.5, east: 32.5 };
// Area covered by the Digitraffic live road traffic sensors (mainland Finland).
export const TMS_BOUNDS = { south: 59.6, west: 19.0, north: 70.2, east: 31.7 };

// Upper bounds on rendered markers per layer so the DOM stays fast.
export const LIMITS = { plane: 900, ship: 700, vehicle: 450 };

export const DEFAULTS = {
  interval: 10,
  base: 'dark',
  layers: { plane: true, ship: true, vehicle: true },
  view: { lat: 50.95, lon: 1.35, zoom: 9 },
  aisstreamKey: '',
  tomtomKey: '',
  tomtomOverlay: true,
  useProxy: true,
  simFallback: true,
};
