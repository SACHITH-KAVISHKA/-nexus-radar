// Road traffic layer.
//  • Live (keyless): Fintraffic Digitraffic traffic measurement stations — real speeds + volumes, updated every minute.
//  • Modelled vehicles drive a flow model on real road geometry, loaded from (in order):
//      OpenStreetMap Overpass mirrors → OSRM public router (real roads, works when Overpass is overloaded)
//      → synthetic arterial grid near major cities (offline).
//  • TomTom live flow/incident tiles are layered on the map separately (mapView.syncTrafficOverlay) when a key
//    is configured by the user or provided by the server.
import { ENDPOINTS, LIMITS, TMS_BOUNDS } from '../config.js';
import { settings, setStatus, apiKey } from '../store.js';
import { fetchJSON, describeError } from '../utils/net.js';
import { haversine, destination, offsetKm, normDeg, toRad, boundsIntersect, inBounds, padBounds } from '../utils/geo.js';
import { buildPath, pointAt, pingPong, wrap } from '../sim/path.js';
import { rng, pick, range, hex } from '../utils/random.js';
import { toast } from '../ui/toast.js';

const MIN_ZOOM = 9;
const SENSOR_MIN_ZOOM = 7;
const SENSOR_POLL_MS = 60_000; // Digitraffic publishes new station values once a minute
const SENSOR_LIMIT = 160;
const MIRROR_COOLDOWN_MS = 5 * 60_000;
const BOX_DEG = 0.11; // half-size of the road query box (~12 km)
const REFETCH_KM = 9;

const CLASS = {
  motorway: { speed: [92, 125], spacing: 0.45, label: 'Motorway' },
  trunk: { speed: [70, 100], spacing: 0.6, label: 'Trunk road' },
  primary: { speed: [38, 62], spacing: 0.75, label: 'Primary arterial' },
  secondary: { speed: [30, 50], spacing: 1.3, label: 'Secondary arterial' },
};

const VEHICLE_TYPES = [
  { type: 'car', label: 'Passenger Car', w: 70, color: '#f59e0b' },
  { type: 'car', label: 'Van / LCV', w: 9, color: '#fcd34d' },
  { type: 'truck', label: 'Heavy Goods Vehicle', w: 12, color: '#fb923c' },
  { type: 'bus', label: 'Bus / Coach', w: 5, color: '#fbbf24' },
  { type: 'moto', label: 'Motorcycle', w: 4, color: '#fde68a' },
];
const TOTAL_W = VEHICLE_TYPES.reduce((a, t) => a + t.w, 0);
const EPOCH = Date.UTC(2024, 0, 1);

const key = (p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;
const isOneway = (tags) => tags.oneway === 'yes' || tags.oneway === '1' || tags.oneway === '-1' || tags.highway === 'motorway' || tags.junction === 'roundabout';

// Join OSM way fragments that share endpoints (same class + ref/name) into longer drivable polylines.
function chainWays(ways) {
  const groups = new Map();
  for (const w of ways) {
    const t = w.tags || {};
    const g = `${t.highway}|${t.ref || t.name || w.id}`;
    let pts = w.geometry.map((p) => [p.lat, p.lon]);
    if (t.oneway === '-1') pts = pts.reverse();
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push({ pts, oneway: isOneway(t), tags: t });
  }
  const roads = [];
  for (const segs of groups.values()) {
    const pool = new Set(segs);
    while (pool.size) {
      const first = pool.values().next().value;
      pool.delete(first);
      let pts = [...first.pts];
      const { oneway, tags } = first;
      let extended = true;
      while (extended) {
        extended = false;
        for (const s of pool) {
          if (s.oneway !== oneway) continue;
          const head = key(pts[0]);
          const tail = key(pts[pts.length - 1]);
          const sh = key(s.pts[0]);
          const st = key(s.pts[s.pts.length - 1]);
          if (sh === tail) pts = pts.concat(s.pts.slice(1));
          else if (st === head) pts = s.pts.slice(0, -1).concat(pts);
          else if (!oneway && st === tail) pts = pts.concat([...s.pts].reverse().slice(1));
          else if (!oneway && sh === head) pts = [...s.pts].reverse().slice(0, -1).concat(pts);
          else continue;
          pool.delete(s);
          extended = true;
        }
      }
      const path = buildPath(pts);
      if (path.length > 0.25) roads.push({ path, oneway, tags, cls: tags.highway.replace('_link', '') });
    }
  }
  return roads;
}

// Offline fallback: a synthetic arterial star around the nearest major city, fanned only over its landward side
// ([lat, lon, name, landward sector start°, sector end°]) so simulated cars never drive into the sea.
const CITIES = [
  [51.507, -0.128, 'London', 0, 360], [51.13, 1.3, 'Dover', 200, 420], [50.95, 1.86, 'Calais', 60, 250],
  [48.857, 2.352, 'Paris', 0, 360], [52.37, 4.9, 'Amsterdam', 0, 360], [51.92, 4.48, 'Rotterdam', 0, 360],
  [50.85, 4.35, 'Brussels', 0, 360], [53.55, 10.0, 'Hamburg', 0, 360], [52.52, 13.4, 'Berlin', 0, 360],
  [55.68, 12.57, 'Copenhagen', 180, 360], [59.91, 10.75, 'Oslo', 270, 450], [59.33, 18.06, 'Stockholm', 0, 360],
  [60.2, 24.94, 'Helsinki', 270, 450], [59.42, 24.75, 'Tallinn', 90, 270], [40.72, -73.8, 'Queens / JFK', 270, 450],
  [40.74, -74.17, 'Newark', 0, 360], [34.05, -118.25, 'Los Angeles', 0, 360], [1.35, 103.82, 'Singapore', 0, 360],
  [1.49, 103.74, 'Johor Bahru', 270, 450], [6.93, 79.87, 'Colombo', 10, 170], [7.29, 80.63, 'Kandy', 0, 360],
  [13.08, 80.27, 'Chennai', 180, 360], [19.1, 72.9, 'Mumbai', 330, 450], [28.61, 77.21, 'Delhi', 0, 360],
  [25.2, 55.27, 'Dubai', 90, 250], [22.32, 114.17, 'Kowloon', 0, 360], [31.23, 121.47, 'Shanghai', 0, 360],
  [35.68, 139.76, 'Tokyo', 200, 460], [35.45, 139.6, 'Yokohama', 170, 370], [35.18, 129.08, 'Busan', 270, 450],
  [34.69, 135.5, 'Osaka', 0, 180], [13.75, 100.5, 'Bangkok', 0, 360], [3.14, 101.69, 'Kuala Lumpur', 0, 360],
  [-33.87, 151.21, 'Sydney', 180, 360],
];
const CITY_RADIUS_KM = 45;

function syntheticRoads(center) {
  let city = null;
  let best = CITY_RADIUS_KM;
  for (const c of CITIES) {
    const d = haversine(center.lat, center.lon, c[0], c[1]);
    if (d < best) { best = d; city = c; }
  }
  if (!city) return [];
  const [lat, lon, name, from, to] = city;
  const full = to - from >= 360;
  const span = to - from;
  const classes = [['motorway', 'M1'], ['trunk', 'A2'], ['primary', 'R3'], ['primary', 'R4'], ['secondary', 'B5'], ['trunk', 'A6']];
  const n = full ? 6 : 4;
  const roads = classes.slice(0, n).map(([cls, ref], i) => {
    const brg = full ? (i * 360) / n + 15 : from + (span * (i + 0.5)) / n;
    const pts = [];
    for (let k = 0; k <= 10; k++) {
      const p = destination(lat, lon, normDeg(brg + Math.sin(k / 3) * 5), k * 0.9);
      pts.push([p.lat, p.lon]);
    }
    return { path: buildPath(pts), oneway: false, tags: { highway: cls, ref, name: `${name} ${ref}` }, cls };
  });
  const arc = [];
  const a0 = full ? 0 : from + 8;
  const a1 = full ? 360 : to - 8;
  for (let a = a0; a <= a1; a += 6) {
    const p = destination(lat, lon, normDeg(a), 4.5 + Math.sin(toRad(a * 3)) * 0.4);
    arc.push([p.lat, p.lon]);
  }
  roads.push({ path: buildPath(arc), oneway: false, loop: full, tags: { highway: 'primary', name: `${name} Ring Road` }, cls: 'primary' });
  return roads;
}

// ---------- OSRM fallback: real road geometry from the public routing engine ----------
// Four cross-town routes through the view centre give a realistic sample of the main roads.
function osrmClass(kmh) {
  if (kmh >= 85) return 'motorway';
  if (kmh >= 62) return 'trunk';
  if (kmh >= 38) return 'primary';
  return 'secondary';
}

function roadsFromOsrm(json) {
  const roads = [];
  for (const leg of json?.routes?.[0]?.legs || []) {
    let group = null;
    const flush = () => {
      if (!group || group.pts.length < 2) return;
      const path = buildPath(group.pts);
      if (path.length < 0.4) return;
      const kmh = group.dur ? (group.dist / group.dur) * 3.6 : 40;
      roads.push({ path, oneway: false, tags: { highway: osrmClass(kmh), ref: group.ref || undefined, name: group.name || undefined }, cls: osrmClass(kmh) });
    };
    for (const step of leg.steps || []) {
      if (step.mode !== 'driving') { flush(); group = null; continue; }
      const id = `${step.ref || ''}|${step.name || ''}`;
      const pts = (step.geometry?.coordinates || []).map(([lon, lat]) => [lat, lon]);
      if (!group || group.id !== id) {
        flush();
        group = { id, name: step.name, ref: step.ref, pts: [], dist: 0, dur: 0 };
      }
      group.pts.push(...(group.pts.length ? pts.slice(1) : pts));
      group.dist += step.distance || 0;
      group.dur += step.duration || 0;
    }
    flush();
  }
  return roads;
}

async function loadOsrmRoads(center) {
  const roads = [];
  for (const brg of [0, 90, 45, 135]) {
    const a = destination(center.lat, center.lon, brg, 9);
    const b = destination(center.lat, center.lon, brg + 180, 9);
    const json = await fetchJSON(ENDPOINTS.osrmRoute([a, b]), { timeout: 15000 });
    roads.push(...roadsFromOsrm(json));
  }
  // The same road is often crossed by several routes: keep the longest piece per name/ref.
  const best = new Map();
  for (const r of roads) {
    const k = r.tags.ref || r.tags.name;
    if (!k) { best.set(Symbol('unnamed'), r); continue; }
    if (!best.has(k) || best.get(k).path.length < r.path.length) best.set(k, r);
  }
  return [...best.values()];
}

// ---------- Live road traffic sensors (Fintraffic Digitraffic, Finland) ----------
const ROAD_PREFIX = { vt: 'Valtatie (highway)', kt: 'Kantatie (main road)', st: 'Seututie (regional road)', mt: 'Maantie (road)' };

function sensorColor(speed, freeFlow) {
  if (!Number.isFinite(speed)) return '#94a3b8';
  const r = speed / freeFlow;
  if (r >= 0.8) return '#22c55e';
  if (r >= 0.55) return '#f59e0b';
  return '#ef4444';
}

function sensorEntity(st, data) {
  const v = Object.fromEntries((data?.sensorValues || []).map((x) => [x.name, x]));
  const num = (k) => (Number.isFinite(v[k]?.value) ? v[k].value : null);
  const s1 = num('KESKINOPEUS_5MIN_LIUKUVA_SUUNTA1');
  const s2 = num('KESKINOPEUS_5MIN_LIUKUVA_SUUNTA2');
  const q1 = num('OHITUKSET_5MIN_LIUKUVA_SUUNTA1');
  const q2 = num('OHITUKSET_5MIN_LIUKUVA_SUUNTA2');
  const speeds = [s1, s2].filter((x) => x != null && x > 0);
  const speed = speeds.length ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0;
  const parts = st.name.split('_');
  const prefix = (parts[0].match(/^[a-z]+/) || [''])[0];
  const roadNo = parts[0].replace(/^[a-z]+/, '');
  const freeFlow = prefix === 'vt' ? 100 : 80;
  const label = parts.slice(1).join(' ') || st.name;
  const measured = Date.parse(v.KESKINOPEUS_5MIN_LIUKUVA_SUUNTA1?.measuredTime || data?.dataUpdatedTime || '') || Date.now();
  return {
    id: `vehicle:tms-${st.id}`,
    kind: 'vehicle',
    source: 'live',
    label,
    searchText: `${label} ${st.name} tms ${st.id} sensor`.toLowerCase(),
    lat: st.lat,
    lon: st.lon,
    heading: st.bearing ?? 0,
    course: st.bearing ?? 0,
    speed,
    ts: measured,
    props: {
      type: 'sensor',
      color: sensorColor(speeds.length ? speed : NaN, freeFlow),
      typeLabel: 'Live traffic sensor',
      station: `${st.name} (#${st.id})`,
      road: roadNo ? `${prefix.toUpperCase()} ${roadNo} · ${ROAD_PREFIX[prefix] || 'Road'}` : label,
      roadClass: ROAD_PREFIX[prefix] || 'Road',
      limit: freeFlow,
      speed1: s1,
      speed2: s2,
      volume1: q1,
      volume2: q2,
      volume: (q1 || 0) + (q2 || 0),
      sensor: true,
    },
  };
}

function buildVehicles(roads, seedKey, synthetic) {
  const rand = rng(`omnitrack-roads-${seedKey}`);
  const wanted = roads.map((r) => r.path.length / (CLASS[r.cls]?.spacing || 1.5));
  const total = wanted.reduce((a, b) => a + b, 0) || 1;
  const scale = Math.min(1, LIMITS.vehicle / total);
  const vehicles = [];
  roads.forEach((road, i) => {
    const cls = CLASS[road.cls] || CLASS.secondary;
    const limit = parseInt(road.tags.maxspeed, 10) || Math.round(cls.speed[1] / 10) * 10;
    const n = Math.max(1, Math.round(wanted[i] * scale));
    for (let k = 0; k < n; k++) {
      let r = rand() * TOTAL_W;
      let vt = VEHICLE_TYPES[0];
      for (const t of VEHICLE_TYPES) { if ((r -= t.w) <= 0) { vt = t; break; } }
      if (road.cls === 'motorway' && vt.type === 'moto' && rand() < 0.5) vt = VEHICLE_TYPES[2];
      const kmh = range(rand, ...cls.speed) * (vt.type === 'truck' || vt.type === 'bus' ? 0.85 : 1);
      const id = `VH-${hex(rand, 4)}`;
      vehicles.push({
        id,
        plate: `${pick(rand, ['KA', 'NB', 'WP', 'LX', 'TX', 'CA', 'NY', 'HL', 'SG', 'TK'])}-${Math.floor(range(rand, 1000, 9999))}`,
        vt,
        road,
        kmh,
        limit,
        s0: rand() * road.path.length * 2,
        amp: range(rand, 0.12, 0.3),
        omega: (2 * Math.PI) / range(rand, 60_000, 150_000),
        phase: rand() * Math.PI * 2,
        side: road.oneway ? 0 : 0.006,
        synthetic,
      });
    }
  });
  return vehicles.slice(0, LIMITS.vehicle);
}

function toEntity(v) {
  const kmPerMs = v.kmh / 3.6e6;
  const len = v.road.path.length;
  const motion = (now) => {
    const t = now - EPOCH;
    // speed oscillates ±amp around its cruise value: "traffic waves" along the corridor
    const s = v.s0 + kmPerMs * t + ((kmPerMs * v.amp) / v.omega) * Math.sin(v.omega * t + v.phase);
    const speed = v.kmh * (1 + v.amp * Math.cos(v.omega * t + v.phase));
    let along;
    let dir = 1;
    if (v.road.oneway || v.road.loop) along = wrap(len, s);
    else ({ s: along, dir } = pingPong(len, s));
    const p = pointAt(v.road.path, along);
    const heading = dir > 0 ? p.heading : normDeg(p.heading + 180);
    const o = v.side ? offsetKm(p.lat, p.lon, heading + 90, v.side) : p;
    return { lat: o.lat, lon: o.lon, heading, speed };
  };
  const p = motion(Date.now());
  const roadName = v.road.tags.ref && v.road.tags.name ? `${v.road.tags.ref} · ${v.road.tags.name}` : v.road.tags.ref || v.road.tags.name || 'Unnamed road';
  return {
    id: `vehicle:${v.id}`,
    kind: 'vehicle',
    source: 'sim',
    label: v.id,
    searchText: `${v.id} ${v.plate} ${roadName}`.toLowerCase(),
    lat: p.lat,
    lon: p.lon,
    heading: p.heading,
    speed: p.speed,
    ts: Date.now(),
    motion,
    props: {
      vehicleId: v.id,
      plate: v.plate,
      type: v.vt.type,
      color: v.vt.color,
      typeLabel: v.vt.label,
      road: roadName,
      roadClass: (CLASS[v.road.cls] || CLASS.secondary).label,
      limit: v.limit,
      synthetic: v.synthetic,
    },
  };
}

export function createGroundFeed({ onData }) {
  let roadsCenter = null;
  let modelled = [];
  let sensors = [];
  let source = '';
  let loading = null;
  const cache = new Map();
  // overpass mirror -> timestamp until which it is skipped; persisted so a reload doesn't wait on dead mirrors again
  const MIRROR_KEY = 'omnitrack.overpassCooldown.v1';
  const mirrorDownUntil = new Map();
  try { Object.entries(JSON.parse(localStorage.getItem(MIRROR_KEY) || '{}')).forEach(([k, v]) => mirrorDownUntil.set(k, v)); } catch { /* ignore */ }
  const saveMirrors = () => { try { localStorage.setItem(MIRROR_KEY, JSON.stringify(Object.fromEntries(mirrorDownUntil))); } catch { /* ignore */ } };

  // live sensor state
  const stations = new Map(); // id -> { id, name, lat, lon, bearing }
  let stationsLoaded = false;
  let sensorData = new Map(); // id -> station data
  let sensorFetchedAt = 0;
  let sensorNote = '';

  async function loadOverpass(center) {
    const dLon = BOX_DEG / Math.max(0.2, Math.cos(toRad(center.lat)));
    const bbox = [center.lat - BOX_DEG, center.lon - dLon, center.lat + BOX_DEG, center.lon + dLon].map((v) => v.toFixed(4)).join(',');
    const q = `[out:json][timeout:20];way["highway"~"^(motorway|trunk|primary|secondary)(_link)?$"](${bbox});out geom 1500;`;
    let lastErr = new Error('all mirrors cooling down');
    for (const base of ENDPOINTS.overpass) {
      if (Date.now() < (mirrorDownUntil.get(base) || 0)) continue;
      try {
        const json = await fetchJSON(`${base}?data=${encodeURIComponent(q)}`, { timeout: 14000 });
        if (!Array.isArray(json?.elements)) throw new Error('unexpected Overpass answer');
        const ways = json.elements.filter((e) => e.type === 'way' && e.geometry?.length > 1);
        if (mirrorDownUntil.delete(base)) saveMirrors();
        return chainWays(ways);
      } catch (err) {
        lastErr = err;
        mirrorDownUntil.set(base, Date.now() + MIRROR_COOLDOWN_MS);
        saveMirrors();
      }
    }
    throw lastErr;
  }

  async function loadRoads(center) {
    const cKey = `${center.lat.toFixed(2)},${center.lon.toFixed(2)}`;
    if (cache.has(cKey)) return cache.get(cKey);
    const remember = (result) => {
      cache.set(cKey, result);
      if (cache.size > 8) cache.delete(cache.keys().next().value);
      return result;
    };
    let overpassErr;
    try {
      return remember({ roads: await loadOverpass(center), synthetic: false, network: 'OSM arterials', key: cKey });
    } catch (err) {
      overpassErr = err;
    }
    try {
      const roads = await loadOsrmRoads(center);
      if (roads.length) return remember({ roads, synthetic: false, network: 'OSRM road network', key: cKey });
    } catch { /* fall through to the synthetic grid */ }
    const roads = syntheticRoads(center);
    toast(`OpenStreetMap road services ${describeError(overpassErr)}. ${roads.length ? 'Using a synthetic arterial grid near the closest city.' : 'No offline road model for this area.'}`, { type: 'warn', title: 'Road data fallback', key: 'roads-synth' });
    return { roads, synthetic: true, network: roads.length ? 'Synthetic grid' : 'No road model', key: cKey };
  }

  async function loadStations() {
    const json = await fetchJSON(ENDPOINTS.tmsStations, { timeout: 20000 });
    for (const f of json?.features || []) {
      const p = f.properties || {};
      const [lon, lat] = f.geometry?.coordinates || [];
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || p.collectionStatus === 'REMOVED_PERMANENTLY') continue;
      stations.set(p.id, { id: p.id, name: p.name || `TMS ${p.id}`, lat, lon, bearing: p.bearing });
    }
    stationsLoaded = true;
  }

  async function refreshSensors(view) {
    const area = padBounds(view.bounds, 0.15);
    if (view.zoom < SENSOR_MIN_ZOOM || !boundsIntersect(area, TMS_BOUNDS)) { sensors = []; sensorNote = ''; return; }
    try {
      if (!stationsLoaded) await loadStations();
      if (Date.now() - sensorFetchedAt > SENSOR_POLL_MS) {
        const json = await fetchJSON(ENDPOINTS.tmsData, { timeout: 20000 });
        sensorData = new Map((json?.stations || []).map((d) => [d.id, d]));
        sensorFetchedAt = Date.now();
      }
      const list = [];
      for (const st of stations.values()) {
        if (!inBounds(area, st.lat, st.lon)) continue;
        const d = sensorData.get(st.id);
        if (!d?.sensorValues?.length) continue;
        list.push(sensorEntity(st, d));
        if (list.length >= SENSOR_LIMIT) break;
      }
      sensors = list;
      sensorNote = '';
    } catch (err) {
      sensorNote = `Digitraffic road sensors ${describeError(err)}`;
    }
  }

  async function poll(view) {
    const tomtom = Boolean(apiKey('tomtomKey') && settings.tomtomOverlay);
    await refreshSensors(view);

    if (view.zoom < MIN_ZOOM) {
      roadsCenter = null;
      modelled = [];
      onData('vehicle', sensors);
      const live = tomtom || sensors.length > 0;
      setStatus('vehicle', {
        state: live ? 'live' : 'idle',
        source: [sensors.length ? 'Digitraffic live sensors' : null, tomtom ? 'TomTom flow tiles' : null].filter(Boolean).join(' + ') || 'Standby',
        detail: `${sensors.length ? `${sensors.length} live sensors · ` : ''}Zoom to level ${MIN_ZOOM}+ to stream road vehicles`,
      });
      return;
    }
    const needRoads = !roadsCenter || haversine(roadsCenter.lat, roadsCenter.lon, view.center.lat, view.center.lon) > REFETCH_KM;
    if (needRoads && !loading) {
      const center = { ...view.center };
      setStatus('vehicle', { state: 'idle', source: 'Loading road network…' });
      loading = loadRoads(center)
        .then(({ roads, synthetic, network, key: k }) => {
          roadsCenter = center;
          modelled = buildVehicles(roads, k, synthetic).map(toEntity);
          source = roads.length ? network : synthetic ? 'No road model' : 'No major roads here';
        })
        .finally(() => { loading = null; });
    }
    if (loading) {
      // Show live sensors straight away while the road network is still loading.
      if (sensors.length) {
        onData('vehicle', sensors);
        setStatus('vehicle', { state: 'live', source: 'Digitraffic live sensors · loading road network…', detail: `${sensors.length} live sensors` });
      }
      await loading;
    }
    onData('vehicle', [...sensors, ...modelled]);
    const live = tomtom || sensors.length > 0;
    setStatus('vehicle', {
      state: live ? 'live' : 'sim',
      source: [sensors.length ? 'Digitraffic live sensors' : null, tomtom ? 'TomTom live flow' : null, `${source} · flow model`].filter(Boolean).join(' + '),
      detail: `${sensors.length ? `${sensors.length} live sensors · ` : ''}${modelled.length} vehicles modelled on ${source.toLowerCase()}${sensorNote ? ` · ${sensorNote}` : ''}`,
    });
  }

  return { poll };
}
