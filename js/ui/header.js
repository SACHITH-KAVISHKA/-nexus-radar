// Floating top bar: logo, quick-jump presets, per-feed status badges and the UTC clock.
import { PRESETS, KIND_META } from '../config.js';
import { runtime, settings, on } from '../store.js';
import { icon } from './icons.js';

const STATE_TEXT = { live: 'LIVE', sim: 'SIM', error: 'OFFLINE', idle: 'STANDBY', paused: 'PAUSED' };

export function renderHeader({ onPreset, onSettings }) {
  const el = document.getElementById('header');
  el.innerHTML = `
    <div class="flex items-center gap-2.5 shrink-0">
      <div class="logo-radar" aria-hidden="true"><span></span></div>
      <div class="leading-tight">
        <div class="text-[15px] font-bold tracking-[0.18em] text-white">OMNI<span class="text-cyan-400">TRACK</span></div>
        <div class="flex items-center gap-1.5 text-[10px] tracking-[0.2em] text-slate-400 font-semibold">
          <span class="status-dot" data-state="live" id="hdr-live-dot"></span><span id="hdr-live-text">LIVE TELEMETRY</span>
        </div>
      </div>
    </div>

    <div class="h-8 w-px bg-white/10 mx-1 hidden md:block"></div>

    <nav class="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar" aria-label="Quick jump locations">
      <span class="text-slate-500 shrink-0 hidden lg:inline-flex">${icon('crosshair', 'w-4 h-4')}</span>
      ${PRESETS.map((p) => `
        <button class="hud-btn shrink-0 px-2.5 py-1.5 text-[12px] font-medium" data-preset="${p.id}" title="${p.name}">
          ${icon('map-pin', 'w-3.5 h-3.5 text-cyan-400/80')}<span class="hidden sm:inline">${p.name}</span><span class="sm:hidden">${p.short}</span>
        </button>`).join('')}
    </nav>

    <div class="hidden lg:flex items-center gap-1.5 shrink-0" id="hdr-badges">
      ${Object.entries(KIND_META).map(([kind, m]) => `
        <div class="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5" data-badge="${kind}" title="">
          <span style="color:${m.color}">${icon(m.icon, 'w-3.5 h-3.5')}</span>
          <span class="status-dot" data-state="idle"></span>
          <span class="hud-mono text-[10.5px] text-slate-300" data-badge-text>—</span>
        </div>`).join('')}
      <div class="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 hud-mono text-[10.5px] text-slate-400" title="Polling interval">
        ${icon('refresh-cw', 'w-3.5 h-3.5 text-cyan-400/80')}<span id="hdr-rate">${settings.interval}s</span>
      </div>
    </div>

    <div class="flex items-center gap-2 shrink-0">
      <div class="hidden sm:flex flex-col items-end leading-tight pl-1">
        <div class="hud-mono text-[15px] text-white tracking-wider" id="hdr-clock">--:--:--</div>
        <div class="hud-mono text-[10px] text-slate-500 tracking-[0.2em]" id="hdr-date">UTC</div>
      </div>
      <button class="hud-btn p-2" id="hdr-settings" aria-label="Settings and API keys" title="Settings / API keys">${icon('settings', 'w-4.5 h-4.5')}</button>
    </div>`;

  el.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    el.querySelectorAll('[data-preset]').forEach((x) => x.classList.toggle('is-active', x === b));
    onPreset(PRESETS.find((p) => p.id === b.dataset.preset));
  }));
  el.querySelector('#hdr-settings').addEventListener('click', onSettings);

  const clock = el.querySelector('#hdr-clock');
  const date = el.querySelector('#hdr-date');
  const tick = () => {
    const d = new Date();
    clock.textContent = d.toISOString().slice(11, 19);
    date.textContent = `${d.toISOString().slice(0, 10)} UTC`;
  };
  tick();
  setInterval(tick, 1000);

  const renderBadge = (kind) => {
    const s = runtime.status[kind];
    const badge = el.querySelector(`[data-badge="${kind}"]`);
    const state = runtime.paused ? 'paused' : s.state;
    badge.querySelector('.status-dot').dataset.state = state;
    badge.querySelector('[data-badge-text]').textContent = STATE_TEXT[state] || state;
    badge.title = `${KIND_META[kind].label} — ${s.source}${s.detail ? `\n${s.detail}` : ''}\nPolling every ${settings.interval}s`;
    renderOverall();
  };
  const renderOverall = () => {
    const states = Object.values(runtime.status).map((s) => s.state);
    const dot = el.querySelector('#hdr-live-dot');
    const text = el.querySelector('#hdr-live-text');
    if (runtime.paused) { dot.dataset.state = 'paused'; text.textContent = 'FEED PAUSED'; return; }
    const live = states.filter((s) => s === 'live').length;
    dot.dataset.state = live ? 'live' : states.includes('sim') ? 'sim' : 'idle';
    text.textContent = live === 3 ? 'ALL FEEDS LIVE' : live ? `${live}/3 LIVE FEEDS` : 'SIMULATED TELEMETRY';
  };

  Object.keys(KIND_META).forEach(renderBadge);
  on('status', ({ kind }) => renderBadge(kind));
  on('paused', () => Object.keys(KIND_META).forEach(renderBadge));
  on('settings', ({ patch }) => {
    if ('interval' in patch) el.querySelector('#hdr-rate').textContent = `${settings.interval}s`;
  });
}
