// Live AIS vessels: Fintraffic Digitraffic (keyless, Baltic), optional AISStream.io WebSocket (global, needs key),
// plus the shipping-lane simulator for any ocean not covered by a live feed.
import { ENDPOINTS, DIGITRAFFIC_BOUNDS, LIMITS } from '../config.js';
import { settings, setStatus, on, apiKey } from '../store.js';
import { fetchJSON, describeError, recordApi } from '../utils/net.js';
import { flagFromMmsi, NAV_STATUS, shipCategory } from '../utils/registry.js';
import { boundsIntersect, inBounds, padBounds, clamp } from '../utils/geo.js';
import { simulatedVessels } from '../sim/marineSim.js';
import { toast } from '../ui/toast.js';

const HEADING_NA = 511;
const SOG_NA = 102.3;
const COG_NA = 360;
const STALE_MS = 30 * 60 * 1000;

function vesselEntity({ mmsi, lat, lon, sog, cog, heading, navStat, ts, source, meta }) {
  const [category, typeLabel] = shipCategory(meta?.shipType);
  const course = cog != null && cog < COG_NA ? cog : null;
  const hdg = heading != null && heading !== HEADING_NA ? heading : course ?? 0;
  const speed = sog != null && sog < SOG_NA ? sog : 0;
  const name = (meta?.name || '').trim();
  const moored = navStat === 1 || navStat === 5 || speed < 0.3;
  return {
    id: `ship:${mmsi}`,
    kind: 'ship',
    source: 'live',
    label: name || `MMSI ${mmsi}`,
    searchText: `${name} ${mmsi} ${meta?.callSign || ''}`.toLowerCase(),
    lat,
    lon,
    heading: hdg,
    course: course ?? hdg,
    speed,
    ts,
    props: {
      mmsi,
      name: name || '—',
      callSign: meta?.callSign || '—',
      flag: flagFromMmsi(mmsi) || '—',
      category,
      typeLabel,
      length: meta?.length || null,
      draught: meta?.draught || null,
      destination: meta?.destination || '—',
      navStatus: NAV_STATUS[navStat] || NAV_STATUS[15],
      cog: course,
      moored,
      feed: source,
    },
  };
}

export function createMaritimeFeed({ onData }) {
  // --- Digitraffic state ---
  const dtCache = new Map(); // mmsi -> position record
  const meta = new Map(); // mmsi -> { name, shipType, draught, callSign, destination, length }
  let dtLastFetch = 0;
  let dtOk = false;
  let metaRequested = false;

  // --- AISStream state ---
  const wsCache = new Map();
  let ws = null;
  let wsBounds = null;
  let wsLastMsg = 0;
  let wsRetry = 0;
  let wsTimer = null;
  let lastView = null;

  async function loadDigitrafficMeta() {
    metaRequested = true;
    try {
      const list = await fetchJSON(ENDPOINTS.digitrafficVessels, { timeout: 45000 });
      for (const v of list || []) {
        meta.set(v.mmsi, {
          name: v.name,
          shipType: v.shipType,
          draught: v.draught ? v.draught / 10 : null,
          callSign: v.callSign,
          destination: v.destination,
          length: (v.referencePointA || 0) + (v.referencePointB || 0) || null,
        });
      }
    } catch {
      metaRequested = false; // retry on a later poll
    }
  }

  async function pollDigitraffic() {
    const now = Date.now();
    const from = dtLastFetch ? dtLastFetch - 60_000 : now - 15 * 60_000;
    const json = await fetchJSON(ENDPOINTS.digitrafficLocations(from), { timeout: 20000 });
    for (const f of json?.features || []) {
      const p = f.properties || {};
      const [lon, lat] = f.geometry?.coordinates || [];
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const mmsi = p.mmsi ?? f.mmsi;
      dtCache.set(mmsi, { mmsi, lat, lon, sog: p.sog, cog: p.cog, heading: p.heading, navStat: p.navStat, ts: p.timestampExternal || now });
    }
    for (const [mmsi, v] of dtCache) if (now - v.ts > STALE_MS) dtCache.delete(mmsi);
    dtLastFetch = now;
    if (!metaRequested) loadDigitrafficMeta();
  }

  // ---------- AISStream.io WebSocket ----------
  function wsDisconnect() {
    clearTimeout(wsTimer);
    if (ws) { ws.onclose = null; ws.close(); }
    ws = null;
    wsBounds = null;
  }

  function wsConnect(bounds) {
    const key = apiKey('aisstreamKey');
    if (!key) { wsDisconnect(); return; }
    wsDisconnect();
    const b = padBounds(bounds, 0.3);
    wsBounds = b;
    try {
      ws = new WebSocket(ENDPOINTS.aisstream);
    } catch (err) {
      toast(`Could not open AISStream socket: ${err.message}`, { type: 'error', title: 'AISStream', key: 'ais-open' });
      return;
    }
    ws.onopen = () => {
      wsRetry = 0;
      recordApi('stream.aisstream.io', { ok: true, via: 'websocket', error: '' });
      ws.send(JSON.stringify({
        APIKey: key,
        BoundingBoxes: [[[clamp(b.south, -90, 90), clamp(b.west, -180, 180)], [clamp(b.north, -90, 90), clamp(b.east, -180, 180)]]],
        FilterMessageTypes: ['PositionReport', 'StandardClassBPositionReport', 'ShipStaticData'],
      }));
      toast('Streaming live AIS positions for the current view.', { type: 'success', title: 'AISStream connected', key: 'ais-ok' });
    };
    ws.onmessage = async (ev) => {
      try {
        const text = typeof ev.data === 'string' ? ev.data : await ev.data.text();
        handleAisMessage(JSON.parse(text));
      } catch { /* ignore malformed frame */ }
    };
    ws.onerror = () => {
      recordApi('stream.aisstream.io', { ok: false, via: 'websocket', error: 'connection rejected' });
      toast('AISStream rejected the connection — check the API key in Settings.', { type: 'error', title: 'AISStream', key: 'ais-err' });
    };
    ws.onclose = () => {
      ws = null;
      if (!apiKey('aisstreamKey')) return;
      wsRetry = Math.min(wsRetry + 1, 6);
      wsTimer = setTimeout(() => lastView && wsConnect(lastView.bounds), 2 ** wsRetry * 1000);
    };
  }

  function handleAisMessage(msg) {
    if (msg.error) {
      toast(String(msg.error), { type: 'error', title: 'AISStream', key: 'ais-msg' });
      return;
    }
    const md = msg.MetaData || {};
    const mmsi = md.MMSI;
    if (!mmsi) return;
    wsLastMsg = Date.now();
    if (msg.MessageType === 'ShipStaticData') {
      const s = msg.Message?.ShipStaticData || {};
      const d = s.Dimension || {};
      meta.set(mmsi, {
        ...(meta.get(mmsi) || {}),
        name: (s.Name || md.ShipName || '').trim(),
        shipType: s.Type,
        draught: s.MaximumStaticDraught || null,
        callSign: (s.CallSign || '').trim(),
        destination: (s.Destination || '').trim(),
        length: (d.A || 0) + (d.B || 0) || null,
      });
      return;
    }
    const r = msg.Message?.PositionReport || msg.Message?.StandardClassBPositionReport;
    if (!r) return;
    if (!meta.has(mmsi) && md.ShipName) meta.set(mmsi, { name: md.ShipName.trim() });
    wsCache.set(mmsi, {
      mmsi,
      lat: r.Latitude ?? md.latitude,
      lon: r.Longitude ?? md.longitude,
      sog: r.Sog,
      cog: r.Cog,
      heading: r.TrueHeading,
      navStat: r.NavigationalStatus ?? 15,
      ts: Date.now(),
    });
  }

  on('settings', ({ patch }) => {
    if ('aisstreamKey' in patch) {
      if (apiKey('aisstreamKey') && lastView) wsConnect(lastView.bounds);
      else wsDisconnect();
    }
  });

  // ---------- Poll ----------
  async function poll(view) {
    lastView = view;
    const now = Date.now();
    const area = padBounds(view.bounds, 0.15);
    const entities = [];
    const live = [];
    const notes = [];

    if (boundsIntersect(area, DIGITRAFFIC_BOUNDS)) {
      try {
        await pollDigitraffic();
        if (!dtOk) toast('Receiving live AIS from Fintraffic Digitraffic.', { type: 'success', title: 'Maritime live', key: 'dt-ok' });
        dtOk = true;
      } catch (err) {
        dtOk = false;
        notes.push(`Digitraffic ${describeError(err)}`);
        toast(`Digitraffic AIS ${describeError(err)} — using lane simulator.`, { type: 'warn', title: 'Maritime fallback', key: 'dt-fail' });
      }
      if (dtOk) live.push({ bounds: DIGITRAFFIC_BOUNDS, cache: dtCache, name: 'Digitraffic AIS' });
    }

    if (apiKey('aisstreamKey')) {
      const covered = wsBounds && inBounds(wsBounds, view.center.lat, view.center.lon);
      if (!ws || !covered) wsConnect(view.bounds);
      for (const [mmsi, v] of wsCache) if (now - v.ts > STALE_MS) wsCache.delete(mmsi);
      if (wsBounds && now - wsLastMsg < 120_000) live.push({ bounds: wsBounds, cache: wsCache, name: 'AISStream' });
    }

    const seen = new Set();
    for (const src of live) {
      for (const v of src.cache.values()) {
        if (seen.has(v.mmsi) || !inBounds(area, v.lat, v.lon)) continue;
        seen.add(v.mmsi);
        entities.push(vesselEntity({ ...v, source: src.name, meta: meta.get(v.mmsi) }));
        if (entities.length >= LIMITS.ship) break;
      }
    }
    const liveCount = entities.length;

    let simCount = 0;
    if (settings.simFallback && entities.length < LIMITS.ship) {
      const sims = simulatedVessels(area, live.map((l) => l.bounds), now, LIMITS.ship - entities.length);
      simCount = sims.length;
      entities.push(...sims);
    }

    onData('ship', entities);
    const sources = [...live.map((l) => l.name), simCount ? 'Lane simulator' : null].filter(Boolean);
    setStatus('ship', {
      state: live.length ? 'live' : simCount || settings.simFallback ? 'sim' : notes.length ? 'error' : 'idle',
      source: sources.join(' + ') || 'No coverage here',
      detail: `${liveCount} live · ${simCount} simulated${notes.length ? ` · ${notes.join(' · ')}` : ''}`,
    });
  }

  return { poll };
}
