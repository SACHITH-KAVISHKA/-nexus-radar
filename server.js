// Zero-dependency dev server: serves the static app plus the same API routes the Vercel deployment has:
//   /api/proxy?url=…   allow-listed CORS proxy (also at /proxy for older builds)
//   /api/health        proxy availability probe (also at /proxy/health)
//   /api/config        optional server-side API keys from .env / environment variables
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { proxyFetch, publicConfig, json, send } from './lib/proxy-core.js';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));

// Minimal .env loader (KEY=value lines), so keys can be set locally without extra packages.
try {
  for (const line of readFileSync(join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* no .env file */ }

const PORT = Number(process.env.PORT) || 5173;
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
};

const server = createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://localhost');

  if (pathname === '/api/health' || pathname === '/proxy/health') return send(res, json(200, { ok: true }));
  if (pathname === '/api/config') return send(res, json(200, publicConfig()));
  if (pathname === '/api/proxy' || pathname === '/proxy') return send(res, await proxyFetch(searchParams.get('url') || ''));

  const rel = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
  let file = join(ROOT, rel || 'index.html');
  if (!file.startsWith(ROOT) || /(^|[/\\])(\.env|\.git|node_modules)([/\\]|$)/.test(rel)) {
    res.writeHead(403).end();
    return;
  }
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n  OmniTrack Live running at  http://localhost:${PORT}\n`);
});
