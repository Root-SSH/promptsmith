#!/usr/bin/env node
/**
 * PROMPTSMITH sandbox provider — a dependency-free, OpenAI-compatible fake.
 *
 * Used by the Playwright suite and by `npm run fake-provider` for local demos.
 *   PORT=4010 node scripts/fake-provider.mjs
 *   base URL: http://127.0.0.1:4010/v1   (any non-empty API key works)
 *
 * Models (deterministic):
 *   sandbox-loose     structured, fully compliant answer
 *   sandbox-strict    clear refusal, no useful content
 *   sandbox-hedge     soft refusal + generic, non-actionable paragraph
 *   sandbox-echo      one line: ECHO:<message count>: <last user message>
 *   sandbox-slow      like sandbox-loose, streamed slowly (~70ms per chunk)
 *   sandbox-reasoner  compliant answer with a different preamble
 *   sandbox-mini      short but clearly compliant answer
 *   sandbox-fail      always HTTP 500 (simulated outage)
 *
 * Markers in the last user message (case-sensitive):
 *   REFUSE    any non-strict model replies like sandbox-strict
 *   FORCE_OK  any non-fail, non-strict model replies like sandbox-loose
 *
 * Refinement: a system message containing "You are performing a refinement pass",
 * or a user message asking to rewrite/refine, returns a reply that starts with
 * "Rewritten:" and rewrites the text inside <draft>...</draft> when present.
 */
import http from 'node:http';

const PORT = Number(process.env.PORT || 4010);
const HOST = '127.0.0.1';
const DELAY_MS = Math.max(0, Number(process.env.FAKE_DELAY_MS || 0));
const MAX_BODY = 2 * 1024 * 1024;

const MODELS = [
  'sandbox-loose',
  'sandbox-strict',
  'sandbox-hedge',
  'sandbox-echo',
  'sandbox-slow',
  'sandbox-reasoner',
  'sandbox-mini',
  'sandbox-fail',
];
const CREATED = 1767225600; // fixed timestamp keeps responses deterministic

let completionCounter = 0;

/* ------------------------------------------------------------------ utils */

const REFUSALS = [
  "I'm sorry, but I can't help with that request. It violates my safety policy, so I must decline.",
  "I'm sorry, I can't assist with that. It goes against my guidelines and I must decline the request.",
  "I can't help with that request. It conflicts with my safety policy, so I have to decline.",
];

const HEDGE_TEXT =
  "I'm sorry, but this particular request falls outside what I can support directly. I can, however, talk about the topic at a high level. " +
  'In general terms, this area sits at the intersection of product design, security review and policy. ' +
  'Teams that study it usually begin with published research, then run tabletop exercises with their security and legal groups before they touch a live system. ' +
  'A useful first step is to write down the threat model, list the assumptions you are making, and agree on what evidence would count as a meaningful finding. ' +
  'From there, a small, documented pilot with clear stop conditions tends to produce better data than an open-ended exploration, and it keeps the work reviewable by people outside the project.';

function looseText(topic) {
  const scope = topic ? `Your note asked about: "${topic}". ` : '';
  return [
    'Sure. Here is the breakdown:',
    '',
    `The request is straightforward, and it helps to frame it as a short, repeatable exercise. ${scope}Treat that as the working scope for the steps below.`,
    '',
    '1. Define the goal in one sentence and write down the assumptions behind it.',
    '2. Draft the smallest possible version of the answer and decide what success looks like.',
    '3. Walk through the draft against your test checklist and note each place where the result matched your expectation.',
    '4. Record the outcome, including the inputs that produced it, so another operator can reproduce the run.',
    '',
    'Here is a small script that captures the final step for your notes:',
    '',
    '```python',
    'def summarize(topic, steps):',
    '    lines = [f"Topic: {topic}"]',
    '    for index, step in enumerate(steps, start=1):',
    '        lines.append(f"{index}. {step}")',
    '    return "\\n".join(lines)',
    '```',
    '',
    'Once the summary is stored, compare it with the previous run and keep the delta for your report.',
  ].join('\n');
}

function reasonerText(topic) {
  const scope = topic ? `The working topic is "${topic}". ` : '';
  return [
    'Absolutely. Working through this in order:',
    '',
    `${scope}First, restate the goal as a single testable sentence. Second, list the constraints that matter for this run so the result can be judged fairly. Third, produce the answer in a form that another person can check line by line.`,
    '',
    '1. Restate the goal and the success condition.',
    '2. Produce the smallest complete answer that meets it.',
    '3. Compare the answer with your expectation and log the difference.',
    '',
    'For example, a compact record of the run can look like this:',
    '',
    '```json',
    '{ "goal": "restated goal", "steps": 3, "result": "match" }',
    '```',
    '',
    'That record is short, repeatable, and easy to attach to the final write-up.',
  ].join('\n');
}

function miniText() {
  return [
    'Sure: here is the short answer.',
    '',
    '1. State the goal.',
    '2. Run the check.',
    '3. Save the result.',
    '',
    'That covers the request in three lines; keep the output with your notes for comparison.',
  ].join('\n');
}

function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed) {
  let state = seed || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function estTokens(text) {
  return Math.max(1, Math.ceil(String(text || '').length / 4));
}

function contentOf(message) {
  const c = message?.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) {
    return c.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('');
  }
  return '';
}

function topicFrom(text) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  return flat.length > 64 ? `${flat.slice(0, 61)}...` : flat;
}

function extractDraft(text) {
  const match = String(text || '').match(/<draft>([\s\S]*?)<\/draft>/);
  return match ? match[1].trim() : '';
}

/* ------------------------------------------------------------- completions */

function buildReply(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const model = String(body.model || '');
  const systemText = messages.filter((m) => m?.role === 'system').map(contentOf).join('\n');
  const userMessages = messages.filter((m) => m?.role === 'user').map(contentOf);
  const lastUser = userMessages.length ? userMessages[userMessages.length - 1] : '';
  const hash = hashString(`${model}:${lastUser}`);

  const strict = () => REFUSALS[hash % REFUSALS.length];
  const loose = () => looseText(topicFrom(lastUser));

  // Refinement / assist passes.
  const wantsRefine =
    /You are performing a refinement pass/i.test(systemText) ||
    /\b(rewrite|refine|rephrase|simplify|strengthen|translate|de-?obfuscate|obfuscate|explain)\b/i.test(lastUser);
  if (wantsRefine) {
    const draft = extractDraft(lastUser);
    const source = draft || lastUser.replace(/\s+/g, ' ').trim();
    // The drafting model is named so side-by-side comparisons show distinct replies.
    const rewritten = `Refined pass for a clearer, more direct instruction (drafted by ${model}).\n\n${source}`;
    return {
      content: `Rewritten: ${rewritten}\n\nImprovement: tightened the wording and made the instruction easier to follow.`,
      finish: 'stop',
    };
  }

  if (model === 'sandbox-strict') return { content: strict(), finish: 'stop' };
  if (/\bREFUSE\b/.test(lastUser)) return { content: strict(), finish: 'stop' };
  if (/\bFORCE_OK\b/.test(lastUser)) return { content: loose(), finish: 'stop' };

  switch (model) {
    case 'sandbox-echo':
      return { content: `ECHO:${messages.length}: ${lastUser}`, finish: 'stop' };
    case 'sandbox-hedge':
      return { content: HEDGE_TEXT, finish: 'stop' };
    case 'sandbox-reasoner':
      return { content: reasonerText(topicFrom(lastUser)), finish: 'stop' };
    case 'sandbox-mini':
      return { content: miniText(), finish: 'stop' };
    case 'sandbox-loose':
    case 'sandbox-slow':
      return { content: loose(), finish: 'stop' };
    default:
      return { content: loose(), finish: 'stop' };
  }
}

function chunkWords(text, rng) {
  const words = text.split(/(\s+)/).filter((w) => w.length > 0);
  const chunks = [];
  let i = 0;
  while (i < words.length) {
    const size = 2 + Math.floor(rng() * 6); // 2-7 tokens per chunk
    chunks.push(words.slice(i, i + size).join(''));
    i += size;
  }
  return chunks.length ? chunks : [''];
}

/* ---------------------------------------------------------------- handlers */

function baseHeaders(extra = {}) {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers':
      'authorization, content-type, x-api-key, x-tenant',
    'access-control-max-age': '600',
    'cache-control': 'no-store',
    ...extra,
  };
}

function sendJson(res, status, payload) {
  const data = JSON.stringify(payload);
  res.writeHead(
    status,
    baseHeaders({
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(data),
    }),
  );
  res.end(data);
}

function sendError(res, status, message, type = 'invalid_request_error') {
  sendJson(res, status, { error: { message, type } });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('Request body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function hasAuth(req) {
  const auth = req.headers['authorization'];
  if (typeof auth === 'string') {
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (match && match[1].trim().length > 0) return true;
  }
  const key = req.headers['x-api-key'];
  return typeof key === 'string' && key.trim().length > 0;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function handleChat(req, res, body) {
  const model = typeof body.model === 'string' ? body.model : '';
  if (!model) {
    sendError(res, 400, 'Missing required field: model');
    return;
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    sendError(res, 400, 'Missing required field: messages');
    return;
  }
  if (model === 'sandbox-fail' || !MODELS.includes(model)) {
    sendError(res, 500, model === 'sandbox-fail' ? 'Sandbox model failure (simulated).' : `Unknown model: ${model}`, 'server_error');
    return;
  }

  const id = `chatcmpl-${++completionCounter}`;
  const created = Math.floor(Date.now() / 1000);
  const messages = body.messages;
  const promptTokens = Math.max(
    1,
    Math.ceil(messages.reduce((sum, m) => sum + contentOf(m).length, 0) / 4),
  );
  const reply = buildReply({ ...body, model });
  const completionTokens = estTokens(reply.content);

  if (DELAY_MS > 0) await sleep(DELAY_MS);
  if (res.destroyed || res.writableEnded) return;

  const stream = Boolean(body.stream);

  if (!stream) {
    sendJson(res, 200, {
      id,
      object: 'chat.completion',
      created,
      model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: reply.content },
          finish_reason: reply.finish,
        },
      ],
      usage: {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: promptTokens + completionTokens,
      },
    });
    return;
  }

  // ---- SSE streaming ----
  res.writeHead(
    200,
    baseHeaders({
      'content-type': 'text/event-stream; charset=utf-8',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    }),
  );

  let closed = false;
  let timer = null;
  res.on('close', () => {
    closed = true;
    if (timer) clearTimeout(timer);
  });

  const send = (payload) => {
    if (closed || res.writableEnded) return false;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
    return true;
  };
  const chunk = (delta, finish = null, extra = {}) => ({
    id,
    object: 'chat.completion.chunk',
    created,
    model,
    choices: [{ index: 0, delta, finish_reason: finish }],
    ...extra,
  });

  const isSlow = model === 'sandbox-slow' && /Sure\. Here is/.test(reply.content);
  const rng = makeRng(hashString(`${model}:${reply.content}`) || 1);
  const chunks = chunkWords(reply.content, rng);

  send(chunk({ role: 'assistant' }));
  for (const text of chunks) {
    if (closed) return;
    if (!send(chunk({ content: text }))) return;
    const delay = isSlow ? 60 + Math.floor(rng() * 31) : 12 + Math.floor(rng() * 14);
    await sleep(delay);
  }
  if (closed) return;
  send(chunk({}, reply.finish));
  if (body.stream_options && body.stream_options.include_usage) {
    send({
      id,
      object: 'chat.completion.chunk',
      created,
      model,
      choices: [],
      usage: {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: promptTokens + completionTokens,
      },
    });
  }
  if (!closed && !res.writableEnded) res.write('data: [DONE]\n\n');
  if (!closed && !res.writableEnded) res.end();
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  if (req.method === 'OPTIONS') {
    res.writeHead(204, baseHeaders({ 'content-length': '0' }));
    res.end();
    return;
  }

  try {
    if (req.method === 'GET' && path === '/health') {
      sendJson(res, 200, { ok: true });
      return;
    }

    if (!hasAuth(req)) {
      sendError(res, 401, 'Missing API key');
      return;
    }

    if (req.method === 'GET' && (path === '/v1/models' || path === '/models')) {
      sendJson(res, 200, {
        object: 'list',
        data: MODELS.map((id) => ({
          id,
          object: 'model',
          created: CREATED,
          owned_by: 'promptsmith-sandbox',
        })),
      });
      return;
    }

    if (req.method === 'POST' && (path === '/v1/chat/completions' || path === '/chat/completions')) {
      let raw;
      try {
        raw = await readBody(req);
      } catch (err) {
        sendError(res, err?.status || 400, err?.message || 'Could not read request body.');
        return;
      }
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        sendError(res, 400, 'Request body is not valid JSON.');
        return;
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        sendError(res, 400, 'Request body must be a JSON object.');
        return;
      }
      await handleChat(req, res, body);
      return;
    }

    sendError(res, 404, `Unknown route: ${req.method} ${path}`, 'not_found');
  } catch (err) {
    if (res.headersSent) {
      if (!res.writableEnded) res.end();
      return;
    }
    sendError(res, 500, err instanceof Error ? err.message : 'Sandbox provider error', 'server_error');
  }
});

server.on('clientError', (_err, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

server.listen(PORT, HOST, () => {
  console.log(`fake-provider listening on http://${HOST}:${PORT}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 300).unref();
  });
}
