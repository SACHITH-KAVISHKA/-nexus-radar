// Vercel serverless function: GET /api/proxy?url=<allow-listed https url>
import { proxyFetch, send } from '../lib/proxy-core.js';

export default async function handler(req, res) {
  const target = new URL(req.url, 'http://localhost').searchParams.get('url') || '';
  send(res, await proxyFetch(target));
}
