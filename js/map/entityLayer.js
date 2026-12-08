// Renders every tracked entity as a rotatable marker. Positions are dead-reckoned between polls and
// blended toward each new fix, so markers glide instead of jumping when fresh data arrives.
import { COLORS, LIMITS } from '../config.js';
import { planeSvg, shipSvg, vehicleSvg } from '../ui/icons.js';
import { destination, clamp, easeInOut, KT_TO_KMH } from '../utils/geo.js';

const SIZE = { plane: 26, ship: 22, vehicle: 15 };
const BLEND_MS = 1600;
const FRAME_MS = 66;
const DR_CAP_MS = { plane: 90_000, ship: 600_000, vehicle: 0 };
const TRAIL_STEP_MS = { plane: 15_000, ship: 60_000, vehicle: 2_500 };
const ALERT_SQUAWKS = new Set(['7500', '7600', '7700']);

function svgFor(e) {
  if (e.kind === 'plane') return { key: `p${e.props.onGround ? 'g' : ''}`, svg: planeSvg(COLORS.plane, e.props.onGround) };
  if (e.kind === 'ship') return { key: `s${e.props.category}${e.props.moored ? 'm' : ''}`, svg: shipSvg(e.props.category, e.props.moored) };
  return { key: `v${e.props.type}${e.props.color}`, svg: vehicleSvg(e.props.type, e.props.color) };
}

function sizeFor(e) {
  return e.props?.sensor ? 20 : SIZE[e.kind];
}

function tooltipHtml(r) {
  const e = r.entity;
  const p = e.props;
  if (e.kind === 'plane') {
    const alt = p.onGround ? 'GND' : `${Math.round(p.altitude || 0).toLocaleString()} ft`;
    return `<b style="color:${COLORS.plane}">${e.label}</b> · ${alt} · ${Math.round(e.speed)} kt`;
  }
  if (e.kind === 'ship') return `<b style="color:${COLORS.ship}">${e.label}</b> · ${(r.display.speed ?? e.speed).toFixed(1)} kn`;
  if (p.sensor) return `<b style="color:${p.color}">${e.label}</b> · LIVE ${Math.round(e.speed)} km/h · ${Math.round(p.volume || 0).toLocaleString()} veh/h`;
  return `<b style="color:${COLORS.vehicle}">${e.label}</b> · ${Math.round(r.display.speed ?? 0)} km/h`;
}

export class EntityLayer {
  constructor(map, { onSelect, onCounts } = {}) {
    this.map = map;
    this.records = new Map();
    this.enabled = { plane: true, ship: true, vehicle: true };
    this.search = '';
    this.selectedId = null;
    this.follow = false;
    this.onSelect = onSelect;
    this.onCounts = onCounts;
    this.counts = { plane: 0, ship: 0, vehicle: 0 };
    this.lastFrame = 0;
    this.lastCountsEmit = 0;
    this.lastTrailSample = 0;
    this.lastFollow = 0;

    this.trailGlow = L.polyline([], { weight: 8, opacity: 0.18, interactive: false, lineCap: 'round' }).addTo(map);
    this.trail = L.polyline([], { weight: 2.2, opacity: 0.95, dashArray: '1 6', interactive: false, lineCap: 'round', className: 'ot-trail' }).addTo(map);

    map.on('click', () => this.select(null));
    map.on('dragstart', () => { this.follow = false; });
    const tick = (t) => {
      if (t - this.lastFrame >= FRAME_MS) {
        this.lastFrame = t;
        this.frame(Date.now());
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  setData(kind, entities) {
    const now = Date.now();
    const seen = new Set();
    for (const e of entities) {
      seen.add(e.id);
      const r = this.records.get(e.id);
      if (r) {
        r.from = { lat: r.display.lat, lon: r.display.lon };
        r.blendStart = now;
        r.entity = e;
        r.stale = false;
        const last = r.history[r.history.length - 1];
        if (!e.motion && (!last || last[0] !== e.lat || last[1] !== e.lon)) {
          r.history.push([e.lat, e.lon]);
          if (r.history.length > 400) r.history.shift();
        }
      } else {
        this.records.set(e.id, {
          id: e.id,
          entity: e,
          display: { lat: e.lat, lon: e.lon, heading: e.heading || 0, speed: e.speed },
          from: null,
          blendStart: 0,
          marker: null,
          rotEl: null,
          rot: e.heading || 0,
          onMap: false,
          history: e.motion ? [] : [[e.lat, e.lon]],
          stale: false,
        });
      }
    }
    for (const [id, r] of this.records) {
      if (r.entity.kind !== kind || seen.has(id)) continue;
      if (id === this.selectedId) { r.stale = true; continue; } // keep the inspected target until deselected
      if (r.marker) r.marker.remove();
      this.records.delete(id);
    }
  }

  clearKind(kind) {
    this.setData(kind, []);
  }

  target(r, now) {
    const e = r.entity;
    if (e.motion) return e.motion(now);
    const dt = clamp(now - (e.ts || now), 0, DR_CAP_MS[e.kind] ?? 0);
    const moving = e.speed > 0.4 && !(e.kind === 'plane' && e.props.onGround && e.speed < 40);
    if (!moving || dt === 0) return { lat: e.lat, lon: e.lon, heading: e.heading, speed: e.speed };
    const d = destination(e.lat, e.lon, e.course ?? e.heading, (e.speed * KT_TO_KMH * dt) / 3.6e6);
    return { lat: d.lat, lon: d.lon, heading: e.heading, speed: e.speed };
  }

  matches(e) {
    return !this.search || e.searchText.includes(this.search);
  }

  frame(now) {
    const view = this.map.getBounds().pad(0.15);
    const counts = { plane: 0, ship: 0, vehicle: 0 };
    let visibleTotal = 0;

    for (const r of this.records.values()) {
      const e = r.entity;
      const t = this.target(r, now);
      let lat = t.lat;
      let lon = t.lon;
      if (r.from) {
        const k = clamp((now - r.blendStart) / BLEND_MS, 0, 1);
        const ek = easeInOut(k);
        lat = r.from.lat + (t.lat - r.from.lat) * ek;
        lon = r.from.lon + (t.lon - r.from.lon) * ek;
        if (k >= 1) r.from = null;
      }
      r.display = { lat, lon, heading: t.heading ?? r.display.heading, speed: t.speed ?? e.speed };

      const isSelected = r.id === this.selectedId;
      const wanted = this.enabled[e.kind] && (isSelected || (this.matches(e) && view.contains([lat, lon])));
      const underCap = counts[e.kind] < LIMITS[e.kind];
      if (wanted) counts[e.kind] += 1;

      if (wanted && (underCap || isSelected)) {
        visibleTotal += 1;
        this.ensureMarker(r);
        r.marker.setLatLng([lat, lon]);
        this.rotate(r, r.display.heading);
      } else if (r.onMap) {
        r.marker.remove();
      }
    }

    this.map.getContainer().classList.toggle('pulse-all', visibleTotal > 0 && visibleTotal < 120);
    this.counts = counts;
    if (now - this.lastCountsEmit > 500) {
      this.lastCountsEmit = now;
      this.onCounts?.(counts);
    }
    this.updateSelection(now);
  }

  ensureMarker(r) {
    const e = r.entity;
    const { key, svg } = svgFor(e);
    if (r.marker && r.svgKey !== key) {
      r.marker.setIcon(this.makeIcon(r, svg));
      r.svgKey = key;
      if (r.onMap) this.bindElement(r);
    }
    if (!r.marker) {
      r.svgKey = key;
      r.marker = L.marker([r.display.lat, r.display.lon], { icon: this.makeIcon(r, svg), keyboard: false, riseOnHover: true });
      r.marker.on('click', () => this.select(r.id));
      r.marker.on('add', () => { r.onMap = true; this.bindElement(r); });
      r.marker.on('remove', () => { r.onMap = false; r.rotEl = null; });
      r.marker.bindTooltip(() => tooltipHtml(r), { className: 'ot-tip', direction: 'top', offset: [0, -sizeFor(e) / 2 - 2] });
    }
    if (!r.onMap) r.marker.addTo(this.map);
  }

  makeIcon(r, svg) {
    const e = r.entity;
    const s = sizeFor(e);
    return L.divIcon({
      className: 'ot-marker',
      html: `<div class="ent ent-${e.kind}${e.source === 'sim' ? ' is-sim' : ''}"><span class="ent-pulse"></span><div class="ent-rot">${svg}</div></div>`,
      iconSize: [s, s],
      iconAnchor: [s / 2, s / 2],
    });
  }

  bindElement(r) {
    const el = r.marker.getElement();
    if (!el) return;
    r.rotEl = el.querySelector('.ent-rot');
    r.rotEl.style.transition = 'none';
    r.rotEl.style.transform = `rotate(${r.rot}deg)`;
    requestAnimationFrame(() => { if (r.rotEl) r.rotEl.style.transition = ''; });
    this.applyClasses(r);
  }

  applyClasses(r) {
    const el = r.marker?.getElement()?.firstElementChild;
    if (!el) return;
    const p = r.entity.props;
    el.classList.toggle('is-selected', r.id === this.selectedId);
    el.classList.toggle('is-alert', r.entity.kind === 'plane' && (ALERT_SQUAWKS.has(p.squawk) || !!p.emergency));
  }

  // Rotate along the shortest arc so 359° → 1° doesn't spin the icon all the way round.
  rotate(r, heading) {
    if (!Number.isFinite(heading)) return;
    const delta = ((heading - r.rot + 540) % 360) - 180;
    if (Math.abs(delta) < 0.5) return;
    r.rot += delta;
    if (r.rotEl) r.rotEl.style.transform = `rotate(${r.rot}deg)`;
  }

  select(id) {
    const prev = this.records.get(this.selectedId);
    this.selectedId = id;
    if (prev) {
      this.applyClasses(prev);
      if (prev.stale && prev.id !== id) { prev.marker?.remove(); this.records.delete(prev.id); }
    }
    const r = this.records.get(id);
    if (r) {
      this.applyClasses(r);
      this.seedTrail(r);
      const color = COLORS[r.entity.kind];
      this.trail.setStyle({ color });
      this.trailGlow.setStyle({ color });
    } else {
      this.follow = false;
      this.trail.setLatLngs([]);
      this.trailGlow.setLatLngs([]);
    }
    this.onSelect?.(r || null);
  }

  // Simulated entities have a known motion function, so their past track can be drawn immediately.
  seedTrail(r) {
    const e = r.entity;
    if (!e.motion || r.history.length) return;
    const step = TRAIL_STEP_MS[e.kind];
    const now = Date.now();
    for (let k = 40; k >= 1; k--) {
      const p = e.motion(now - k * step);
      r.history.push([p.lat, p.lon]);
    }
  }

  updateSelection(now) {
    const r = this.records.get(this.selectedId);
    if (!r) return;
    if (now - this.lastTrailSample > (r.entity.kind === 'vehicle' ? 1000 : 3000)) {
      this.lastTrailSample = now;
      r.history.push([r.display.lat, r.display.lon]);
      if (r.history.length > 400) r.history.shift();
    }
    const pts = [...r.history, [r.display.lat, r.display.lon]];
    this.trail.setLatLngs(pts);
    this.trailGlow.setLatLngs(pts);
    if (this.follow && now - this.lastFollow > 900) {
      this.lastFollow = now;
      this.map.panTo([r.display.lat, r.display.lon], { animate: true, duration: 0.8, easeLinearity: 1 });
    }
  }

  getSelected() {
    return this.records.get(this.selectedId) || null;
  }

  zoomTo(id, zoom) {
    const r = this.records.get(id);
    if (!r) return;
    const z = zoom ?? Math.max(this.map.getZoom(), r.entity.kind === 'vehicle' ? 14 : r.entity.kind === 'ship' ? 11 : 9);
    this.map.flyTo([r.display.lat, r.display.lon], z, { duration: 1.2 });
  }

  // Search results across all layers (enabled ones only), nearest-first relative to the map center.
  find(query, limit = 8) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const c = this.map.getCenter();
    const out = [];
    for (const r of this.records.values()) {
      if (!this.enabled[r.entity.kind] || !r.entity.searchText.includes(q)) continue;
      const d = (r.display.lat - c.lat) ** 2 + (r.display.lon - c.lng) ** 2;
      out.push({ r, d });
    }
    return out.sort((a, b) => a.d - b.d).slice(0, limit).map((x) => x.r);
  }
}
