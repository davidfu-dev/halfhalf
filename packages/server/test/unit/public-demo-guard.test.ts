import { test } from 'node:test';
import assert from 'node:assert/strict';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer } from 'node:http';
import { createScenePayloadGuard, createSlidingWindowLimiter } from '../../src/middleware/public-demo-guard.js';
import { chatComplete, chatCompleteStream, redactSecrets } from '../../src/engine/ai-provider.js';
import { aiRouter } from '../../src/routes/ai.js';

function context(ip: string, markdown?: unknown) {
  const state = { status: 0, body: undefined as unknown, retryAfter: '', next: false };
  const req = { ip, body: { markdown } } as Request;
  const res = {
    setHeader(name: string, value: string) {
      if (name === 'Retry-After') state.retryAfter = value;
      return this;
    },
    status(value: number) { state.status = value; return this; },
    json(value: unknown) { state.body = value; return this; },
  } as unknown as Response;
  const next: NextFunction = () => { state.next = true; };
  return { req, res, next, state };
}

test('sliding window limits each IP and returns a retry interval', () => {
  const limiter = createSlidingWindowLimiter({ windowMs: 60_000, max: 2, message: 'Slow down' });
  for (let i = 0; i < 2; i++) {
    const call = context('192.0.2.1');
    limiter(call.req, call.res, call.next);
    assert.equal(call.state.next, true);
  }
  const blocked = context('192.0.2.1');
  limiter(blocked.req, blocked.res, blocked.next);
  assert.equal(blocked.state.status, 429);
  assert.deepEqual(blocked.state.body, { error: 'Slow down', code: 'RATE_LIMITED' });
  assert.ok(Number(blocked.state.retryAfter) >= 1);
  assert.equal(blocked.state.next, false);
  const other = context('192.0.2.2');
  limiter(other.req, other.res, other.next);
  assert.equal(other.state.next, true);
});

test('expired hits are pruned before limiting', () => {
  const originalNow = Date.now;
  let now = 1_000;
  Date.now = () => now;
  try {
    const limiter = createSlidingWindowLimiter({ windowMs: 1_000, max: 1, message: 'Wait', code: 'CUSTOM' });
    const first = context('ip');
    limiter(first.req, first.res, first.next);
    now = 2_000;
    const second = context('ip');
    limiter(second.req, second.res, second.next);
    assert.equal(second.state.next, true);
    const third = context('ip');
    limiter(third.req, third.res, third.next);
    assert.deepEqual(third.state.body, { error: 'Wait', code: 'CUSTOM' });
  } finally {
    Date.now = originalNow;
  }
});

test('scene guard rejects oversized Markdown and accepts other bodies', () => {
  const guard = createScenePayloadGuard(5);
  const tooLarge = context('ip', '123456');
  guard(tooLarge.req, tooLarge.res, tooLarge.next);
  assert.equal(tooLarge.state.status, 413);
  assert.deepEqual(tooLarge.state.body, {
    error: 'Markdown input exceeds public demo limit (5 chars).', code: 'PAYLOAD_TOO_LARGE',
  });
  for (const markdown of ['12345', 123456, undefined]) {
    const allowed = context('ip', markdown);
    guard(allowed.req, allowed.res, allowed.next);
    assert.equal(allowed.state.next, true);
  }
});

test('single-hop trust proxy makes X-Forwarded-For the limiter key', async () => {
  const app = express();
  app.set('trust proxy', 1);
  app.use(createSlidingWindowLimiter({ windowMs: 60_000, max: 1, message: 'Limited' }));
  app.get('/', (req, res) => res.json({ ip: req.ip }));
  const server = createServer(app).listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/`;
    const request = (ip: string) => fetch(url, { headers: { 'X-Forwarded-For': ip } });
    const first = await request('192.0.2.10');
    assert.equal((await first.json() as { ip: string }).ip, '192.0.2.10');
    assert.equal((await request('192.0.2.10')).status, 429);
    assert.equal((await request('192.0.2.11')).status, 200);
  } finally {
    server.close();
  }
});

test('redacts Bearer and sk secrets in both chat error paths', async () => {
  const secret = 'sk-abcdefghijklmnop';
  assert.equal(redactSecrets(`bearer token_123 and ${secret}`), 'Bearer [REDACTED] and sk-[REDACTED]');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(`Bearer abc.def and ${secret}`, { status: 401 });
  const provider = { endpoint: 'https://api.openai.com/v1/chat/completions', model: 'test' };
  try {
    await assert.rejects(chatComplete(provider, []), (error: Error) =>
      error.message.includes('Bearer [REDACTED]') && !error.message.includes(secret));
    await assert.rejects(chatCompleteStream(provider, [], () => {}), (error: Error) =>
      error.message.includes('sk-[REDACTED]') && !error.message.includes(secret));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AI structurize without configured server key returns the English BYOK 501', async () => {
  const saved = ['HALFHALF_AI_ENDPOINT', 'HALFHALF_AI_MODEL', 'HALFHALF_AI_KEY']
    .map((key) => [key, process.env[key]] as const);
  for (const [key] of saved) delete process.env[key];
  const app = express();
  app.use(express.json());
  app.use('/api', aiRouter);
  const server = createServer(app).listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const response = await fetch(`http://127.0.0.1:${address.port}/api/ai/structurize`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: 'hello' }),
    });
    assert.equal(response.status, 501);
    assert.deepEqual(await response.json(), {
      error: 'AI API key required (BYOK): open AI Settings and enter your own API key to use AI features.',
    });
  } finally {
    server.close();
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
