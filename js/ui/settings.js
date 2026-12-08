// APIs & keys page: a self-updating live status board for every external data API, plus optional keys.
// Everything works without keys; keys (typed here or provided by the server) only unlock extra live coverage.
import { settings, runtime, updateSettings } from '../store.js';
import { isProxyAvailable } from '../utils/net.js';
import { timeAgo } from '../utils/geo.js';
import { icon } from './icons.js';
import { toast } from './toast.js';

// Every external API the app can use. Rows fill in automatically as the feeds poll them.
const APIS = [
  { host: 'api.adsb.lol', name: 'adsb.lol', layer: 'plane', what: 'ADS-B aircraft (primary)' },
  { host: 'opendata.adsb.fi', name: 'adsb.fi', layer: 'plane', what: 'ADS-B aircraft (backup)' },
  { host: 'opensky-network.org', name: 'OpenSky Network', layer: 'plane', what: 'ADS-B aircraft (fallback)' },
  { host: 'meri.digitraffic.fi', name: 'Digitraffic Marine', layer: 'ship', what: 'Live AIS · Baltic / Nordic' },
  { host: 'stream.aisstream.io', name: 'AISStream.io', layer: 'ship', what: 'Live AIS · global (key)' },
  { host: 'tie.digitraffic.fi', name: 'Digitraffic Road', layer: 'vehicle', what: 'Live traffic sensors · Finland' },
  { host: 'overpass-api.de', name: 'Overpass (main)', layer: 'vehicle', what: 'OSM road network' },
  { host: 'maps.mail.ru', name: 'Overpass (mail.ru)', layer: 'vehicle', what: 'OSM road network mirror' },
  { host: 'overpass.private.coffee', name: 'Overpass (private.coffee)', layer: 'vehicle', what: 'OSM road network mirror' },
  { host: 'overpass.kumi.systems', name: 'Overpass (kumi)', layer: 'vehicle', what: 'OSM road network mirror' },
  { host: 'router.project-osrm.org', name: 'OSRM', layer: 'vehicle', what: 'Road network backup' },
  { host: 'api.tomtom.com', name: 'TomTom Traffic', layer: 'vehicle', what: 'Live congestion tiles (key)' },
];
const LAYER_COLOR = { plane: '#06b6d4', ship: '#10b981', vehicle: '#f59e0b' };

let refreshHandler = null;
/** main.js registers its "refresh now" so the page can trigger an immediate re-check of every feed. */
export function setRefreshHandler(fn) { refreshHandler = fn; }

function apiRows() {
  return APIS.map((a) => {
    const info = runtime.api[a.host];
    let state = 'idle';
    let text = 'not used yet';
    if (info) {
      state = info.ok ? 'live' : 'error';
      text = info.ok
        ? `OK · ${info.ms != null ? `${info.ms} ms · ` : ''}${info.via || 'direct'} · ${timeAgo(info.at)}`
        : `${info.error || 'failed'} · ${timeAgo(info.at)}`;
    }
    return `<div class="flex items-center gap-2.5 py-1.5 border-b border-white/5 last:border-0">
      <span class="status-dot shrink-0" data-state="${state}"></span>
      <div class="min-w-0 flex-1">
        <div class="text-[12px] text-slate-200 font-medium truncate"><span style="color:${LAYER_COLOR[a.layer]}">●</span> ${a.name} <span class="text-slate-500 font-normal">· ${a.what}</span></div>
        <div class="hud-mono text-[10.5px] ${state === 'error' ? 'text-rose-300' : 'text-slate-500'} truncate">${text}${info ? ` · ${info.calls} calls` : ''}</div>
      </div>
    </div>`;
  }).join('');
}

function feedSummary() {
  return ['plane', 'ship', 'vehicle'].map((k) => {
    const st = runtime.status[k];
    return `<div class="flex items-center gap-2 text-[11.5px]"><span class="status-dot" data-state="${st.state}"></span>
      <span class="text-slate-300 capitalize w-14">${k === 'plane' ? 'Planes' : k === 'ship' ? 'Ships' : 'Traffic'}</span>
      <span class="text-slate-500 truncate" title="${(st.detail || '').replace(/"/g, '&quot;')}">${st.source}</span></div>`;
  }).join('');
}

const field = (id, label, hint, value, placeholder, link, serverKey) => `
  <div>
    <label for="${id}" class="flex items-center justify-between text-[12.5px] font-medium text-slate-200 mb-1.5">
      <span>${label}</span>
      ${link ? `<a href="${link}" target="_blank" rel="noopener" class="text-[11px] text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1">Get a free key ${icon('external-link', 'w-3 h-3')}</a>` : ''}
    </label>
    <div class="relative">
      <input id="${id}" type="password" class="hud-input hud-mono pr-9" value="${String(value || '').replace(/"/g, '&quot;')}" placeholder="${serverKey ? 'Using the server-provided key automatically' : placeholder}" autocomplete="off" spellcheck="false" />
      <button type="button" class="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200" data-reveal="${id}" aria-label="Show key">${icon('eye', 'w-4 h-4')}</button>
    </div>
    <p class="text-[11px] text-slate-500 mt-1 leading-snug">${hint}${serverKey ? ' <span class="text-emerald-300">Server key active — leave blank to use it.</span>' : ''}</p>
  </div>`;

const toggleRow = (id, label, hint, on) => `
  <div class="flex items-start justify-between gap-4">
    <div><div class="text-[12.5px] font-medium text-slate-200">${label}</div><p class="text-[11px] text-slate-500 leading-snug">${hint}</p></div>
    <button type="button" id="${id}" class="hud-switch mt-0.5" role="switch" aria-checked="${on}"></button>
  </div>`;

export function openSettings() {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop fixed inset-0 z-[60] grid place-items-center p-4" data-backdrop>
      <div class="modal-card hud-panel w-full max-w-[520px] max-h-[90vh] flex flex-col" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div class="flex items-center gap-3 px-5 pt-5 pb-3">
          <div class="w-9 h-9 rounded-xl grid place-items-center bg-cyan-500/15 text-cyan-300">${icon('activity', 'w-4.5 h-4.5')}</div>
          <div class="flex-1">
            <h2 id="settings-title" class="text-[16px] font-semibold text-white">APIs &amp; keys</h2>
            <p class="text-[11.5px] text-slate-400">Live data is fetched from the internet automatically — this board updates itself. Keys are optional.</p>
          </div>
          <button class="hud-btn p-1.5" data-close aria-label="Close">${icon('x', 'w-4 h-4')}</button>
        </div>
        <form class="overflow-y-auto hud-scroll px-5 pb-2 space-y-4" id="settings-form">
          <div class="rounded-xl border border-cyan-400/20 bg-cyan-500/5 p-3.5">
            <div class="flex items-center justify-between mb-2">
              <div class="flex items-center gap-2 text-cyan-300 text-[12px] font-semibold">${icon('activity', 'w-4 h-4')} Live API status <span class="hud-mono text-[10px] text-slate-500 font-normal" id="api-proxy"></span></div>
              <button type="button" class="hud-btn px-2.5 py-1 text-[11px]" id="api-check">${icon('refresh-cw', 'w-3.5 h-3.5')} Check now</button>
            </div>
            <div class="space-y-1 mb-2.5" id="api-feeds">${feedSummary()}</div>
            <div id="api-rows">${apiRows()}</div>
          </div>
          <div class="rounded-xl border border-emerald-400/20 bg-emerald-500/5 p-3.5 space-y-3">
            <div class="flex items-center gap-2 text-emerald-300 text-[12px] font-semibold">${icon('ship', 'w-4 h-4')} Maritime · AISStream.io</div>
            ${field('set-ais', 'AISStream API key', 'Opens a WebSocket to wss://stream.aisstream.io for live global AIS positions inside the current view.', settings.aisstreamKey, 'e.g. 5f0c…', 'https://aisstream.io/apikeys', runtime.serverKeys.aisstreamKey)}
          </div>
          <div class="rounded-xl border border-amber-400/20 bg-amber-500/5 p-3.5 space-y-3">
            <div class="flex items-center gap-2 text-amber-300 text-[12px] font-semibold">${icon('car', 'w-4 h-4')} Road traffic · TomTom</div>
            ${field('set-tomtom', 'TomTom Traffic API key', 'Adds live traffic flow + incident tiles over the vehicle layer.', settings.tomtomKey, 'e.g. AbCdEf…', 'https://developer.tomtom.com/', runtime.serverKeys.tomtomKey)}
          </div>
          <div class="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-3.5">
            ${toggleRow('set-sim', 'Simulation fallback', 'Fill areas without live coverage (or when an API is down) with realistic simulated traffic.', settings.simFallback)}
            ${toggleRow('set-proxy', 'Use local CORS proxy', 'When served by <code class="hud-mono">npm start</code>, retry blocked API calls through the bundled same-origin proxy.', settings.useProxy)}
          </div>
        </form>
        <div class="flex items-center justify-end gap-2 px-5 py-4 border-t border-white/10">
          <button class="hud-btn px-3.5 py-2 text-[12.5px]" data-close>Cancel</button>
          <button class="hud-btn is-active px-4 py-2 text-[12.5px] font-semibold" data-save>${icon('circle-check', 'w-4 h-4')} Save settings</button>
        </div>
      </div>
    </div>`;

  // live, self-updating status board
  const renderStatus = () => {
    const rows = root.querySelector('#api-rows');
    if (!rows) return;
    rows.innerHTML = apiRows();
    root.querySelector('#api-feeds').innerHTML = feedSummary();
    const px = isProxyAvailable();
    root.querySelector('#api-proxy').textContent = px == null ? '' : px ? '· CORS proxy online' : '· direct only';
  };
  renderStatus();
  const statusTimer = setInterval(renderStatus, 1000);
  root.querySelector('#api-check').addEventListener('click', () => {
    refreshHandler?.();
    toast('Re-checking every live feed now.', { type: 'info', key: `recheck-${Date.now()}`, ttl: 2000 });
  });

  const close = () => { clearInterval(statusTimer); root.innerHTML = ''; document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  root.querySelector('[data-backdrop]').addEventListener('mousedown', (e) => { if (e.target === e.currentTarget) close(); });
  root.querySelectorAll('[data-reveal]').forEach((b) => b.addEventListener('click', () => {
    const input = root.querySelector(`#${b.dataset.reveal}`);
    input.type = input.type === 'password' ? 'text' : 'password';
    b.innerHTML = icon(input.type === 'password' ? 'eye' : 'eye-off', 'w-4 h-4');
  }));
  root.querySelectorAll('.hud-switch').forEach((s) => s.addEventListener('click', () => {
    s.setAttribute('aria-checked', String(s.getAttribute('aria-checked') !== 'true'));
  }));
  root.querySelector('#settings-form').addEventListener('submit', (e) => e.preventDefault());
  root.querySelector('[data-save]').addEventListener('click', () => {
    const patch = {};
    const ais = root.querySelector('#set-ais').value.trim();
    const tomtom = root.querySelector('#set-tomtom').value.trim();
    const sim = root.querySelector('#set-sim').getAttribute('aria-checked') === 'true';
    const proxy = root.querySelector('#set-proxy').getAttribute('aria-checked') === 'true';
    if (ais !== settings.aisstreamKey) patch.aisstreamKey = ais;
    if (tomtom !== settings.tomtomKey) { patch.tomtomKey = tomtom; patch.tomtomOverlay = true; }
    if (sim !== settings.simFallback) patch.simFallback = sim;
    if (proxy !== settings.useProxy) patch.useProxy = proxy;
    if (Object.keys(patch).length) {
      updateSettings(patch);
      toast('Settings saved. Feeds are reconnecting.', { type: 'success', title: 'Saved', key: `saved-${Date.now()}` });
    }
    close();
  });
  setTimeout(() => root.querySelector('#api-check')?.focus({ preventScroll: true }), 50);
}
