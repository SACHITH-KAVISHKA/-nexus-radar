// Vercel serverless function: GET /api/config — optional API keys set as Vercel environment variables
// (TOMTOM_KEY, AISSTREAM_KEY). The app picks them up automatically, so visitors don't paste keys.
import { json, publicConfig, send } from '../lib/proxy-core.js';

export default function handler(req, res) {
  send(res, json(200, publicConfig()));
}
