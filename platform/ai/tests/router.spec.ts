import { AllProvidersFailedError, GatewayError, ProviderError, RoutingNotConfiguredError } from '../src';
import type { StreamEvent } from '../src';
import { ctxFor, err, FakeProvider, makeWorld, okResponse, singleTenantWorld, step, toolCall, userMessage } from './helpers';

describe('router fallback and retry', () => {
  it('returns the primary answer and logs one usage record', async () => {
    const a = new FakeProvider('anthropic', [okResponse({ text: 'hello' })]);
    const w = await singleTenantWorld([a], [step('anthropic')]);
    const res = await w.router.complete(ctxFor('t1'), userMessage('hi'));
    expect(res.text).toBe('hello');
    expect(w.usage.records).toHaveLength(1);
    expect(w.usage.records[0]?.outcome).toBe('success');
  });

  it('opens the stored API key and passes it to the provider only as plaintext in memory', async () => {
    const a = new FakeProvider('anthropic');
    const w = await singleTenantWorld([a], [step('anthropic')]);
    await w.router.complete(ctxFor('t1'), userMessage('hi'));
    expect(a.contexts[0]?.apiKey).toBe('secret-key-of-t1-anthropic');
  });

  it('falls back to the next step when the primary keeps failing with a server error', async () => {
    const a = new FakeProvider('anthropic', [err('server')]);
    const o = new FakeProvider('openai', [okResponse({ text: 'from openai', model: 'gpt-4o' })]);
    const w = await singleTenantWorld([a, o], [step('anthropic'), step('openai', 'gpt-4o')]);
    const res = await w.router.complete(ctxFor('t1'), userMessage('hi'));
    expect(res.text).toBe('from openai');
    expect(a.requests).toHaveLength(3); // first attempt plus two retries
    expect(w.usage.records.map((r) => r.outcome)).toEqual(['error', 'error', 'error', 'success']);
  });

  it('retries a rate limit, honouring retry-after, then succeeds on the same step', async () => {
    const a = new FakeProvider('anthropic', [err('rate_limit', 'anthropic', 1200), okResponse()]);
    const w = await singleTenantWorld([a], [step('anthropic')]);
    const res = await w.router.complete(ctxFor('t1'), userMessage('hi'));
    expect(res.text).toBe('ok');
    expect(a.requests).toHaveLength(2);
    expect(w.sleeps).toEqual([1200]);
    expect(w.usage.records[0]?.outcome).toBe('rate_limited');
  });

  it('uses exponential backoff without retry-after', async () => {
    const a = new FakeProvider('anthropic', [err('network'), err('network'), okResponse()]);
    const w = await singleTenantWorld([a], [step('anthropic')]);
    await w.router.complete(ctxFor('t1'), userMessage('hi'));
    expect(w.sleeps).toEqual([500, 1000]);
  });

  it('does not retry or fall back on a bad request', async () => {
    const a = new FakeProvider('anthropic', [err('bad_request')]);
    const o = new FakeProvider('openai');
    const w = await singleTenantWorld([a, o], [step('anthropic'), step('openai', 'gpt-4o')]);
    await expect(w.router.complete(ctxFor('t1'), userMessage('hi'))).rejects.toMatchObject({ kind: 'bad_request' });
    expect(a.requests).toHaveLength(1);
    expect(o.requests).toHaveLength(0);
  });

  it('falls back immediately, without retry, on an authentication error', async () => {
    const a = new FakeProvider('anthropic', [err('auth')]);
    const o = new FakeProvider('openai', [okResponse({ text: 'second' })]);
    const w = await singleTenantWorld([a, o], [step('anthropic'), step('openai', 'gpt-4o')]);
    const res = await w.router.complete(ctxFor('t1'), userMessage('hi'));
    expect(res.text).toBe('second');
    expect(a.requests).toHaveLength(1);
  });

  it('honours a per route retry limit of zero', async () => {
    const a = new FakeProvider('anthropic', [err('server')]);
    const w = await singleTenantWorld([a], [step('anthropic')], { retry: { maxRetries: { server: 0 } } });
    await expect(w.router.complete(ctxFor('t1'), userMessage('hi'))).rejects.toBeInstanceOf(AllProvidersFailedError);
    expect(a.requests).toHaveLength(1);
  });

  it('times out a hanging provider and falls back', async () => {
    const a = new FakeProvider('anthropic', ['hang']);
    const o = new FakeProvider('openai', [okResponse({ text: 'late but fine' })]);
    const w = await singleTenantWorld([a, o], [step('anthropic'), step('openai', 'gpt-4o')], {
      timeoutMs: 20,
      retry: { maxRetries: { timeout: 0 } },
    });
    const res = await w.router.complete(ctxFor('t1'), userMessage('hi'));
    expect(res.text).toBe('late but fine');
    expect(w.usage.records[0]?.outcome).toBe('timeout');
    expect(a.contexts[0]?.signal?.aborted).toBe(true);
  });

  it('throws AllProvidersFailedError when the whole chain fails', async () => {
    const a = new FakeProvider('anthropic', [err('server')]);
    const o = new FakeProvider('openai', [err('timeout', 'openai')]);
    const w = await singleTenantWorld([a, o], [step('anthropic'), step('openai', 'gpt-4o')]);
    const failure = await w.router.complete(ctxFor('t1'), userMessage('hi')).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(AllProvidersFailedError);
    expect((failure as AllProvidersFailedError).attempts).toBe(3 + 2);
  });

  it('skips steps whose credential is inactive or missing', async () => {
    const o = new FakeProvider('openai', [okResponse({ text: 'only openai' })]);
    const a = new FakeProvider('anthropic');
    const w = await singleTenantWorld([a, o], [step('anthropic'), step('missing'), step('openai', 'gpt-4o')]);
    await w.addCredential('t1', 'anthropic', 'anthropic', { active: false });
    const res = await w.router.complete(ctxFor('t1'), userMessage('hi'));
    expect(res.text).toBe('only openai');
    expect(a.requests).toHaveLength(0);
  });

  it('skips a provider that cannot do tools when the request carries tools', async () => {
    const g = new FakeProvider('gemini', [okResponse({ text: 'no tools here' })], false);
    const a = new FakeProvider('anthropic', [okResponse({ text: 'tool call', toolCalls: [toolCall('create_batch')], finishReason: 'tool_call' })]);
    const w = await singleTenantWorld([g, a], [step('gemini', 'gemini-2.0-flash'), step('anthropic')]);
    const res = await w.router.complete(ctxFor('t1'), {
      ...userMessage('create a batch'),
      tools: [{ name: 'create_batch', description: 'Create a batch', inputSchema: { type: 'object' } }],
    });
    expect(g.requests).toHaveLength(0);
    expect(res.toolCalls[0]?.name).toBe('create_batch');
    expect(a.requests[0]?.tools).toHaveLength(1);
  });

  it('refuses a call with no route', async () => {
    const w = await makeWorld([new FakeProvider('anthropic')]);
    await w.addTenant('t1');
    await expect(w.router.complete(ctxFor('t1'), userMessage('hi'))).rejects.toBeInstanceOf(RoutingNotConfiguredError);
  });

  it('refuses a call without tenant or user id', async () => {
    const w = await singleTenantWorld([new FakeProvider('anthropic')], [step('anthropic')]);
    await expect(w.router.complete({ ...ctxFor('t1'), userId: '' }, userMessage('hi'))).rejects.toBeInstanceOf(GatewayError);
    await expect(w.router.complete({ ...ctxFor('t1'), tenantId: '' }, userMessage('hi'))).rejects.toBeInstanceOf(GatewayError);
  });

  it('applies the step model and limits over the request', async () => {
    const a = new FakeProvider('anthropic');
    const w = await singleTenantWorld([a], [{ credentialId: 'anthropic', model: 'claude-haiku-5-5', maxTokens: 321 }]);
    await w.router.complete(ctxFor('t1'), { ...userMessage('hi'), model: 'ignored', maxTokens: 9999 });
    expect(a.requests[0]).toMatchObject({ model: 'claude-haiku-5-5', maxTokens: 321 });
  });
});

describe('tenant isolation', () => {
  it('never lets a tenant use another tenant credential', async () => {
    const a = new FakeProvider('anthropic');
    const w = await makeWorld([a]);
    await w.addTenant('t1');
    await w.addTenant('t2');
    await w.addCredential('t1', 'cred-1', 'anthropic');
    w.config.setRoute('t2', '*', { steps: [{ credentialId: 'cred-1', model: 'claude-opus-5-5' }] });
    await expect(w.router.complete(ctxFor('t2'), userMessage('hi'))).rejects.toBeInstanceOf(AllProvidersFailedError);
    expect(a.requests).toHaveLength(0);
  });

  it('rejects a credential that a faulty store returned for the wrong tenant', async () => {
    const a = new FakeProvider('anthropic');
    const w = await makeWorld([a]);
    await w.addTenant('t1');
    await w.addTenant('t2');
    await w.addCredential('t1', 'cred-1', 'anthropic');
    w.config.setRoute('t2', '*', { steps: [{ credentialId: 'cred-1', model: 'claude-opus-5-5' }] });
    const original = w.config.getCredential.bind(w.config);
    w.config.getCredential = async (_tenant, id) => original('t1', id);
    await expect(w.router.complete(ctxFor('t2'), userMessage('hi'))).rejects.toBeInstanceOf(AllProvidersFailedError);
    expect(a.requests).toHaveLength(0);
  });

  it('keeps routes, usage and keys per tenant', async () => {
    const a = new FakeProvider('anthropic');
    const w = await makeWorld([a]);
    for (const t of ['t1', 't2']) {
      await w.addTenant(t);
      await w.addCredential(t, 'c', 'anthropic');
      w.config.setRoute(t, '*', { steps: [{ credentialId: 'c', model: 'claude-opus-5-5' }] });
    }
    await w.router.complete(ctxFor('t1'), userMessage('hi'));
    await w.router.complete(ctxFor('t2', 'assist.chat', 'user-9'), userMessage('hi'));
    expect(a.contexts.map((c) => c.apiKey)).toEqual(['secret-key-of-t1-c', 'secret-key-of-t2-c']);
    expect(w.usage.records.map((r) => [r.tenantId, r.userId])).toEqual([
      ['t1', 'user-1'],
      ['t2', 'user-9'],
    ]);
  });
});

describe('streaming', () => {
  async function collect(it: AsyncIterable<StreamEvent>): Promise<StreamEvent[]> {
    const out: StreamEvent[] = [];
    for await (const e of it) out.push(e);
    return out;
  }

  it('streams events and logs usage when the stream finishes', async () => {
    const a = new FakeProvider('anthropic', [okResponse({ text: 'streamed' })]);
    const w = await singleTenantWorld([a], [step('anthropic')]);
    const events = await collect(w.router.stream(ctxFor('t1'), userMessage('hi')));
    expect(events.map((e) => e.type)).toEqual(['text_delta', 'done']);
    expect(w.usage.records).toHaveLength(1);
    expect(w.usage.records[0]).toMatchObject({ outcome: 'success', inputTokens: 1000, outputTokens: 500 });
  });

  it('falls back when the primary fails before the first event', async () => {
    const a = new FakeProvider('anthropic', [err('server')]);
    const o = new FakeProvider('openai', [okResponse({ text: 'fallback stream' })]);
    const w = await singleTenantWorld([a, o], [step('anthropic'), step('openai', 'gpt-4o')]);
    const events = await collect(w.router.stream(ctxFor('t1'), userMessage('hi')));
    expect(events[0]).toEqual({ type: 'text_delta', text: 'fallback stream' });
  });

  it('throws, without fallback, when a stream fails after output started', async () => {
    const a = new FakeProvider('anthropic');
    a.streamEvents = [{ type: 'text_delta', text: 'partial' }, { type: 'text_delta', text: '__throw__' }];
    const o = new FakeProvider('openai');
    const w = await singleTenantWorld([a, o], [step('anthropic'), step('openai', 'gpt-4o')]);
    const seen: StreamEvent[] = [];
    await expect(
      (async () => {
        for await (const e of w.router.stream(ctxFor('t1'), userMessage('hi'))) seen.push(e);
      })(),
    ).rejects.toBeInstanceOf(ProviderError);
    expect(seen).toHaveLength(1);
    expect(o.requests).toHaveLength(0);
  });
});
