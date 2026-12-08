// Geodesy and formatting helpers. Distances in km, angles in degrees.

const R = 6371.0088;
export const KT_TO_KMH = 1.852;
export const toRad = (d) => (d * Math.PI) / 180;
export const toDeg = (r) => (r * 180) / Math.PI;
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const normDeg = (d) => ((d % 360) + 360) % 360;
export const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export function haversine(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Rhumb-line bearing: matches what a straight line looks like on a Mercator map.
export function rhumbBearing(lat1, lon1, lat2, lon2) {
  const p1 = toRad(lat1);
  const p2 = toRad(lat2);
  let dl = toRad(lon2 - lon1);
  if (Math.abs(dl) > Math.PI) dl = dl > 0 ? -(2 * Math.PI - dl) : 2 * Math.PI + dl;
  const dPsi = Math.log(Math.tan(Math.PI / 4 + p2 / 2) / Math.tan(Math.PI / 4 + p1 / 2));
  return normDeg(toDeg(Math.atan2(dl, dPsi)));
}

export function destination(lat, lon, bearingDeg, distKm) {
  const d = distKm / R;
  const b = toRad(bearingDeg);
  const p1 = toRad(lat);
  const l1 = toRad(lon);
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return { lat: toDeg(p2), lon: ((toDeg(l2) + 540) % 360) - 180 };
}

// Small offset in km perpendicular/along a heading; cheap flat-earth version for lane offsets.
export function offsetKm(lat, lon, bearingDeg, km) {
  const b = toRad(bearingDeg);
  return {
    lat: lat + (km * Math.cos(b)) / 111.32,
    lon: lon + (km * Math.sin(b)) / (111.32 * Math.max(0.05, Math.cos(toRad(lat)))),
  };
}

export function lerpAngle(a, b, t) {
  const d = ((b - a + 540) % 360) - 180;
  return normDeg(a + d * t);
}

export const inBounds = (b, lat, lon) => lat >= b.south && lat <= b.north && lon >= b.west && lon <= b.east;
export const boundsIntersect = (a, b) => !(a.west > b.east || a.east < b.west || a.south > b.north || a.north < b.south);

export function padBounds(b, ratio) {
  const dLat = (b.north - b.south) * ratio;
  const dLon = (b.east - b.west) * ratio;
  return { south: b.south - dLat, north: b.north + dLat, west: b.west - dLon, east: b.east + dLon };
}

const CARDINALS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const cardinal = (deg) => CARDINALS[Math.round(normDeg(deg) / 22.5) % 16];

export const fmtLat = (v) => `${Math.abs(v).toFixed(5)}° ${v >= 0 ? 'N' : 'S'}`;
export const fmtLon = (v) => `${Math.abs(v).toFixed(5)}° ${v >= 0 ? 'E' : 'W'}`;
export const fmtNum = (v, digits = 0) => (Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '—');

export function timeAgo(ms) {
  if (!ms) return '—';
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}
