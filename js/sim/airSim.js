// Regional flight simulator, used only when both live ADS-B sources are unreachable.
import { destination, haversine, KT_TO_KMH, inBounds } from '../utils/geo.js';
import { buildPath, pointAt, wrap } from './path.js';
import { rng, pick, range, hex } from '../utils/random.js';

const AIRLINES = [
  ['BAW', 'United Kingdom'], ['DLH', 'Germany'], ['AFR', 'France'], ['KLM', 'Netherlands'], ['UAE', 'United Arab Emirates'],
  ['QTR', 'Qatar'], ['SIA', 'Singapore'], ['ANA', 'Japan'], ['JAL', 'Japan'], ['UAL', 'United States'], ['DAL', 'United States'],
  ['AAL', 'United States'], ['ALK', 'Sri Lanka'], ['THY', 'Türkiye'], ['EZY', 'United Kingdom'], ['RYR', 'Ireland'],
  ['FIN', 'Finland'], ['SAS', 'Sweden'], ['CPA', 'Hong Kong'], ['CES', 'China'], ['KAL', 'South Korea'], ['QFA', 'Australia'],
  ['ETD', 'United Arab Emirates'], ['IGO', 'India'], ['AIC', 'India'], ['ACA', 'Canada'], ['SWR', 'Switzerland'], ['IBE', 'Spain'],
];
const TYPES = ['A320', 'A321', 'B738', 'B38M', 'A359', 'B789', 'B77W', 'A388', 'A333', 'E190', 'A20N', 'B744', 'AT76', 'DH8D'];
const EPOCH = Date.UTC(2024, 0, 1);
const RADIUS_KM = 420;

let region = null;

function buildRegion(lat, lon) {
  const key = `${Math.round(lat)}:${Math.round(lon)}`;
  if (region?.key === key) return region;
  const rand = rng(`omnitrack-air-${key}`);
  const center = { lat: Math.round(lat), lon: Math.round(lon) };
  const flights = [];
  for (let i = 0; i < 70; i++) {
    const a1 = rand() * 360;
    const a2 = a1 + 180 + range(rand, -55, 55);
    const A = destination(center.lat, center.lon, a1, RADIUS_KM);
    const B = destination(center.lat, center.lon, a2, RADIUS_KM);
    if (Math.abs(A.lon - B.lon) > 180) continue; // skip antimeridian chords
    const path = buildPath([[A.lat, A.lon], [B.lat, B.lon]]);
    const cruise = rand() < 0.72;
    const [code, country] = pick(rand, AIRLINES);
    flights.push({
      hex: hex(rand, 6).toLowerCase(),
      callsign: `${code}${Math.floor(range(rand, 1, 9999))}`,
      country,
      type: pick(rand, TYPES),
      reg: `${country.slice(0, 1)}-${hex(rand, 4)}`,
      squawk: Array.from({ length: 4 }, () => Math.floor(rand() * 8)).join(''),
      path,
      s0: rand() * path.length,
      gs: cruise ? range(rand, 410, 500) : range(rand, 210, 320),
      alt: cruise ? Math.round(range(rand, 28, 41)) * 1000 : Math.round(range(rand, 3, 18)) * 1000,
      vrate: cruise ? 0 : Math.round(range(rand, -1800, 1800) / 64) * 64,
    });
  }
  region = { key, center, flights };
  return region;
}

export function simulatedFlights(center, bounds, now = Date.now()) {
  const r = buildRegion(center.lat, center.lon);
  const out = [];
  for (const f of r.flights) {
    const kmPerMs = (f.gs * KT_TO_KMH) / 3.6e6;
    const motion = (t) => {
      const p = pointAt(f.path, wrap(f.path.length, f.s0 + (t - EPOCH) * kmPerMs));
      return { lat: p.lat, lon: p.lon, heading: p.heading, speed: f.gs };
    };
    const p = motion(now);
    if (!inBounds(bounds, p.lat, p.lon)) continue;
    out.push({
      id: `plane:sim:${f.hex}`,
      kind: 'plane',
      source: 'sim',
      label: f.callsign,
      searchText: `${f.callsign} ${f.hex} ${f.reg}`.toLowerCase(),
      lat: p.lat,
      lon: p.lon,
      heading: p.heading,
      speed: f.gs,
      ts: now,
      motion,
      props: {
        hex: f.hex, callsign: f.callsign, registration: f.reg, country: f.country, aircraftType: f.type,
        altitude: f.alt, verticalRate: f.vrate, squawk: f.squawk, onGround: false,
        distanceKm: haversine(center.lat, center.lon, p.lat, p.lon),
      },
    });
  }
  return out;
}
