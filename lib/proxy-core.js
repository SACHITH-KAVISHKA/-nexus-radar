// Shared by the local dev server (server.js) and the Vercel serverless functions (api/*.js):
// an allow-listed CORS proxy plus the server-side config endpoint that hands optional API keys to the app.

export const PROXY_HOSTS = new Set([
  // aviation
  'api.adsb.lol',
  'opendata.adsb.fi',
  'api.airplanes.live',
  'opensky-network.org',
  // maritime
  'meri.digitraffic.fi',
  // road network + live road traffic
  'tie.digitraffic.fi',
  'overpass-api.de',
  'maps.mail.ru',
  'overpass.private.coffee',
  'overpass.kumi.systems',
  'router.project-osrm.org',
]);

// How long a shared CDN (Vercel edge) may reuse an upstream answer. Sharing one response between
// many visitors keeps us well inside the free APIs' rate limits.
const CDN_TTL = {
  'api.adsb.lol': 5,
  'opendata.adsb.fi': 5,
  'api.airplanes.live': 5,
  'opensky-network.org': 10,
  'meri.digitraffic.fi': 15,
  'tie.digitraffic.fi': 60,
  'overpass-api.de': 3600,
  'maps.mail.ru': 3600,
  'overpass.private.coffee': 3600,
  'overpass.kumi.systems': 3600,
  'router.project-osrm.org': 86400,
};

const UA = 'OmniTrackLive/1.1 (+https://github.com/SACHITH-KAVISHKA/-nexus-radar)';

/** Fetch an allow-listed URL. Returns { status, headers, body } ready to write to any Node response. */
export async function proxyFetch(target) {
  let url;
  try {
    url = new URL(target);
  } catch {
    return text(400, 'bad url');
  }
  if (url.protocol !== 'https:' || !PROXY_HOSTS.has(url.hostname)) return text(403, 'host not allowed');
  try {
    const upstream = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': UA, 'Digitraffic-User': 'OmniTrackLive/1.1' },
      signal: AbortSignal.timeout(25000),
    });
    const body = Buffer.from(await upstream.arrayBuffer());
    const ttl = upstream.ok ? CDN_TTL[url.hostname] || 0 : 0;
    return {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('content-type') || 'application/json',
        'Cache-Control': ttl ? `public, max-age=0, s-maxage=${ttl}, stale-while-revalidate=${ttl}` : 'no-store',
        'Access-Control-Allow-Origin': '*',
      },
      body,
    };
  } catch (err) {
    return json(502, { error: String(err?.message || err) });
  }
}

/** Optional keys configured on the server (env vars), so visitors get live layers without pasting keys. */
export function publicConfig(env = process.env) {
  return {
    tomtomKey: env.TOMTOM_KEY || env.TOMTOM_API_KEY || '',
    aisstreamKey: env.AISSTREAM_KEY || env.AISSTREAM_API_KEY || '',
  };
}

export function json(status, data, extra = {}) {
  return { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', ...extra }, body: JSON.stringify(data) };
}

function text(status, msg) {
  return { status, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }, body: msg };
}

export function send(res, { status, headers, body }) {
  res.writeHead(status, headers);
  res.end(body);
}
