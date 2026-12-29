/**
 * Vercel serverless entry for the provider proxy. The handler itself lives in
 * api/_proxy.js so the Vite dev and preview servers can mount the same code.
 */
import { proxyHandler } from './_proxy.js';

export const config = { maxDuration: 120 };

export default async function handler(req, res) {
  await proxyHandler({ method: req.method, body: req.body }, res);
}
