// Deterministic world-wide vessel simulator along real shipping lanes, used where no live AIS feed covers the view.
import { LANES, ANCHORAGES } from './shippingLanes.js';
import { buildPath, pointAt, pingPong } from './path.js';
import { offsetKm, destination, KT_TO_KMH, inBounds, normDeg } from '../utils/geo.js';
import { rng, pick, range } from '../utils/random.js';
import { SIM_MIDS, flagFromMmsi, NAV_STATUS } from '../utils/registry.js';

const EPOCH = Date.UTC(2024, 0, 1);

const TYPES = [
  { cat: 'cargo', label: 'General Cargo', w: 26, sog: [10, 15], len: [90, 200], draught: [6, 10], code: 70 },
  { cat: 'cargo', label: 'Container Ship', w: 22, sog: [14, 21], len: [180, 400], draught: [10, 15.5], code: 71 },
  { cat: 'tanker', label: 'Crude / Product Tanker', w: 20, sog: [10, 14.5], len: [140, 330], draught: [8, 20], code: 80 },
  { cat: 'passenger', label: 'Passenger / Ro-Ro Ferry', w: 10, sog: [16, 24], len: [120, 300], draught: [5, 8], code: 60 },
  { cat: 'fishing', label: 'Fishing Vessel', w: 9, sog: [4, 9], len: [15, 50], draught: [2.5, 5], code: 30 },
  { cat: 'tug', label: 'Tug', w: 5, sog: [6, 11], len: [25, 40], draught: [3, 5], code: 52 },
  { cat: 'pleasure', label: 'Pleasure Craft', w: 5, sog: [6, 18], len: [8, 30], draught: [1, 2.5], code: 37 },
  { cat: 'sailing', label: 'Sailing Yacht', w: 3, sog: [4, 8], len: [9, 25], draught: [1.5, 3], code: 36 },
];
const TOTAL_W = TYPES.reduce((a, t) => a + t.w, 0);
const PREFIX = ['NORDIC', 'PACIFIC', 'OCEAN', 'EVER', 'STAR', 'GLOBAL', 'ATLANTIC', 'BALTIC', 'CORAL', 'ORIENT', 'SEA', 'LANKA', 'KOTA', 'GOLDEN', 'SILVER', 'BLUE', 'POLAR', 'CAPE', 'ASIAN', 'EURO', 'TRANS', 'MARE', 'AQUA'];
const SUFFIX = ['SPIRIT', 'PIONEER', 'HORIZON', 'TRADER', 'EXPRESS', 'VOYAGER', 'GLORY', 'FORTUNE', 'BREEZE', 'HARMONY', 'PRIDE', 'DAWN', 'EAGLE', 'CROWN', 'JADE', 'OPAL', 'AURORA', 'LEGEND', 'NAVIGATOR', 'QUEEN', 'MERIDIAN'];
const PORTS = ['ROTTERDAM', 'SINGAPORE', 'COLOMBO', 'TOKYO', 'NEW YORK', 'HAMBURG', 'ANTWERP', 'SHANGHAI', 'BUSAN', 'HELSINKI', 'TALLINN', 'PORT SAID', 'JEBEL ALI', 'MUMBAI', 'LOS ANGELES', 'DURBAN', 'SYDNEY', 'HOUSTON', 'GDANSK', 'FELIXSTOWE', 'YOKOHAMA', 'HONG KONG', 'PIRAEUS', 'ALGECIRAS'];

function pickType(rand) {
  let r = rand() * TOTAL_W;
  for (const t of TYPES) { if ((r -= t.w) <= 0) return t; }
  return TYPES[0];
}

function makeIdentity(rand, type) {
  const mmsi = pick(rand, SIM_MIDS) * 1e6 + Math.floor(rand() * 1e6);
  const name = type.cat === 'fishing' ? `FV ${pick(rand, SUFFIX)} ${1 + Math.floor(rand() * 40)}`
    : type.cat === 'tug' ? `${pick(rand, PREFIX)} TUG ${1 + Math.floor(rand() * 12)}`
      : `${pick(rand, PREFIX)} ${pick(rand, SUFFIX)}`;
  return {
    mmsi,
    name,
    flag: flagFromMmsi(mmsi),
    callSign: `${String.fromCharCode(65 + Math.floor(rand() * 26))}${String.fromCharCode(65 + Math.floor(rand() * 26))}${Math.floor(rand() * 9000 + 1000)}`,
    length: Math.round(range(rand, ...type.len)),
    draught: Math.round(range(rand, ...type.draught) * 10) / 10,
    destination: pick(rand, PORTS),
  };
}

let fleet = null;

function buildFleet() {
  const rand = rng('omnitrack-marine-v1');
  const ships = [];
  for (const lane of LANES) {
    const path = buildPath(lane.pts);
    const count = Math.min(400, Math.max(2, Math.round((path.length * lane.density) / 10)));
    const lateral = lane.lateral ?? (lane.density >= 2 ? 0.55 : 1.2);
    for (let i = 0; i < count; i++) {
      const type = pickType(rand);
      const id = makeIdentity(rand, type);
      ships.push({
        ...id,
        type,
        lane: lane.name,
        path,
        s0: rand() * path.length * 2,
        sog: range(rand, ...type.sog),
        lateral: lateral * range(rand, 0.6, 1.4),
        anchored: false,
      });
    }
  }
  for (const [lat, lon, radius, n] of ANCHORAGES) {
    for (let i = 0; i < n; i++) {
      const type = pick(rand, [TYPES[0], TYPES[1], TYPES[2], TYPES[2]]);
      const pos = destination(lat, lon, rand() * 360, Math.sqrt(rand()) * radius);
      ships.push({ ...makeIdentity(rand, type), type, lane: 'Anchorage', anchored: true, pos, swing: rand() * 360, phase: rand() * 6.28 });
    }
  }
  return ships;
}

function motionFor(ship) {
  if (ship.anchored) {
    return (now) => ({
      lat: ship.pos.lat,
      lon: ship.pos.lon,
      heading: normDeg(ship.swing + 25 * Math.sin(now / 900000 + ship.phase)),
      speed: 0.1,
    });
  }
  const kmPerMs = (ship.sog * KT_TO_KMH) / 3.6e6;
  return (now) => {
    const { s, dir } = pingPong(ship.path.length, ship.s0 + (now - EPOCH) * kmPerMs);
    const p = pointAt(ship.path, s);
    const heading = dir > 0 ? p.heading : normDeg(p.heading + 180);
    const o = offsetKm(p.lat, p.lon, heading + 90, ship.lateral); // keep to starboard, like a real TSS
    return { lat: o.lat, lon: o.lon, heading, speed: ship.sog };
  };
}

function toEntity(ship, now) {
  const motion = motionFor(ship);
  const p = motion(now);
  return {
    id: `ship:sim:${ship.mmsi}`,
    kind: 'ship',
    source: 'sim',
    label: ship.name,
    searchText: `${ship.name} ${ship.mmsi} ${ship.callSign}`.toLowerCase(),
    lat: p.lat,
    lon: p.lon,
    heading: p.heading,
    speed: p.speed,
    ts: now,
    motion,
    props: {
      mmsi: ship.mmsi,
      name: ship.name,
      callSign: ship.callSign,
      flag: ship.flag,
      category: ship.type.cat,
      typeLabel: ship.type.label,
      length: ship.length,
      draught: ship.draught,
      destination: ship.anchored ? '—' : ship.destination,
      navStatus: ship.anchored ? NAV_STATUS[1] : ship.type.cat === 'fishing' ? NAV_STATUS[7] : ship.type.cat === 'sailing' ? NAV_STATUS[8] : NAV_STATUS[0],
      cog: p.heading,
      moored: ship.anchored,
      route: ship.lane,
    },
  };
}

// Simulated vessels inside `bounds`, skipping any area covered by a live feed.
export function simulatedVessels(bounds, excludeBounds = [], now = Date.now(), limit = 600) {
  fleet ??= buildFleet();
  const out = [];
  for (const ship of fleet) {
    const p = motionFor(ship)(now);
    if (!inBounds(bounds, p.lat, p.lon)) continue;
    if (excludeBounds.some((b) => inBounds(b, p.lat, p.lon))) continue;
    out.push(toEntity(ship, now));
    if (out.length >= limit) break;
  }
  return out;
}
