import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import {
  DecisionNotFoundError,
  DecisionService,
  disposeRulesSandbox,
  publishDecision,
  RulesEvaluationError,
  RulesInputError,
  seedTenantDecisions,
  withTenantSession,
} from '../../src';
import { tryMutation } from '../probes.sql-escape';

const database = useTestDatabase();

/** About half a minute of native work: two nested 30 000-item loops. */
function runaway() {
  return {
    nodes: [
      { id: 'in', type: 'inputNode', name: 'in', position: { x: 0, y: 0 } },
      {
        id: 'calc',
        type: 'expressionNode',
        name: 'calc',
        position: { x: 200, y: 0 },
        content: { expressions: [{ id: 'x', key: 'band', value: 'some([0..30000], some([0..30000], # < 0))' }] },
      },
      { id: 'out', type: 'outputNode', name: 'out', position: { x: 400, y: 0 } },
    ],
    edges: [
      { id: 'e1', sourceId: 'in', targetId: 'calc' },
      { id: 'e2', sourceId: 'calc', targetId: 'out' },
    ],
  };
}

function table(role: string, documentType = '') {
  return {
    nodes: [
      { id: 'in', type: 'inputNode', name: 'in', position: { x: 0, y: 0 } },
      {
        id: 'dt',
        type: 'decisionTableNode',
        name: 'dt',
        position: { x: 200, y: 0 },
        content: {
          hitPolicy: 'first',
          passThrough: true,
          executionMode: 'single',
          inputs: [{ id: 'd', name: 'Document type', field: 'documentType' }],
          outputs: [{ id: 'r', name: 'Role', field: 'approverRole', type: 'string' }],
          rules: [{ _id: 'any', d: documentType, r: `"${role}"` }],
        },
      },
      { id: 'out', type: 'outputNode', name: 'out', position: { x: 400, y: 0 } },
    ],
    edges: [
      { id: 'e1', sourceId: 'in', targetId: 'dt' },
      { id: 'e2', sourceId: 'dt', targetId: 'out' },
    ],
  };
}

describe('decision tables', () => {
  const tenantA = uuidv7();
  const tenantB = uuidv7();
  const input = { documentType: 'purchase-order' };

  beforeEach(async () => {
    await database.reset();
  });
  afterAll(() => disposeRulesSandbox());

  async function publish(tenantId: string, key: string, effectiveFrom: string, role: string) {
    return withTenantSession(database.app, tenantId, (tx) =>
      publishDecision(tx, { tenantId, decisionKey: key, effectiveFrom, content: table(role) }),
    );
  }

  it('picks the newest version effective on the as-of date', async () => {
    expect(await publish(tenantA, 'approval.routing', '2026-01-01', 'v1')).toEqual({ version: 1 });
    expect(await publish(tenantA, 'approval.routing', '2026-06-01', 'v2')).toEqual({ version: 2 });
    const decisions = new DecisionService(database.app).forTenant(tenantA);

    const early = await decisions.evaluate('approval.routing', input, '2026-03-15');
    expect(early).toMatchObject({ decisionKey: 'approval.routing', version: 1 });
    expect(early.result.approverRole).toBe('v1');
    expect((await decisions.evaluate('approval.routing', input, '2026-06-01')).version).toBe(2);
    expect(
      (await decisions.evaluate('approval.routing', input, '2030-01-01')).result.approverRole,
    ).toBe('v2');
    await expect(
      decisions.evaluate('approval.routing', input, '2025-12-31'),
    ).rejects.toBeInstanceOf(DecisionNotFoundError);
  });

  it('requires a later effective date for a new version', async () => {
    await publish(tenantA, 'approval.routing', '2026-06-01', 'v1');
    await expect(publish(tenantA, 'approval.routing', '2026-06-01', 'v2')).rejects.toBeInstanceOf(
      RulesInputError,
    );
    await expect(publish(tenantA, 'approval.routing', '2026-01-01', 'v2')).rejects.toBeInstanceOf(
      RulesInputError,
    );
  });

  it('keeps one tenant from evaluating or writing for another', async () => {
    await publish(tenantA, 'approval.routing', '2026-01-01', 'a-only');
    const asB = new DecisionService(database.app).forTenant(tenantB);
    await expect(asB.evaluate('approval.routing', input, '2026-03-01')).rejects.toBeInstanceOf(
      DecisionNotFoundError,
    );
    // A row for tenant A written in tenant B's session fails the policy check.
    await expect(
      withTenantSession(database.app, tenantB, (tx) =>
        publishDecision(tx, {
          tenantId: tenantA,
          decisionKey: 'approval.routing',
          effectiveFrom: '2027-01-01',
          content: table('x'),
        }),
      ),
    ).rejects.toThrow();
  });

  it('refuses update and delete for the runtime role', async () => {
    await publish(tenantA, 'approval.routing', '2026-01-01', 'v1');
    expect(await tryMutation(database.app, tenantA, 'update')).toMatch(/permission denied/);
    expect(await tryMutation(database.app, tenantA, 'delete')).toMatch(/permission denied/);
    const decisions = new DecisionService(database.app).forTenant(tenantA);
    expect((await decisions.evaluate('approval.routing', input, '2026-02-01')).version).toBe(1);
  });

  it('seeds the sample templates once for a new tenant', async () => {
    expect(await seedTenantDecisions(database.app, tenantA)).toEqual({ inserted: 2 });
    expect(await seedTenantDecisions(database.app, tenantA)).toEqual({ inserted: 0 });
    const decisions = new DecisionService(database.app).forTenant(tenantA);
    const routed = await decisions.evaluate(
      'approval.routing',
      { documentType: 'purchase-order', branchCode: 'MAIN', amount: '20000.0000' },
      '2026-11-16',
    );
    expect(routed.result).toMatchObject({ approverRole: 'company-manager', amount: '20000.0000' });
    const policy = await decisions.evaluate(
      'date.policy',
      { transactionType: 'sales-invoice' },
      '2026-11-16',
    );
    expect(policy.result).toMatchObject({ backdateNeedsApproval: true });
  });

  it('refuses to publish a table whose cell does not parse', async () => {
    const content = table('v1', "'purchase-order");
    await expect(
      withTenantSession(database.app, tenantA, (tx) =>
        publishDecision(tx, { tenantId: tenantA, decisionKey: 'approval.routing', effectiveFrom: '2026-01-01', content }),
      ),
    ).rejects.toThrow(/rule 1, column "Document type".*does not parse/);
  });

  it('stops a runaway table at the timeout and answers the next evaluation', async () => {
    await publish(tenantA, 'approval.routing', '2026-01-01', 'v1');
    await withTenantSession(database.app, tenantA, (tx) =>
      publishDecision(tx, { tenantId: tenantA, decisionKey: 'runaway', effectiveFrom: '2026-01-01', content: runaway() }),
    );
    const decisions = new DecisionService(database.app, { timeoutMs: 500 }).forTenant(tenantA);
    const failure = await decisions.evaluate('runaway', {}, '2026-02-01').catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(RulesEvaluationError);
    expect(failure).toMatchObject({ code: 'rules_evaluation', reason: 'timeout' });
    expect((failure as Error).message).toMatch(/^Decision runaway version 1:/);
    const next = await decisions.evaluate('approval.routing', input, '2026-02-01');
    expect(next.result.approverRole).toBe('v1');
  });
});
