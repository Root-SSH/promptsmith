/**
 * PROMPTSMITH provider proxy — Vercel Node function.
 *
 * The browser sends: POST /api/proxy with a JSON body
 *   { url, method?, headers?, body? }
 * The function forwards the request to the OpenAI-compatible provider and
 * streams the response back (SSE chunks are passed through untouched).
 *
 * Credentials travel from the client per request. Nothing is stored here.
 * The Vite dev and preview servers use the same core (see vite.config.ts).
 */
import { proxyHandler } from './_proxy.js';

export const config = { maxDuration: 120 };

export default async function handler(req, res) {
  await proxyHandler(req, res);
}
