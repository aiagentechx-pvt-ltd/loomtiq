import { ctxFor, err, FakeProvider, okResponse, singleTenantWorld, step } from './helpers';

describe('usage log', () => {
  it('records tenant, user, feature, provider, model, tokens, cost, latency and outcome', async () => {
    const a = new FakeProvider('anthropic', [okResponse({ latencyMs: 42 })]);
    const w = await singleTenantWorld([a], [step('anthropic')]);
    await w.router.complete(ctxFor('t1', 'assist.chat', 'user-7'), { messages: [{ role: 'user', content: 'hello' }] });
    expect(w.usage.records[0]).toMatchObject({
      tenantId: 't1',
      userId: 'user-7',
      feature: 'assist.chat',
      provider: 'anthropic',
      credentialId: 'anthropic',
      model: 'claude-opus-5-5',
      inputTokens: 1000,
      outputTokens: 500,
      costUsd: '0.014000000',
      latencyMs: 42,
      outcome: 'success',
      requestId: 'req-1',
    });
    expect(w.usage.records[0]?.at).toBeInstanceOf(Date);
  });

  it('stores no prompt or completion text', async () => {
    const a = new FakeProvider('anthropic', [okResponse({ text: 'COMPLETION-TEXT-XYZ' })]);
    const w = await singleTenantWorld([a], [step('anthropic')]);
    await w.router.complete(ctxFor('t1'), { messages: [{ role: 'user', content: 'PROMPT-TEXT-XYZ' }] });
    const stored = JSON.stringify(w.usage.records);
    expect(stored).not.toContain('PROMPT-TEXT-XYZ');
    expect(stored).not.toContain('COMPLETION-TEXT-XYZ');
  });

  it('writes one record per attempt, with the error kind of failed ones', async () => {
    const a = new FakeProvider('anthropic', [err('rate_limit'), okResponse()]);
    const w = await singleTenantWorld([a], [step('anthropic')]);
    await w.router.complete(ctxFor('t1'), { messages: [{ role: 'user', content: 'x' }] });
    expect(w.usage.records.map((r) => [r.outcome, r.errorKind])).toEqual([
      ['rate_limited', 'rate_limit'],
      ['success', undefined],
    ]);
    expect(w.usage.records[0]).toMatchObject({ inputTokens: 0, costUsd: '0.000000000' });
  });

  it('does not let a failing usage log hide the model answer', async () => {
    const a = new FakeProvider('anthropic', [okResponse({ text: 'still here' })]);
    const seen: unknown[] = [];
    const w = await singleTenantWorld([a], [step('anthropic')], { routerOptions: { onLogError: (e) => seen.push(e) } });
    w.usage.append = async () => {
      throw new Error('log down');
    };
    const res = await w.router.complete(ctxFor('t1'), { messages: [{ role: 'user', content: 'x' }] });
    expect(res.text).toBe('still here');
    expect(seen).toHaveLength(1);
  });
});
