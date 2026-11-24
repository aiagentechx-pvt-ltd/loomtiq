import { createDatabase, createPool, uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import type { Pool } from 'pg';
import {
  currentWorkflowId,
  getEvent,
  migrateJobsSchema,
  registerStep,
  registerWorkflow,
  retrieveWorkflow,
  setEvent,
  startJobs,
  startWorkflow,
  stopJobs,
  tenantTransaction,
  workflowIdFor,
  type JobScope,
  type JobsIdentity,
} from '../../src';
import {
  appCanCreateInDbos,
  countReceipts,
  createReceiptTable,
  dbosDatabaseTables,
  executionsByWorkflow,
  recordReceipt,
} from '../probes.sql-escape';

const database = useTestDatabase();
const identity: JobsIdentity = {
  applicationName: 'test-api',
  applicationVersion: 'test-workflows-1',
  executorId: 'test-api',
};

let pool: Pool;
let receiptWorkflow: (scope: JobScope) => Promise<number>;
let visibilityWorkflow: (scope: JobScope) => Promise<{ scoped: number; unscoped: number }>;
let interruptedWorkflow: (scope: JobScope) => Promise<string>;
// While true, the interrupted workflow hangs after its write, as a crashed process would.
let hang = true;

function register(): void {
  const write = tenantTransaction('recordReceipt', recordReceipt);
  const countScoped = tenantTransaction('countScoped', (tx) => countReceipts(tx));
  // A plain step that never applies the tenant scope.
  const countUnscoped = registerStep(() => countReceipts(createDatabase(pool)), {
    name: 'countUnscoped',
  });
  const writeOnce = (scope: JobScope) => write(scope, currentWorkflowId());
  receiptWorkflow = registerWorkflow((scope: JobScope) => writeOnce(scope), { name: 'receipt' });
  visibilityWorkflow = registerWorkflow(
    async (scope: JobScope) => ({
      scoped: await countScoped(scope),
      unscoped: await countUnscoped(),
    }),
    { name: 'visibility' },
  );
  interruptedWorkflow = registerWorkflow(
    async (scope: JobScope) => {
      await writeOnce(scope);
      await setEvent('status', 'written');
      if (hang) await new Promise<never>(() => undefined);
      return 'done';
    },
    { name: 'interrupted' },
  );
}

function scopeFor(tenantId: string): JobScope {
  return { tenantId, userId: uuidv7() };
}

describe('jobs runtime', () => {
  const tenantA = uuidv7();
  const tenantB = uuidv7();

  beforeAll(async () => {
    await migrateJobsSchema(database.adminUrl);
    await createReceiptTable(database.adminUrl);
    pool = createPool(database.appUrl);
    await startJobs({ pool, register, identity });
  });

  afterAll(async () => {
    await stopJobs();
    await pool.end();
  });

  it('keeps system tables in dbos and gives the runtime role no DDL there', async () => {
    const tables = await dbosDatabaseTables(database.adminUrl);
    expect(tables).toContain('workflow_status');
    expect(tables).toContain('transaction_completion');
    await expect(appCanCreateInDbos(database.appUrl)).resolves.toBe(false);
  });

  it('writes the tenant row once when the same workflow id runs again', async () => {
    const workflowID = workflowIdFor('receipt', `once-${uuidv7()}`);
    const first = await startWorkflow(receiptWorkflow, { workflowID })(scopeFor(tenantA));
    const second = await startWorkflow(receiptWorkflow, { workflowID })(scopeFor(tenantA));
    await expect(first.getResult()).resolves.toBe(1);
    await expect(second.getResult()).resolves.toBe(1);
    expect((await executionsByWorkflow(database.adminUrl))[workflowID]).toBe(1);
  });

  it('shows a step only its own tenant, and nothing without the scope', async () => {
    const workflowID = workflowIdFor('receipt', `iso-${uuidv7()}`);
    await (await startWorkflow(receiptWorkflow, { workflowID })(scopeFor(tenantA))).getResult();
    const a = await (
      await startWorkflow(visibilityWorkflow, { workflowID: `visibility:a-${uuidv7()}` })(
        scopeFor(tenantA),
      )
    ).getResult();
    const b = await (
      await startWorkflow(visibilityWorkflow, { workflowID: `visibility:b-${uuidv7()}` })(
        scopeFor(tenantB),
      )
    ).getResult();
    expect(a.scoped).toBeGreaterThan(0);
    expect(b.scoped).toBe(0);
    expect(a.unscoped).toBe(0);
  });

  it('rejects a scope that is not made of ids', async () => {
    const bad = { tenantId: tenantA, userId: 'Demo Textiles' };
    const handle = await startWorkflow(receiptWorkflow, {
      workflowID: `receipt:bad-${uuidv7()}`,
    })(bad);
    await expect(handle.getResult()).rejects.toThrow();
  });

  it('resumes an interrupted workflow after a restart without a second write', async () => {
    const workflowID = workflowIdFor('interrupted', `recover-${uuidv7()}`);
    await startWorkflow(interruptedWorkflow, { workflowID })(scopeFor(tenantA));
    await expect(getEvent(workflowID, 'status', { timeoutSeconds: 10 })).resolves.toBe('written');

    // Same executor id and application version: the launch resumes pending workflows.
    await stopJobs();
    hang = false;
    await startJobs({ pool, register, identity });

    await expect(retrieveWorkflow<string>(workflowID).getResult()).resolves.toBe('done');
    expect((await executionsByWorkflow(database.adminUrl))[workflowID]).toBe(1);
  }, 60_000);
});
