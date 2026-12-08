// fetch() with timeouts, transparent fallback through the same-origin CORS proxy (server.js locally,
// api/proxy on Vercel), and a live health registry of every external API the app talks to.
import { settings, runtime, emit } from '../store.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

let proxyAvailable = null; // null = unknown, true/false after probe

// Hosts that failed direct (CORS) and worked via proxy. Persisted so a page reload
// doesn't repeat the same doomed direct request (and its console CORS error) every time.
const PROXY_HOSTS_KEY = 'omnitrack.proxyFirstHosts.v1';
const proxyFirstHosts = new Set();
try {
  const saved = JSON.parse(localStorage.getItem(PROXY_HOSTS_KEY) || '[]');
  if (Array.isArray(saved)) saved.forEach((h) => proxyFirstHosts.add(h));
} catch { /* storage unavailable */ }
function saveProxyFirstHosts() {
  try { localStorage.setItem(PROXY_HOSTS_KEY, JSON.stringify([...proxyFirstHosts])); } catch { /* ignore */ }
}

/**
 * Record the outcome of a call to an external API so the "Live API status" panel updates itself.
 * @param {string} host
 * @param {{ok:boolean, ms?:number, via?:string, error?:string}} result
 */
export function recordApi(host, result) {
  const prev = runtime.api[host] || { calls: 0, fails: 0 };
  runtime.api[host] = {
    ...prev,
    ...result,
    calls: prev.calls + 1,
    fails: prev.fails + (result.ok ? 0 : 1),
    lastOk: result.ok ? Date.now() : prev.lastOk,
    at: Date.now(),
  };
  emit('api', { host, info: runtime.api[host] });
}

export const isProxyAvailable = () => proxyAvailable;

export async function probeProxy() {
  try {
    const res = await fetch('api/health', { cache: 'no-store' });
    const body = res.ok ? await res.json() : null;
    proxyAvailable = !!body?.ok;
  } catch {
    proxyAvailable = false;
  }
  return proxyAvailable;
}

/** Pull optional server-side keys (Vercel env vars / local .env) so live layers turn on automatically. */
export async function loadServerConfig() {
  try {
    const res = await fetch('api/config', { cache: 'no-store' });
    if (!res.ok) return runtime.serverKeys;
    const cfg = await res.json();
    runtime.serverKeys = { tomtomKey: cfg.tomtomKey || '', aisstreamKey: cfg.aisstreamKey || '' };
  } catch { /* static hosting without the API routes */ }
  emit('serverKeys', runtime.serverKeys);
  return runtime.serverKeys;
}

async function rawFetch(url, { timeout, type }) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    if (!res.ok) throw new HttpError(res.status, `HTTP ${res.status}`);
    if (type === 'text') return await res.text();
    const body = await res.text();
    try {
      return JSON.parse(body);
    } catch {
      // Some mirrors answer "200 OK" with an HTML error page; treat that as a server error.
      throw new HttpError(502, 'invalid JSON from server');
    }
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('request timed out');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

const proxied = (url) => `api/proxy?url=${encodeURIComponent(url)}`;

async function fetchVia(url, opts) {
  const host = new URL(url).host;
  const canProxy = settings.useProxy && proxyAvailable;

  if (canProxy && proxyFirstHosts.has(host)) {
    try {
      return { data: await rawFetch(proxied(url), opts), via: 'proxy' };
    } catch (err) {
      if (err instanceof HttpError) throw err;
      proxyFirstHosts.delete(host);
      saveProxyFirstHosts();
    }
  }

  try {
    return { data: await rawFetch(url, opts), via: 'direct' };
  } catch (err) {
    // A real HTTP answer (rate limit, 5xx) won't change by going through the proxy.
    if (err instanceof HttpError || !canProxy) throw err;
    const data = await rawFetch(proxied(url), opts);
    proxyFirstHosts.add(host);
    saveProxyFirstHosts();
    return { data, via: 'proxy' };
  }
}

export async function fetchJSON(url, { timeout = 12000, type = 'json' } = {}) {
  const host = new URL(url).host;
  const t0 = performance.now();
  try {
    const { data, via } = await fetchVia(url, { timeout, type });
    recordApi(host, { ok: true, ms: Math.round(performance.now() - t0), via, error: '' });
    return data;
  } catch (err) {
    recordApi(host, { ok: false, ms: Math.round(performance.now() - t0), error: describeError(err) });
    throw err;
  }
}

export function describeError(err) {
  if (err instanceof HttpError) {
    if (err.status === 429) return 'rate limited (HTTP 429)';
    if (err.status === 403) return 'access denied (HTTP 403)';
    return err.message;
  }
  if (err?.message === 'request timed out') return 'timed out';
  return 'blocked by network / CORS';
}
