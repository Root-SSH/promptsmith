/**
 * Core of the PROMPTSMITH provider proxy. Shared by the Vercel function
 * (api/proxy.js) and the Vite dev/preview middleware (vite.config.ts).
 *
 * Contract: POST a JSON body { url, method?, headers?, body? }. The response
 * is streamed back byte for byte with its original status and content-type.
 */
import { Readable } from 'node:stream';

const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB of JSON control payload
const MAX_HEADERS = 40;

const BLOCKED_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
  'upgrade',
  'te',
  'trailer',
  'keep-alive',
  'proxy-authorization',
  'proxy-connection',
  'cookie',
  'origin',
  'referer',
]);

const DROPPED_RESPONSE_HEADERS = new Set([
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'set-cookie',
  'content-security-policy',
]);

function jsonError(res, status, message) {
  if (res.headersSent) {
    if (!res.writableEnded) res.end();
    return;
  }
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify({ error: { message, source: 'promptsmith-proxy' } }));
}

/** Reads a Node request stream into a UTF-8 string with a hard size limit. */
export function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('Request body is too large.'));
        req.destroy();
        return;
      }
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function isPrivateIPv4(host) {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (host === '::1' || host === '::' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
    return host.includes(':');
  }
  return isPrivateIPv4(host);
}

/** Local targets are allowed on localhost/dev (fake providers, local LLMs). */
function localTargetsAllowed() {
  return !process.env.VERCEL || process.env.PROMPTSMITH_ALLOW_LOCAL === '1';
}

/**
 * @param {{ method?: string; body?: unknown }} req
 * @param {import('node:http').ServerResponse} res
 */
export async function proxyHandler(req, res) {
  const started = Date.now();
  const method = (req.method || 'POST').toUpperCase();
  if (method !== 'POST') {
    jsonError(res, 405, 'Use POST with a JSON body: { url, method, headers, body }.');
    return;
  }

  let payload = req.body;
  try {
    if (typeof payload === 'string') payload = JSON.parse(payload);
  } catch {
    jsonError(res, 400, 'Request body is not valid JSON.');
    return;
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    jsonError(res, 400, 'Expected a JSON object: { url, method, headers, body }.');
    return;
  }

  const { url, method: targetMethod = 'POST', headers: rawHeaders = {}, body } = payload;
  if (typeof url !== 'string' || !url) {
    jsonError(res, 400, 'Missing target "url".');
    return;
  }

  let target;
  try {
    target = new URL(url);
  } catch {
    jsonError(res, 400, 'Target URL is not valid.');
    return;
  }
  if (target.protocol !== 'https:' && target.protocol !== 'http:') {
    jsonError(res, 400, 'Only http and https targets are allowed.');
    return;
  }
  if (target.username || target.password) {
    jsonError(res, 400, 'Credentials in the URL are not allowed. Use the API key field.');
    return;
  }
  if (!localTargetsAllowed() && isPrivateHost(target.hostname)) {
    jsonError(res, 403, 'Private and loopback targets are blocked on the hosted proxy.');
    return;
  }

  const fwdHeaders = new Headers();
  if (rawHeaders && typeof rawHeaders === 'object') {
    const entries = Object.entries(rawHeaders).slice(0, MAX_HEADERS);
    for (const [key, value] of entries) {
      if (typeof value !== 'string') continue;
      if (BLOCKED_REQUEST_HEADERS.has(key.toLowerCase())) continue;
      try {
        fwdHeaders.set(key, value);
      } catch {
        /* skip invalid header names */
      }
    }
  }
  fwdHeaders.set('accept-encoding', 'identity');

  const verb = String(targetMethod).toUpperCase();
  let outBody;
  if (verb !== 'GET' && verb !== 'HEAD' && body !== undefined && body !== null) {
    outBody = typeof body === 'string' ? body : JSON.stringify(body);
    if (!fwdHeaders.has('content-type')) fwdHeaders.set('content-type', 'application/json');
  }

  // Abort the upstream request when the browser goes away (Stop button).
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.on('close', onClose);
  const timer = setTimeout(() => controller.abort(), 115_000);

  let upstream;
  try {
    upstream = await fetch(target.toString(), {
      method: verb,
      headers: fwdHeaders,
      body: outBody,
      redirect: 'manual',
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    res.off('close', onClose);
    const message = err instanceof Error ? err.message : 'unknown error';
    jsonError(res, 502, `Proxy could not reach the provider: ${message}`);
    return;
  }

  res.statusCode = upstream.status;
  upstream.headers.forEach((value, key) => {
    if (DROPPED_RESPONSE_HEADERS.has(key.toLowerCase())) return;
    try {
      res.setHeader(key, value);
    } catch {
      /* ignore invalid upstream headers */
    }
  });
  res.setHeader('cache-control', 'no-store, no-transform');
  res.setHeader('x-accel-buffering', 'no');
  res.setHeader('x-promptsmith-proxy', 'stream');
  res.setHeader('x-promptsmith-ms', String(Date.now() - started));
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  if (!upstream.body) {
    clearTimeout(timer);
    res.off('close', onClose);
    res.end();
    return;
  }

  const nodeStream = Readable.fromWeb(upstream.body);
  const finish = () => {
    clearTimeout(timer);
    res.off('close', onClose);
  };
  nodeStream.on('error', () => {
    finish();
    if (!res.writableEnded) res.end();
  });
  res.on('finish', finish);
  nodeStream.pipe(res);
}
