// Polyline helpers for moving simulated entities along lanes and roads at constant speed.
import { haversine, rhumbBearing } from '../utils/geo.js';

export function buildPath(pts) {
  const cum = [0];
  const brg = [];
  for (let i = 1; i < pts.length; i++) {
    const [a1, o1] = pts[i - 1];
    const [a2, o2] = pts[i];
    cum.push(cum[i - 1] + haversine(a1, o1, a2, o2));
    brg.push(rhumbBearing(a1, o1, a2, o2));
  }
  return { pts, cum, brg, length: cum[cum.length - 1] };
}

export function pointAt(path, s) {
  const { pts, cum, brg } = path;
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid; else hi = mid;
  }
  const segLen = cum[lo + 1] - cum[lo] || 1;
  const t = Math.min(1, Math.max(0, (s - cum[lo]) / segLen));
  const [a1, o1] = pts[lo];
  const [a2, o2] = pts[lo + 1] || pts[lo];
  return { lat: a1 + (a2 - a1) * t, lon: o1 + (o2 - o1) * t, heading: brg[lo] ?? 0 };
}

// Travel back and forth along the path: returns distance along it and direction (+1 / -1).
export function pingPong(length, s) {
  const span = 2 * length;
  const m = ((s % span) + span) % span;
  return m <= length ? { s: m, dir: 1 } : { s: span - m, dir: -1 };
}

export const wrap = (length, s) => ((s % length) + length) % length;
