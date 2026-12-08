// Live ADS-B aircraft: adsb.lol → adsb.fi (keyless, primary) → OpenSky Network (fallback) → regional simulator (last resort).
import { ENDPOINTS } from '../config.js';
import { settings, setStatus } from '../store.js';
import { fetchJSON, describeError, HttpError } from '../utils/net.js';
import { countryFromHex } from '../utils/registry.js';
import { padBounds, clamp } from '../utils/geo.js';
import { simulatedFlights } from '../sim/airSim.js';
import { toast } from '../ui/toast.js';

const RADIUS_NM = 250;
const MIN_GAP_MS = 2500; // keyless ADS-B APIs allow ~1 request/second; stay well below
const M_TO_FT = 3.28084;
const MS_TO_KT = 1.943844;

// Persisted so a page reload doesn't immediately repeat a doomed request (and its
// console CORS/403 noise) against a host that's still within its backoff window.
const BACKOFF_KEY = 'omnitrack.adsbBackoff.v2';
function loadBackoff() {
  try { return JSON.parse(localStorage.getItem(BACKOFF_KEY) || '{}') || {}; } catch { return {}; }
}
function saveBackoff(map) {
  try { localStorage.setItem(BACKOFF_KEY, JSON.stringify(map)); } catch { /* ignore */ }
}

function fromReadsb(list, now) {
  return (list || [])
    .filter((a) => Number.isFinite(a.lat) && Number.isFinite(a.lon) && a.hex)
    .map((a) => {
      const onGround = a.alt_baro === 'ground';
      const altitude = onGround ? 0 : Number(a.alt_baro) || Number(a.alt_geom) || 0;
      const track = Number.isFinite(a.track) ? a.track : Number.isFinite(a.true_heading) ? a.true_heading : a.mag_heading ?? 0;
      const callsign = (a.flight || '').trim();
      const hex = a.hex.replace(/^~/, '');
      return {
        id: `plane:${hex}`,
        kind: 'plane',
        source: 'live',
        label: callsign || a.r || hex.toUpperCase(),
        searchText: `${callsign} ${hex} ${a.r || ''} ${a.t || ''}`.toLowerCase(),
        lat: a.lat,
        lon: a.lon,
        heading: track,
        course: track,
        speed: Number(a.gs) || 0,
        ts: now - (Number(a.seen_pos) || 0) * 1000,
        props: {
          hex,
          callsign: callsign || '—',
          registration: a.r || '—',
          aircraftType: a.t || '—',
          description: a.desc || null,
          operator: a.ownOp || null,
          country: countryFromHex(hex) || '—',
          altitude,
          verticalRate: a.baro_rate ?? a.geom_rate ?? 0,
          squawk: a.squawk || '—',
          onGround,
          emergency: a.emergency && a.emergency !== 'none' ? a.emergency : null,
          category: a.category || null,
        },
      };
    });
}

function fromOpenSky(json, now) {
  return (json?.states || [])
    .filter((s) => Number.isFinite(s[5]) && Number.isFinite(s[6]))
    .map((s) => {
      const hex = s[0];
      const callsign = (s[1] || '').trim();
      const track = s[10] ?? 0;
      return {
        id: `plane:${hex}`,
        kind: 'plane',
        source: 'live',
        label: callsign || hex.toUpperCase(),
        searchText: `${callsign} ${hex}`.toLowerCase(),
        lat: s[6],
        lon: s[5],
        heading: track,
        course: track,
        speed: (s[9] || 0) * MS_TO_KT,
        ts: (s[3] || s[4]) * 1000 || now,
        props: {
          hex,
          callsign: callsign || '—',
          registration: '—',
          aircraftType: '—',
          country: s[2] || countryFromHex(hex) || '—',
          altitude: (s[7] ?? s[13] ?? 0) * M_TO_FT,
          verticalRate: (s[11] || 0) * M_TO_FT * 60,
          squawk: s[14] || '—',
          onGround: !!s[8],
        },
      };
    });
}

// Keyless readsb-style APIs, tried in order. Each has its own backoff after an HTTP error.
const ADSB_SOURCES = [
  { name: 'adsb.lol', url: (c) => ENDPOINTS.adsbLol(c.lat, c.lon, RADIUS_NM), list: (j) => j?.ac },
  { name: 'adsb.fi', url: (c) => ENDPOINTS.adsbFi(c.lat, c.lon, RADIUS_NM), list: (j) => j?.aircraft || j?.ac },
];

export function createAviationFeed({ onData }) {
  let lastCall = 0;
  let inflight = null;
  const backoff = loadBackoff();

  async function poll(view) {
    if (inflight) return inflight;
    const wait = MIN_GAP_MS - (Date.now() - lastCall);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
    inflight = run(view).finally(() => { inflight = null; });
    return inflight;
  }

  async function run({ center, bounds }) {
    const now = Date.now();
    const failures = [];

    for (const src of ADSB_SOURCES) {
      if (now < (backoff[src.name] || 0)) continue;
      try {
        const json = await fetchJSON(src.url(center), { timeout: 12000 });
        const list = fromReadsb(src.list(json), now);
        onData('plane', list);
        setStatus('plane', { state: 'live', source: src.name, detail: `${list.length} aircraft within ${RADIUS_NM} NM` });
        return;
      } catch (err) {
        failures.push(`${src.name} ${describeError(err)}`);
        if (err instanceof HttpError) {
          // 429 is a short rate-limit; 403/5xx usually last longer.
          backoff[src.name] = Date.now() + (err.status === 429 ? 60_000 : 10 * 60_000);
          saveBackoff(backoff);
        }
      }
    }

    try {
      // Bound the OpenSky box so a zoomed-out view doesn't request the whole planet.
      const pb = padBounds(bounds, 0.1);
      const box = {
        south: clamp(Math.max(pb.south, center.lat - 6), -85, 85),
        north: clamp(Math.min(pb.north, center.lat + 6), -85, 85),
        west: clamp(Math.max(pb.west, center.lon - 9), -180, 180),
        east: clamp(Math.min(pb.east, center.lon + 9), -180, 180),
      };
      const json = await fetchJSON(ENDPOINTS.opensky(box), { timeout: 15000 });
      const list = fromOpenSky(json, now);
      onData('plane', list);
      setStatus('plane', { state: 'live', source: 'OpenSky Network', detail: `${list.length} aircraft (fallback source)` });
      if (failures.length) toast(`Primary ADS-B sources unavailable (${failures[0]}). Switched to OpenSky Network.`, { type: 'warn', title: 'Aviation fallback', key: 'avi-opensky' });
      return;
    } catch (err) {
      failures.push(`OpenSky ${describeError(err)}`);
    }

    if (settings.simFallback) {
      const list = simulatedFlights(center, padBounds(bounds, 0.4), now);
      onData('plane', list);
      setStatus('plane', { state: 'sim', source: 'Flight simulator', detail: failures.join(' · ') });
      toast(`Live ADS-B unreachable (${failures.join('; ')}). Showing simulated air traffic so the map stays populated.`, { type: 'warn', title: 'Aviation offline', key: 'avi-sim', ttl: 7000 });
    } else {
      setStatus('plane', { state: 'error', source: 'Offline', detail: failures.join(' · ') });
      toast(failures.join('; '), { type: 'error', title: 'Aviation feed offline', key: 'avi-off' });
    }
  }

  return { poll };
}
