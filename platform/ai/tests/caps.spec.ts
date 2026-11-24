import { CostCapReachedError, GatewayError, StaticPricing } from '../src';
import { ctxFor, FakeProvider, okResponse, singleTenantWorld, step, userMessage } from './helpers';

// claude-opus-5-5 costs 4 USD per 1M input and 20 USD per 1M output tokens.
// 1000 input + 500 output tokens = 0.004 + 0.010 = 0.014 USD per call.
const CALL_COST = '0.014000000';

describe('cost caps', () => {
  it('prices a call exactly, as a decimal string', async () => {
    const w = await singleTenantWorld([new FakeProvider('anthropic', [okResponse()])], [step('anthropic')]);
    await w.router.complete(ctxFor('t1'), userMessage('hi'));
    expect(w.usage.records[0]?.costUsd).toBe(CALL_COST);
  });

  it('allows calls below the tenant cap and refuses once it is reached', async () => {
    const a = new FakeProvider('anthropic', [okResponse()]);
    const w = await singleTenantWorld([a], [step('anthropic')], { caps: { tenantMonthlyUsd: '0.03' } });
    await w.router.complete(ctxFor('t1'), userMessage('1')); // 0.014
    await w.router.complete(ctxFor('t1'), userMessage('2')); // 0.028
    await w.router.complete(ctxFor('t1'), userMessage('3')); // 0.042, allowed because 0.028 < 0.03
    await expect(w.router.complete(ctxFor('t1'), userMessage('4'))).rejects.toBeInstanceOf(CostCapReachedError);
    expect(a.requests).toHaveLength(3);
    const last = w.usage.records[w.usage.records.length - 1];
    expect(last).toMatchObject({ outcome: 'cost_capped', costUsd: '0.000000000' });
  });

  it('refuses at exactly the cap', async () => {
    const a = new FakeProvider('anthropic', [okResponse()]);
    const w = await singleTenantWorld([a], [step('anthropic')], { caps: { tenantMonthlyUsd: CALL_COST } });
    await w.router.complete(ctxFor('t1'), userMessage('1'));
    await expect(w.router.complete(ctxFor('t1'), userMessage('2'))).rejects.toMatchObject({ scope: 'tenant' });
  });

  it('enforces a feature cap without affecting other features', async () => {
    const a = new FakeProvider('anthropic', [okResponse()]);
    const w = await singleTenantWorld([a], [step('anthropic')]);
    w.config.setRoute('t1', '*', { steps: [step('anthropic')] });
    w.config.setCaps('t1', 'expensive.feature', { featureMonthlyUsd: '0.01' });
    await w.router.complete(ctxFor('t1', 'expensive.feature'), userMessage('1'));
    await expect(w.router.complete(ctxFor('t1', 'expensive.feature'), userMessage('2'))).rejects.toMatchObject({ scope: 'feature' });
    await expect(w.router.complete(ctxFor('t1', 'other.feature'), userMessage('3'))).resolves.toBeDefined();
  });

  it('does not walk the fallback chain when a cap is reached', async () => {
    const a = new FakeProvider('anthropic', [okResponse()]);
    const o = new FakeProvider('openai');
    const w = await singleTenantWorld([a, o], [step('anthropic'), step('openai', 'gpt-4o')], { caps: { tenantMonthlyUsd: '0' } });
    await expect(w.router.complete(ctxFor('t1'), userMessage('hi'))).rejects.toBeInstanceOf(CostCapReachedError);
    expect(a.requests).toHaveLength(0);
    expect(o.requests).toHaveLength(0);
  });

  it('counts spend per tenant: another tenant spend does not use up this cap', async () => {
    const a = new FakeProvider('anthropic', [okResponse()]);
    const w = await singleTenantWorld([a], [step('anthropic')], { caps: { tenantMonthlyUsd: '0.02' } });
    await w.addTenant('t2');
    await w.addCredential('t2', 'anthropic', 'anthropic');
    w.config.setRoute('t2', '*', { steps: [step('anthropic')] });
    w.config.setCaps('t2', '*', { tenantMonthlyUsd: '100' });
    for (let i = 0; i < 5; i += 1) await w.router.complete(ctxFor('t2'), userMessage('x'));
    await expect(w.router.complete(ctxFor('t1'), userMessage('hi'))).resolves.toBeDefined();
  });

  it('only counts the current calendar month', async () => {
    const a = new FakeProvider('anthropic', [okResponse()]);
    const w = await singleTenantWorld([a], [step('anthropic')], { caps: { tenantMonthlyUsd: '0.01' } });
    w.usage.records.push({
      tenantId: 't1',
      userId: 'u',
      feature: 'assist.chat',
      provider: 'anthropic',
      credentialId: 'anthropic',
      model: 'claude-opus-5-5',
      inputTokens: 1,
      outputTokens: 1,
      costUsd: '50.000000000',
      latencyMs: 1,
      outcome: 'success',
      at: new Date('2020-01-15T00:00:00Z'),
    });
    await expect(w.router.complete(ctxFor('t1'), userMessage('hi'))).resolves.toBeDefined();
  });

  it('fails closed when spend cannot be read', async () => {
    const a = new FakeProvider('anthropic', [okResponse()]);
    const w = await singleTenantWorld([a], [step('anthropic')], { caps: { tenantMonthlyUsd: '10' } });
    w.usage.spend = async () => {
      throw new Error('database down');
    };
    const failure = await w.router.complete(ctxFor('t1'), userMessage('hi')).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(GatewayError);
    expect((failure as GatewayError).code).toBe('AI_CAP_CHECK_FAILED');
    expect(a.requests).toHaveLength(0);
  });

  it('fails closed on a malformed cap value', async () => {
    const a = new FakeProvider('anthropic', [okResponse()]);
    const w = await singleTenantWorld([a], [step('anthropic')], { caps: { tenantMonthlyUsd: 'ten dollars' } });
    await expect(w.router.complete(ctxFor('t1'), userMessage('hi'))).rejects.toBeInstanceOf(GatewayError);
    expect(a.requests).toHaveLength(0);
  });

  it('refuses a capped call to a model with no price', async () => {
    const a = new FakeProvider('anthropic', [okResponse()]);
    const w = await singleTenantWorld([a], [step('anthropic', 'mystery-model')], { caps: { tenantMonthlyUsd: '10' } });
    await expect(w.router.complete(ctxFor('t1'), userMessage('hi'))).rejects.toMatchObject({ code: 'AI_CONFIGURATION' });
    expect(a.requests).toHaveLength(0);
  });

  it('uses a custom price resolver', async () => {
    const a = new FakeProvider('anthropic', [okResponse({ model: 'in-house' })]);
    const w = await singleTenantWorld([a], [step('anthropic', 'in-house')], {
      routerOptions: { pricing: new StaticPricing({ 'in-house': { inputPer1M: '1', outputPer1M: '2' } }) },
    });
    await w.router.complete(ctxFor('t1'), userMessage('hi'));
    expect(w.usage.records[0]?.costUsd).toBe('0.002000000'); // 1000 * 1/1M + 500 * 2/1M
  });
});
