// Left control sidebar: layer toggles with live counters, search, feed controls, base map and overlays.
import { KIND_META, BASE_LAYERS } from '../config.js';
import { settings, runtime, updateSettings, on, emit, apiKey } from '../store.js';
import { icon } from './icons.js';

export function renderSidebar({ entityLayer, onRefresh, onBaseLayer, onLayerToggle, onTrafficToggle, onSettings }) {
  const el = document.getElementById('sidebar');
  const toggleBtn = document.getElementById('sidebar-toggle');

  el.innerHTML = `
    <div class="flex items-center justify-between px-4 pt-3.5 pb-2">
      <div class="flex items-center gap-2 text-slate-200 font-semibold text-[13px]">${icon('sliders-horizontal', 'w-4 h-4 text-cyan-400')} Mission Control</div>
      <button class="hud-btn p-1.5" id="sb-collapse" aria-label="Hide controls">${icon('chevron-left', 'w-4 h-4')}</button>
    </div>

    <div class="flex-1 overflow-y-auto hud-scroll px-4 pb-4 space-y-5">
      <section>
        <div class="hud-label mb-2">Telemetry layers</div>
        <div class="space-y-2">
          ${Object.entries(KIND_META).map(([kind, m]) => `
            <div class="layer-card flex items-center gap-3 p-2.5" data-layer="${kind}" data-on="${settings.layers[kind]}" style="--accent:${m.color}">
              <div class="layer-icon w-9 h-9 rounded-lg grid place-items-center">${icon(m.icon, 'w-4.5 h-4.5')}</div>
              <div class="flex-1 min-w-0">
                <div class="text-[13px] font-semibold text-slate-100">${m.label}</div>
                <div class="text-[11px] text-slate-500 truncate" data-layer-source>${m.sub}</div>
              </div>
              <div class="text-right mr-1">
                <div class="layer-count hud-mono text-[17px] font-semibold leading-none" data-count>0</div>
                <div class="text-[9px] tracking-widest text-slate-500 mt-0.5">IN VIEW</div>
              </div>
              <button class="hud-switch" role="switch" aria-checked="${settings.layers[kind]}" aria-label="Toggle ${m.label}" data-switch style="--accent:${m.color}"></button>
            </div>`).join('')}
        </div>
      </section>

      <section>
        <div class="hud-label mb-2">Search</div>
        <div class="relative">
          <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500">${icon('search', 'w-4 h-4')}</span>
          <input id="sb-search" class="hud-input pl-8 pr-8" type="text" role="searchbox" autocomplete="off" spellcheck="false" placeholder="Callsign, hex, MMSI, vessel or vehicle ID…" />
          <button id="sb-search-clear" class="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 hidden" aria-label="Clear search">${icon('x', 'w-4 h-4')}</button>
        </div>
        <div id="sb-results" class="mt-2 space-y-1"></div>
      </section>

      <section>
        <div class="flex items-center justify-between mb-2">
          <div class="hud-label">Live feed</div>
          <div class="hud-mono text-[11px] text-slate-400" id="sb-next">next in —</div>
        </div>
        <div class="h-1 rounded bg-white/5 overflow-hidden mb-3"><div id="sb-progress" class="h-full bg-gradient-to-r from-cyan-500 to-emerald-400" style="width:0%"></div></div>
        <label class="flex items-center justify-between text-[12px] text-slate-300 mb-1.5" for="sb-interval">
          <span class="flex items-center gap-1.5">${icon('timer', 'w-3.5 h-3.5 text-cyan-400')} Refresh interval</span>
          <span class="hud-mono text-cyan-300" id="sb-interval-val">${settings.interval}s</span>
        </label>
        <input id="sb-interval" class="hud-range" type="range" min="5" max="30" step="1" value="${settings.interval}" />
        <div class="flex justify-between hud-mono text-[10px] text-slate-600 mt-1"><span>5s</span><span>30s</span></div>
        <div class="grid grid-cols-2 gap-2 mt-3">
          <button id="sb-pause" class="hud-btn py-2 text-[12.5px] font-medium"></button>
          <button id="sb-refresh" class="hud-btn py-2 text-[12.5px] font-medium">${icon('refresh-cw', 'w-4 h-4')} Refresh now</button>
        </div>
      </section>

      <section>
        <div class="hud-label mb-2">Base map</div>
        <div class="grid grid-cols-3 gap-1.5" id="sb-base">
          ${Object.entries(BASE_LAYERS).map(([k, b]) => `
            <button class="hud-btn flex-col py-2 text-[11px] ${settings.base === k ? 'is-active' : ''}" data-base="${k}">${icon(b.icon, 'w-4 h-4')}${b.name.replace('OpenStreetMap', 'OSM')}</button>`).join('')}
        </div>
      </section>

      <section>
        <div class="hud-label mb-2">Overlays</div>
        <div class="layer-card flex items-center gap-3 p-2.5" style="--accent:#f59e0b" data-on="true">
          <div class="layer-icon w-9 h-9 rounded-lg grid place-items-center">${icon('activity', 'w-4.5 h-4.5')}</div>
          <div class="flex-1 min-w-0">
            <div class="text-[13px] font-semibold text-slate-100">TomTom live traffic</div>
            <div class="text-[11px] text-slate-500" id="sb-tomtom-hint"></div>
          </div>
          <button class="hud-switch" role="switch" id="sb-tomtom" style="--accent:#f59e0b" aria-label="Toggle TomTom traffic overlay"></button>
        </div>
      </section>
    </div>

    <div class="border-t border-white/10 px-4 py-3 flex items-center justify-between gap-2">
      <button class="hud-btn px-3 py-1.5 text-[12px]" id="sb-settings">${icon('activity', 'w-3.5 h-3.5')} APIs &amp; keys</button>
      <div class="text-[10px] text-slate-500 text-right leading-snug">ADS-B · AIS · OSM<br/>live open data feeds</div>
    </div>`;

  // --- layers ---
  el.querySelectorAll('[data-layer]').forEach((card) => {
    const kind = card.dataset.layer;
    const sw = card.querySelector('[data-switch]');
    const toggle = () => {
      const next = !settings.layers[kind];
      updateSettings({ layers: { [kind]: next } });
      card.dataset.on = String(next);
      sw.setAttribute('aria-checked', String(next));
      onLayerToggle(kind, next);
    };
    sw.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
    card.addEventListener('dblclick', toggle);
  });

  on('counts', (counts) => {
    for (const [kind, n] of Object.entries(counts)) {
      const c = el.querySelector(`[data-layer="${kind}"] [data-count]`);
      if (c && c.textContent !== String(n)) c.textContent = n.toLocaleString();
    }
  });
  on('status', ({ kind, status }) => {
    const s = el.querySelector(`[data-layer="${kind}"] [data-layer-source]`);
    if (s) { s.textContent = status.source; s.title = status.detail || ''; }
  });

  // --- search ---
  const search = el.querySelector('#sb-search');
  const clear = el.querySelector('#sb-search-clear');
  const results = el.querySelector('#sb-results');
  const renderResults = () => {
    const q = search.value.trim();
    clear.classList.toggle('hidden', !q);
    if (!q) { results.innerHTML = ''; return; }
    const found = entityLayer.find(q, 6);
    results.innerHTML = found.length
      ? found.map((r) => {
        const m = KIND_META[r.entity.kind];
        const sub = r.entity.kind === 'plane' ? r.entity.props.hex?.toUpperCase() : r.entity.kind === 'ship' ? `MMSI ${r.entity.props.mmsi}` : r.entity.props.road;
        return `<button class="w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-white/5" data-result="${r.id}">
            <span style="color:${m.color}">${icon(m.icon, 'w-3.5 h-3.5')}</span>
            <span class="text-[12px] text-slate-200 font-medium truncate">${r.entity.label}</span>
            <span class="ml-auto hud-mono text-[10px] text-slate-500 truncate max-w-[110px]">${sub || ''}</span>
          </button>`;
      }).join('')
      : '<div class="text-[11.5px] text-slate-500 px-1">No matching entities in loaded data.</div>';
  };
  let searchTimer;
  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      runtime.search = search.value.trim().toLowerCase();
      entityLayer.search = runtime.search;
      renderResults();
    }, 150);
  });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const first = entityLayer.find(search.value, 1)[0];
      if (first) { entityLayer.select(first.id); entityLayer.zoomTo(first.id); }
    }
    if (e.key === 'Escape') { search.value = ''; search.dispatchEvent(new Event('input')); }
  });
  clear.addEventListener('click', () => { search.value = ''; search.dispatchEvent(new Event('input')); search.focus(); });
  results.addEventListener('click', (e) => {
    const b = e.target.closest('[data-result]');
    if (!b) return;
    entityLayer.select(b.dataset.result);
    entityLayer.zoomTo(b.dataset.result);
  });
  setInterval(() => { if (search.value) renderResults(); }, 3000);

  // --- feed controls ---
  const interval = el.querySelector('#sb-interval');
  const intervalVal = el.querySelector('#sb-interval-val');
  const setFill = () => interval.style.setProperty('--fill', `${((interval.value - 5) / 25) * 100}%`);
  setFill();
  interval.addEventListener('input', () => { intervalVal.textContent = `${interval.value}s`; setFill(); });
  interval.addEventListener('change', () => updateSettings({ interval: Number(interval.value) }));

  const pause = el.querySelector('#sb-pause');
  const renderPause = () => {
    pause.innerHTML = runtime.paused ? `${icon('play', 'w-4 h-4')} Resume` : `${icon('pause', 'w-4 h-4')} Pause`;
    pause.classList.toggle('is-active', runtime.paused);
  };
  renderPause();
  pause.addEventListener('click', () => {
    runtime.paused = !runtime.paused;
    renderPause();
    emit('paused', runtime.paused);
  });
  el.querySelector('#sb-refresh').addEventListener('click', onRefresh);

  const next = el.querySelector('#sb-next');
  const progress = el.querySelector('#sb-progress');
  on('schedule', ({ nextAt, period }) => {
    clearInterval(next._t);
    const draw = () => {
      if (runtime.paused) { next.textContent = 'paused'; progress.style.width = '0%'; return; }
      const left = Math.max(0, nextAt - Date.now());
      next.textContent = `next in ${Math.ceil(left / 1000)}s`;
      progress.style.width = `${100 - (left / period) * 100}%`;
    };
    draw();
    next._t = setInterval(draw, 250);
  });

  // --- base map ---
  el.querySelectorAll('[data-base]').forEach((b) => b.addEventListener('click', () => {
    el.querySelectorAll('[data-base]').forEach((x) => x.classList.toggle('is-active', x === b));
    onBaseLayer(b.dataset.base);
  }));

  // --- TomTom ---
  const tt = el.querySelector('#sb-tomtom');
  const ttHint = el.querySelector('#sb-tomtom-hint');
  const renderTomTom = () => {
    const hasKey = Boolean(apiKey('tomtomKey'));
    tt.disabled = !hasKey;
    tt.setAttribute('aria-checked', String(hasKey && settings.tomtomOverlay));
    ttHint.textContent = hasKey ? `Flow + incident tiles${settings.tomtomKey ? '' : ' · server key'}` : 'Add a free key in API keys';
  };
  renderTomTom();
  tt.addEventListener('click', () => { updateSettings({ tomtomOverlay: !settings.tomtomOverlay }); renderTomTom(); onTrafficToggle(); });
  on('settings', ({ patch }) => { if ('tomtomKey' in patch) renderTomTom(); });
  on('serverKeys', renderTomTom);

  el.querySelector('#sb-settings').addEventListener('click', onSettings);

  // --- collapse ---
  toggleBtn.innerHTML = icon('panel-left', 'w-4.5 h-4.5');
  const setCollapsed = (c) => {
    el.classList.toggle('is-collapsed', c);
    toggleBtn.classList.toggle('hidden', !c);
  };
  el.querySelector('#sb-collapse').addEventListener('click', () => setCollapsed(true));
  toggleBtn.addEventListener('click', () => setCollapsed(false));
  if (window.innerWidth < 768) setCollapsed(true);
  return { setCollapsed };
}
