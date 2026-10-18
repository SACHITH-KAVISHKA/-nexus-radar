// fetch() with timeouts, plus transparent fallback through the bundled local CORS proxy (server.js).
import { settings } from '../store.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

let proxyAvailable = null; // null = unknown, true/false after probe
const proxyFirstHosts = new Set(); // hosts that failed direct (CORS) and worked via proxy

export async function probeProxy() {
  try {
    const res = await fetch('proxy/health', { cache: 'no-store' });
    const body = res.ok ? await res.json() : null;
    proxyAvailable = !!body?.ok;
  } catch {
    proxyAvailable = false;
  }
  return proxyAvailable;
}

async function rawFetch(url, { timeout, type }) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    if (!res.ok) throw new HttpError(res.status, `HTTP ${res.status}`);
    return type === 'text' ? await res.text() : await res.json();
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('request timed out');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

const proxied = (url) => `proxy?url=${encodeURIComponent(url)}`;

export async function fetchJSON(url, { timeout = 12000, type = 'json' } = {}) {
  const host = new URL(url).host;
  const canProxy = settings.useProxy && proxyAvailable;

  if (canProxy && proxyFirstHosts.has(host)) {
    try {
      return await rawFetch(proxied(url), { timeout, type });
    } catch (err) {
      if (err instanceof HttpError) throw err;
      proxyFirstHosts.delete(host);
    }
  }

  try {
    return await rawFetch(url, { timeout, type });
  } catch (err) {
    // A real HTTP answer (rate limit, 5xx) won't change by going through the proxy.
    if (err instanceof HttpError || !canProxy) throw err;
    const data = await rawFetch(proxied(url), { timeout, type });
    proxyFirstHosts.add(host);
    return data;
  }
}

export function describeError(err) {
  if (err instanceof HttpError) {
    if (err.status === 429) return 'rate limited (HTTP 429)';
    return err.message;
  }
  if (err?.message === 'request timed out') return 'timed out';
  return 'blocked by network / CORS';
}
