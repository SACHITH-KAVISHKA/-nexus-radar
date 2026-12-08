// Vercel serverless function: GET /api/health — lets the app know the CORS proxy is available.
import { json, send } from '../lib/proxy-core.js';

export default function handler(req, res) {
  send(res, json(200, { ok: true }));
}
