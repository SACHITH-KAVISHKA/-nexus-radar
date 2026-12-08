// Persisted settings, shared runtime state and a tiny event bus.
import { DEFAULTS } from './config.js';

const STORAGE_KEY = 'omnitrack.settings.v1';

function merge(base, extra) {
  for (const [k, v] of Object.entries(extra || {})) {
    if (!(k in base)) continue;
    base[k] = v && typeof v === 'object' && !Array.isArray(v) && typeof base[k] === 'object' ? merge(base[k], v) : v;
  }
  return base;
}

function load() {
  const settings = structuredClone(DEFAULTS);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) merge(settings, JSON.parse(raw));
  } catch { /* storage unavailable: defaults only */ }
  return settings;
}

export const settings = load();

let persistTimer;
function persist() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* ignore */ }
  }, 250);
}

const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, (e) => fn(e.detail));

export function updateSettings(patch) {
  merge(settings, patch);
  persist();
  emit('settings', { settings, patch });
}

// Non-persisted state shared between modules.
export const runtime = {
  paused: false,
  search: '',
  counts: { plane: 0, ship: 0, vehicle: 0 },
  // per-feed status: { state: 'live'|'sim'|'error'|'idle'|'paused', source, detail, updated }
  status: {
    plane: { state: 'idle', source: 'connecting…' },
    ship: { state: 'idle', source: 'connecting…' },
    vehicle: { state: 'idle', source: 'connecting…' },
  },
  // host -> { ok, ms, via, error, calls, fails, lastOk, at } — filled automatically by utils/net.js
  api: {},
  // optional keys provided by the server (Vercel env vars / local .env), loaded at startup
  serverKeys: { tomtomKey: '', aisstreamKey: '' },
};

/** Effective API key: one the user typed in Settings wins, otherwise the server-provided one. */
export function apiKey(name) {
  return (settings[name] || runtime.serverKeys[name] || '').trim();
}

export function setStatus(kind, patch) {
  runtime.status[kind] = { ...runtime.status[kind], ...patch, updated: Date.now() };
  emit('status', { kind, status: runtime.status[kind] });
}
