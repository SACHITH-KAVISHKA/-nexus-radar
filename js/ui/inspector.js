// Right slide-out drawer with live telemetry for the selected entity: speed gauge, compass rose,
// altitude/draught bar, coordinates and per-kind detail fields.
import { KIND_META } from '../config.js';
import { icon } from './icons.js';
import { cardinal, fmtLat, fmtLon, fmtNum, KT_TO_KMH, timeAgo, clamp } from '../utils/geo.js';

const ARC_LEN = 2 * Math.PI * 40 * (240 / 360);

function gaugeSvg(color) {
  return `<svg viewBox="0 0 100 100" class="w-full h-full">
    <defs><linearGradient id="g-grad" x1="0" x2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}"/></linearGradient></defs>
    <g transform="rotate(150 50 50)">
      <circle cx="50" cy="50" r="40" fill="none" stroke="rgba(148,163,184,.15)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${ARC_LEN} 999"/>
      <circle class="gauge-arc" data-arc cx="50" cy="50" r="40" fill="none" stroke="url(#g-grad)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${ARC_LEN} 999" stroke-dashoffset="${ARC_LEN}" style="filter:drop-shadow(0 0 4px ${color})"/>
    </g>
    ${Array.from({ length: 9 }, (_, i) => {
      const a = ((150 + i * 30) * Math.PI) / 180;
      return `<line x1="${50 + Math.cos(a) * 30}" y1="${50 + Math.sin(a) * 30}" x2="${50 + Math.cos(a) * 33}" y2="${50 + Math.sin(a) * 33}" stroke="rgba(148,163,184,.4)" stroke-width="1"/>`;
    }).join('')}
    <text x="50" y="52" text-anchor="middle" class="hud-mono" fill="#f8fafc" font-size="17" font-weight="600" data-gauge-val>0</text>
    <text x="50" y="65" text-anchor="middle" fill="#64748b" font-size="7.5" letter-spacing="1.5" data-gauge-unit>KTS</text>
  </svg>`;
}

function compassSvg(color) {
  const ticks = Array.from({ length: 36 }, (_, i) => {
    const a = (i * 10 * Math.PI) / 180;
    const len = i % 9 === 0 ? 7 : i % 3 === 0 ? 4.5 : 2.5;
    return `<line x1="${50 + Math.sin(a) * 44}" y1="${50 - Math.cos(a) * 44}" x2="${50 + Math.sin(a) * (44 - len)}" y2="${50 - Math.cos(a) * (44 - len)}" stroke="rgba(148,163,184,${i % 9 === 0 ? 0.8 : 0.35})" stroke-width="${i % 9 === 0 ? 1.4 : 0.8}"/>`;
  }).join('');
  const labels = [['N', 50, 20], ['E', 81, 53], ['S', 50, 86], ['W', 19, 53]]
    .map(([t, x, y]) => `<text x="${x}" y="${y}" text-anchor="middle" font-size="8" font-weight="700" fill="${t === 'N' ? '#f87171' : '#94a3b8'}">${t}</text>`).join('');
  return `<svg viewBox="0 0 100 100" class="w-full h-full">
    <circle cx="50" cy="50" r="46" fill="rgba(2,6,23,.5)" stroke="rgba(148,163,184,.2)"/>
    <circle cx="50" cy="50" r="30" fill="none" stroke="rgba(148,163,184,.1)" stroke-dasharray="2 3"/>
    ${ticks}${labels}
    <g class="compass-needle" data-needle>
      <path d="M50 14 L55.5 50 L50 46 L44.5 50 Z" fill="${color}" style="filter:drop-shadow(0 0 4px ${color})"/>
      <path d="M50 86 L55.5 50 L50 54 L44.5 50 Z" fill="rgba(148,163,184,.35)"/>
    </g>
    <circle cx="50" cy="50" r="3" fill="#0b1120" stroke="${color}" stroke-width="1.5"/>
  </svg>`;
}

const row = (label, value, mono = true) => `<div class="flex items-center justify-between gap-3 py-1.5 border-b border-white/5 last:border-0">
  <span class="text-[11.5px] text-slate-500">${label}</span><span class="${mono ? 'hud-mono' : ''} text-[12px] text-slate-200 text-right truncate">${value ?? '—'}</span></div>`;

function details(e, display) {
  const p = e.props;
  if (e.kind === 'plane') {
    return [
      row('Callsign', p.callsign), row('ICAO hex', p.hex?.toUpperCase()), row('Registration', p.registration),
      row('Aircraft type', p.description ? `${p.aircraftType} · ${p.description}` : p.aircraftType), row('Country', p.country, false),
      p.operator ? row('Operator', p.operator, false) : '',
      row('Vertical rate', p.verticalRate ? `${p.verticalRate > 0 ? '▲' : '▼'} ${fmtNum(Math.abs(p.verticalRate))} ft/min` : 'Level'),
      row('Squawk', p.squawk), row('Ground speed', `${fmtNum(display.speed)} kt · ${fmtNum(display.speed * KT_TO_KMH)} km/h`),
    ].join('');
  }
  if (e.kind === 'ship') {
    return [
      row('Vessel name', p.name, false), row('MMSI', p.mmsi), row('Call sign', p.callSign), row('Flag', p.flag, false),
      row('Vessel type', p.typeLabel, false), row('Navigation status', p.navStatus, false),
      row('SOG', `${fmtNum(display.speed, 1)} kn`), row('COG', p.cog != null ? `${fmtNum(p.cog, 1)}°` : 'n/a'),
      row('Length', p.length ? `${p.length} m` : '—'), row('Destination', p.destination, false),
      p.route ? row('Lane', p.route, false) : '', p.feed ? row('Feed', p.feed, false) : '',
    ].join('');
  }
  if (p.sensor) {
    const kmh = (v) => (v != null ? `${fmtNum(v)} km/h` : 'n/a');
    const vph = (v) => (v != null ? `${fmtNum(v)} veh/h` : 'n/a');
    return [
      row('Station', p.station, false), row('Road', p.road, false),
      row('Avg speed · direction 1', kmh(p.speed1)), row('Avg speed · direction 2', kmh(p.speed2)),
      row('Flow · direction 1', vph(p.volume1)), row('Flow · direction 2', vph(p.volume2)),
      row('Measured', timeAgo(e.ts), false), row('Feed', 'Fintraffic Digitraffic (live)', false),
    ].join('');
  }
  return [
    row('Vehicle ID', p.vehicleId), row('Plate', p.plate), row('Class', p.typeLabel, false),
    row('Road', p.road, false), row('Road class', p.roadClass, false), row('Posted limit', `${p.limit} km/h`),
    row('Network', p.synthetic ? 'Synthetic grid (offline)' : 'Real road network (OSM)', false),
  ].join('');
}

export function createInspector({ entityLayer }) {
  const el = document.getElementById('inspector');
  let current = null;
  let timer = null;
  let needleRot = 0;

  function open(r) {
    current = r;
    needleRot = r?.display.heading ?? 0;
    clearInterval(timer);
    if (!r) {
      el.classList.add('translate-x-[calc(100%+24px)]');
      el.classList.remove('translate-x-0');
      return;
    }
    const e = r.entity;
    const m = KIND_META[e.kind];
    el.style.setProperty('--accent', m.color);
    el.innerHTML = `
      <div class="relative px-4 pt-4 pb-3 border-b border-white/10" style="background:linear-gradient(180deg, color-mix(in srgb, ${m.color} 14%, transparent), transparent)">
        <div class="flex items-start gap-3">
          <div class="w-11 h-11 rounded-xl grid place-items-center shrink-0" style="background:color-mix(in srgb, ${m.color} 16%, transparent);color:${m.color};box-shadow:0 0 22px -6px ${m.color}">${icon(m.icon, 'w-5 h-5')}</div>
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-2">
              <h2 class="text-[17px] font-bold text-white truncate" data-title></h2>
              <span class="shrink-0 rounded-md px-1.5 py-0.5 text-[9.5px] font-bold tracking-widest" data-source></span>
            </div>
            <div class="hud-mono text-[11.5px] text-slate-400 truncate" data-subtitle></div>
          </div>
          <button class="hud-btn p-1.5 -mr-1" data-close aria-label="Close inspector">${icon('x', 'w-4 h-4')}</button>
        </div>
        <div class="flex gap-2 mt-3">
          <button class="hud-btn flex-1 py-1.5 text-[12px]" data-follow>${icon('locate', 'w-3.5 h-3.5')} Follow</button>
          <button class="hud-btn flex-1 py-1.5 text-[12px]" data-zoom>${icon('focus', 'w-3.5 h-3.5')} Zoom to</button>
          <button class="hud-btn flex-1 py-1.5 text-[12px]" data-copy>${icon('copy', 'w-3.5 h-3.5')} Copy pos</button>
        </div>
      </div>

      <div class="flex-1 overflow-y-auto hud-scroll px-4 py-4 space-y-4">
        <div class="grid grid-cols-2 gap-3">
          <div class="rounded-xl border border-white/10 bg-white/[0.02] p-2">
            <div class="hud-label text-center">Speed</div>
            <div class="w-full aspect-square max-w-[140px] mx-auto">${gaugeSvg(m.color)}</div>
          </div>
          <div class="rounded-xl border border-white/10 bg-white/[0.02] p-2">
            <div class="hud-label text-center">Heading</div>
            <div class="w-full aspect-square max-w-[140px] mx-auto">${compassSvg(m.color)}</div>
            <div class="text-center hud-mono text-[12px] text-slate-200 -mt-1" data-heading>—</div>
          </div>
        </div>

        <div class="rounded-xl border border-white/10 bg-white/[0.02] p-3">
          <div class="flex items-center justify-between mb-2">
            <span class="hud-label" data-bar-label></span>
            <span class="hud-mono text-[13px] text-white" data-bar-val></span>
          </div>
          <div class="h-2.5 rounded-full bg-white/5 overflow-hidden"><div class="bar-fill h-full rounded-full" data-bar style="width:0%;background:linear-gradient(90deg, color-mix(in srgb, ${m.color} 35%, transparent), ${m.color});box-shadow:0 0 12px ${m.color}"></div></div>
          <div class="flex justify-between hud-mono text-[9.5px] text-slate-600 mt-1" data-bar-scale></div>
        </div>

        <div class="rounded-xl border border-white/10 bg-white/[0.02] p-3">
          <div class="flex items-center justify-between mb-1.5">
            <span class="hud-label">Position</span>
            <span class="flex items-center gap-1.5 text-[10px] text-emerald-400 font-semibold tracking-wider"><span class="live-blink w-1.5 h-1.5 rounded-full bg-emerald-400"></span><span data-age>LIVE</span></span>
          </div>
          <div class="hud-mono text-[14px] text-white leading-relaxed" data-pos></div>
        </div>

        <div class="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-1.5" data-details></div>
        <div class="text-[10.5px] text-slate-500 leading-relaxed flex gap-2" data-note></div>
      </div>`;

    el.querySelector('[data-close]').addEventListener('click', () => entityLayer.select(null));
    const follow = el.querySelector('[data-follow]');
    follow.classList.toggle('is-active', entityLayer.follow);
    follow.addEventListener('click', () => {
      entityLayer.follow = !entityLayer.follow;
      follow.classList.toggle('is-active', entityLayer.follow);
    });
    el.querySelector('[data-zoom]').addEventListener('click', () => entityLayer.zoomTo(r.id));
    el.querySelector('[data-copy]').addEventListener('click', async (ev) => {
      const d = current.display;
      try {
        await navigator.clipboard.writeText(`${d.lat.toFixed(6)}, ${d.lon.toFixed(6)}`);
        ev.currentTarget.innerHTML = `${icon('circle-check', 'w-3.5 h-3.5')} Copied`;
      } catch { /* clipboard unavailable */ }
    });

    el.classList.remove('translate-x-[calc(100%+24px)]');
    el.classList.add('translate-x-0');
    update();
    timer = setInterval(update, 500);
  }

  function update() {
    const r = entityLayer.getSelected();
    if (!r || r !== current) return;
    const e = r.entity;
    const d = r.display;
    const p = e.props;
    const q = (s) => el.querySelector(s);

    q('[data-title]').textContent = e.label;
    q('[data-subtitle]').textContent = e.kind === 'plane' ? `${p.hex?.toUpperCase()} · ${p.aircraftType} · ${p.country}`
      : e.kind === 'ship' ? `MMSI ${p.mmsi} · ${p.typeLabel}` : `${p.typeLabel} · ${p.road}`;
    const src = q('[data-source]');
    const live = e.source === 'live';
    src.textContent = r.stale ? 'SIGNAL LOST' : live ? 'LIVE' : 'SIM';
    src.className = `shrink-0 rounded-md px-1.5 py-0.5 text-[9.5px] font-bold tracking-widest ${r.stale ? 'bg-rose-500/15 text-rose-300' : live ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`;

    // speed gauge
    const isVehicle = e.kind === 'vehicle';
    const speed = d.speed ?? e.speed ?? 0;
    const max = e.kind === 'plane' ? 600 : e.kind === 'ship' ? 30 : 140;
    q('[data-arc]').setAttribute('stroke-dashoffset', String(ARC_LEN * (1 - clamp(speed / max, 0, 1))));
    q('[data-gauge-val]').textContent = e.kind === 'ship' ? speed.toFixed(1) : Math.round(speed);
    q('[data-gauge-unit]').textContent = isVehicle ? 'KM/H' : e.kind === 'ship' ? 'KNOTS' : 'KTS';

    // compass
    const hdg = d.heading ?? 0;
    needleRot += ((hdg - needleRot + 540) % 360) - 180; // shortest arc, so 359°→1° doesn't spin round
    q('[data-needle]').style.transform = `rotate(${needleRot}deg)`;
    q('[data-heading]').textContent = `${Math.round(hdg).toString().padStart(3, '0')}° ${cardinal(hdg)}`;

    // bar
    let label;
    let val;
    let pct;
    let scale;
    if (e.kind === 'plane') {
      label = 'Altitude';
      val = p.onGround ? 'ON GROUND' : `${fmtNum(p.altitude)} ft`;
      pct = (p.altitude || 0) / 45000;
      scale = ['0', 'FL150', 'FL300', 'FL450'];
    } else if (e.kind === 'ship') {
      label = 'Draught';
      val = p.draught ? `${p.draught.toFixed(1)} m` : 'n/a';
      pct = (p.draught || 0) / 22;
      scale = ['0 m', '7 m', '15 m', '22 m'];
    } else if (p.sensor) {
      label = 'Traffic flow (both directions)';
      val = `${fmtNum(p.volume)} veh/h`;
      pct = (p.volume || 0) / 4000;
      scale = ['0', '1,300', '2,700', '4,000'];
    } else {
      label = 'Speed vs limit';
      val = `${Math.round(speed)} / ${p.limit} km/h`;
      pct = speed / (p.limit * 1.3);
      scale = ['0', `${Math.round(p.limit * 0.65)}`, `${p.limit}`, `${Math.round(p.limit * 1.3)}`];
    }
    q('[data-bar-label]').textContent = label;
    q('[data-bar-val]').textContent = val;
    q('[data-bar]').style.width = `${clamp(pct, 0, 1) * 100}%`;
    q('[data-bar-scale]').innerHTML = scale.map((s) => `<span>${s}</span>`).join('');

    q('[data-pos]').innerHTML = `${fmtLat(d.lat)}<br/>${fmtLon(d.lon)}`;
    q('[data-age]').textContent = live ? `FIX ${timeAgo(e.ts).toUpperCase()}` : 'MODELLED';
    q('[data-details]').innerHTML = details(e, d);
    q('[data-note]').innerHTML = p.sensor
      ? `${icon('info', 'w-3.5 h-3.5 shrink-0 mt-0.5')}<span>Live 5-minute average speed and traffic flow measured by this roadside sensor. The ring colour shows congestion (green free-flowing · amber slow · red congested).</span>`
      : live
      ? `${icon('info', 'w-3.5 h-3.5 shrink-0 mt-0.5')}<span>Position is dead-reckoned from the last fix using ${e.kind === 'ship' ? 'SOG/COG' : 'ground speed and track'} and smoothly corrected when new data arrives.</span>`
      : `${icon('info', 'w-3.5 h-3.5 shrink-0 mt-0.5')}<span>${isVehicle ? 'Road vehicles are modelled along the real road network. Live data: Digitraffic sensors (Finland) and TomTom congestion tiles when a key is set.' : 'Simulated target shown because no live feed covers this area. Add API keys in Settings for more live coverage.'}</span>`;
  }

  return { open };
}
