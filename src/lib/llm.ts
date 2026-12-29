/**
 * Provider engine for OpenAI-compatible endpoints.
 *
 * Every call goes through the same-origin proxy (/api/proxy) first so CORS and
 * browser restrictions do not get in the way. If the proxy is not present
 * (for example a static host without functions), we quietly fall back to a
 * direct browser call. Keys are read from the Provider object and sent only
 * with that request — nothing here stores them.
 */
import type { ChatMessage, ChatResult, ConnectionTest, ModelInfo, Provider } from './types';
import { estimateTokens } from './tokens';
import { uid } from './id';

export type LLMErrorKind = 'auth' | 'model' | 'rate' | 'network' | 'server' | 'bad-request' | 'aborted' | 'unknown';

export class LLMError extends Error {
  kind: LLMErrorKind;
  status?: number;

  constructor(message: string, kind: LLMErrorKind = 'unknown', status?: number) {
    super(message);
    this.name = 'LLMError';
    this.kind = kind;
    this.status = status;
  }
}

/** Normalise a user-entered base URL: trim, drop trailing slash and endpoint suffixes. */
export function normalizeBaseUrl(input: string): string {
  let url = input.trim().replace(/\/+$/, '');
  url = url.replace(/\/(chat\/completions|completions|models)$/i, '');
  return url;
}

/** Returns an error message, or null when the URL is usable. */
export function validateBaseUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw) return 'Enter the provider base URL, for example https://api.openai.com/v1';
  if (!/^https?:\/\//i.test(raw)) return 'The base URL must start with https:// or http://';
  try {
    const u = new URL(raw);
    if (!u.hostname) return 'The base URL is missing a host name.';
    return null;
  } catch {
    return 'That does not look like a valid URL.';
  }
}

export function buildRequestHeaders(provider: Provider, withBody: boolean): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const h of provider.headers) {
    const key = h.key.trim();
    if (key) headers[key] = h.value;
  }
  if (provider.apiKey.trim() && !headers.Authorization && !headers.authorization) {
    headers.Authorization = `Bearer ${provider.apiKey.trim()}`;
  }
  if (withBody) headers['Content-Type'] = 'application/json';
  headers.Accept = 'application/json, text/event-stream';
  return headers;
}

interface RawResponse {
  res: Response;
  via: 'proxy' | 'direct';
}

function isAbort(err: unknown, signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted) || (err instanceof Error && err.name === 'AbortError');
}

/**
 * Sends one request to the provider. Tries the proxy first, then a direct call.
 */
async function providerRequest(
  provider: Provider,
  path: string,
  init: { method: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal },
): Promise<RawResponse> {
  const base = normalizeBaseUrl(provider.baseUrl);
  const url = `${base}${path}`;
  const headers = buildRequestHeaders(provider, init.body !== undefined);
  const { signal } = init;

  // 1) Same-origin proxy
  try {
    const res = await fetch('/api/proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, method: init.method, headers, body: init.body }),
      signal,
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const looksLikeHtml = ct.includes('text/html');
    const proxyTag = res.headers.get('x-promptsmith-proxy');
    if (proxyTag || (res.ok && !looksLikeHtml) || (!res.ok && !looksLikeHtml)) {
      return { res, via: 'proxy' };
    }
    // A static host may answer /api/proxy with index.html. Fall through to direct.
  } catch (err) {
    if (isAbort(err, signal)) throw new LLMError('Request stopped.', 'aborted');
  }

  // 2) Direct call fallback
  try {
    const res = await fetch(url, {
      method: init.method,
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal,
    });
    return { res, via: 'direct' };
  } catch (err) {
    if (isAbort(err, signal)) throw new LLMError('Request stopped.', 'aborted');
    throw new LLMError(
      'Could not reach the provider. The server proxy is unavailable and a direct call was blocked (usually CORS). Check the base URL and the network.',
      'network',
    );
  }
}

async function errorFromResponse(res: Response, providerLabel?: string): Promise<LLMError> {
  let detail = '';
  try {
    const raw = await res.text();
    try {
      const json = JSON.parse(raw) as { error?: { message?: string } | string; message?: string; detail?: string };
      if (typeof json.error === 'string') detail = json.error;
      else detail = json.error?.message || json.message || json.detail || '';
    } catch {
      detail = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
    }
  } catch {
    /* ignore */
  }
  const who = providerLabel ? ` for ${providerLabel}` : '';
  const tail = detail ? ` Provider said: ${detail}` : '';
  switch (res.status) {
    case 401:
    case 403:
      return new LLMError(`Authentication failed (${res.status})${who}. Check the API key.${tail}`, 'auth', res.status);
    case 404:
      return new LLMError(`Endpoint not found (404)${who}. Check the base URL — it usually ends in /v1.${tail}`, 'bad-request', res.status);
    case 429:
      return new LLMError(`Rate limited (429)${who}. Wait a moment and retry.${tail}`, 'rate', res.status);
    case 400:
    case 422:
      return new LLMError(`The provider rejected the request (${res.status}).${tail}`, 'bad-request', res.status);
    default:
      if (res.status >= 500) return new LLMError(`The provider failed (${res.status})${who}.${tail}`, 'server', res.status);
      return new LLMError(`Request failed (${res.status})${who}.${tail}`, 'unknown', res.status);
  }
}

function formatUnknownError(err: unknown): string {
  if (err instanceof LLMError) return err.message;
  if (err instanceof Error) return err.message || 'Unknown network error.';
  return 'Unknown network error.';
}

/** GET /models and return the parsed list with timing. */
export async function fetchModels(
  provider: Provider,
  signal?: AbortSignal,
): Promise<{ models: ModelInfo[]; via: 'proxy' | 'direct'; ms: number }> {
  const started = performance.now();
  const { res, via } = await providerRequest(provider, '/models', { method: 'GET', signal });
  if (!res.ok) throw await errorFromResponse(res, provider.label);
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new LLMError('The /models endpoint did not return JSON. Check the base URL.', 'bad-request');
  }
  const raw = Array.isArray(json)
    ? json
    : ((json as { data?: unknown[]; models?: unknown[] })?.data ?? (json as { models?: unknown[] })?.models ?? []);
  if (!Array.isArray(raw)) throw new LLMError('Unexpected /models response shape.', 'bad-request');
  const models: ModelInfo[] = [];
  for (const item of raw) {
    if (typeof item === 'string') models.push({ id: item });
    else if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
      const m = item as { id: string; owned_by?: string; created?: number };
      models.push({ id: m.id, ownedBy: m.owned_by, created: m.created });
    }
  }
  models.sort((a, b) => a.id.localeCompare(b.id));
  return { models, via, ms: Math.round(performance.now() - started) };
}

/** Test a provider: fetch the model list and report timing + transport. */
export async function testConnection(provider: Provider, signal?: AbortSignal): Promise<ConnectionTest> {
  const started = performance.now();
  try {
    const { models, via } = await fetchModels(provider, signal);
    const ms = Math.round(performance.now() - started);
    return {
      ok: true,
      ms,
      modelCount: models.length,
      models,
      via,
      message: `Connected. ${models.length} model${models.length === 1 ? '' : 's'} available via ${via} in ${ms} ms.`,
    };
  } catch (err) {
    return {
      ok: false,
      ms: Math.round(performance.now() - started),
      via: 'proxy',
      message: formatUnknownError(err),
    };
  }
}

export interface ChatOptions {
  provider: Provider;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
  onOpen?: (via: 'proxy' | 'direct') => void;
}

interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
}

/**
 * Stream a chat completion. Deltas are delivered through onDelta as they
 * arrive; the full text, usage and latency come back when the stream ends.
 * A user abort resolves with `stopped: true` and the text received so far.
 */
export async function chatStream(opts: ChatOptions): Promise<ChatResult> {
  const { provider, model, messages, temperature, maxTokens, signal } = opts;
  if (!model) throw new LLMError('Choose a model first.', 'model');
  const started = performance.now();
  const body: Record<string, unknown> = {
    model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
  };
  if (temperature !== undefined) body.temperature = temperature;
  if (maxTokens !== undefined) body.max_tokens = maxTokens;

  let raw = await providerRequest(provider, '/chat/completions', { method: 'POST', body, signal });

  // Some OpenAI-compatible servers reject stream_options. Retry once without it.
  if (raw.res.status === 400) {
    const text = await raw.res.clone().text().catch(() => '');
    if (/stream_options|include_usage/i.test(text)) {
      delete body.stream_options;
      raw = await providerRequest(provider, '/chat/completions', { method: 'POST', body, signal });
    } else {
      throw await errorFromResponse(raw.res, provider.label);
    }
  }
  const { res, via } = raw;
  opts.onOpen?.(via);
  if (!res.ok) throw await errorFromResponse(res, provider.label);

  const ct = (res.headers.get('content-type') || '').toLowerCase();
  let text = '';
  let usage: Usage | undefined;
  let stopped = false;

  const takeChunk = (json: unknown): void => {
    const chunk = json as {
      error?: { message?: string } | string;
      usage?: Usage;
      choices?: Array<{ delta?: { content?: string | null }; message?: { content?: string | null }; text?: string }>;
    };
    if (chunk.error) {
      const msg = typeof chunk.error === 'string' ? chunk.error : chunk.error.message || 'Provider stream error';
      throw new LLMError(msg, 'server');
    }
    if (chunk.usage) usage = chunk.usage;
    const choice = chunk.choices?.[0];
    const delta = choice?.delta?.content ?? choice?.message?.content ?? choice?.text;
    if (typeof delta === 'string' && delta) {
      text += delta;
      opts.onDelta?.(delta);
    }
  };

  if (ct.includes('application/json')) {
    // A non-streaming reply (some gateways ignore stream: true).
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new LLMError('The provider returned an unreadable response.', 'bad-request');
    }
    takeChunk(json);
  } else if (ct.includes('text/html')) {
    throw new LLMError('The provider returned an HTML page instead of an API response. Check the base URL.', 'bad-request');
  } else {
    const reader = res.body?.getReader();
    if (!reader) throw new LLMError('The provider returned an empty stream.', 'server');
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl = buffer.indexOf('\n');
        while (nl >= 0) {
          const line = buffer.slice(0, nl).replace(/\r$/, '');
          buffer = buffer.slice(nl + 1);
          nl = buffer.indexOf('\n');
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          let json: unknown;
          try {
            json = JSON.parse(data);
          } catch {
            continue;
          }
          takeChunk(json);
        }
      }
      // Flush a trailing line without newline.
      const tail = buffer.trim();
      if (tail.startsWith('data:') && !tail.includes('[DONE]')) {
        try {
          takeChunk(JSON.parse(tail.slice(5).trim()));
        } catch {
          /* ignore trailing partial */
        }
      }
    } catch (err) {
      if (err instanceof LLMError) throw err;
      if (isAbort(err, signal)) stopped = true;
      else throw new LLMError(formatUnknownError(err), 'network');
    } finally {
      if (stopped) {
        try {
          await reader.cancel();
        } catch {
          /* already closed */
        }
      }
    }
  }

  const promptTokens = usage?.prompt_tokens ?? estimateTokens(messages.map((m) => m.content).join('\n'));
  const completionTokens = usage?.completion_tokens ?? estimateTokens(text);
  return {
    text,
    promptTokens,
    completionTokens,
    tokensEstimated: !usage,
    latencyMs: Math.round(performance.now() - started),
    stopped,
  };
}

/** Human-readable error text for any thrown value. */
export function errorMessage(err: unknown): string {
  return formatUnknownError(err);
}

export function isAborted(err: unknown, signal?: AbortSignal): boolean {
  return err instanceof LLMError ? err.kind === 'aborted' || Boolean(signal?.aborted) : isAbort(err, signal);
}

/** AbortController with a unique id, handy for keyed in-flight request maps. */
export function createAbort(): { controller: AbortController; id: string } {
  return { controller: new AbortController(), id: uid('r') };
}
