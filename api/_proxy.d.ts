import type { IncomingMessage, ServerResponse } from 'node:http';

export function readBody(req: IncomingMessage, limit?: number): Promise<string>;
export function proxyHandler(
  req: { method?: string; body?: unknown },
  res: ServerResponse,
): Promise<void>;
