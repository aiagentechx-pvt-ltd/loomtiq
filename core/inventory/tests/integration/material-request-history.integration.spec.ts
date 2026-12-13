import { randomUUID } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import { appendAudit, withAuditedTransaction } from '@loomtiq/audit';
import {
  documentHistoryPageSchema,
  historyPipelineFields,
  type DocumentHistoryPage,
  type DocumentHistoryRow,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { WriteErrorCode } from '@loomtiq/write';
import { cancelMaterialRequestCommand, raiseMaterialRequestCommand } from '../../index';
import { readMaterialRequestHistory } from '../../application/read-material-request-history';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  clerk,
  ports,
  runCommand,
  seedItem,
  seedLocation,
  seedMaterialRequestSeries,
  seedMaterialRequestSeriesAt,
  useFixtureDatabase,
} from './inventory-fixtures';
import { inventoryHttpRequest, materialRequestController } from './inventory-http-fixture';
import { stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

function historyOf(materialRequestId: string, query: unknown = {}, user = clerk()) {
  return readMaterialRequestHistory(stockReaderOf(database, user), materialRequestId, query);
}

async function raise(onBranch: 0 | 1 = 0) {
  const itemId = await seedItem({ unit: 'KGM' });
  const toLocationId = await seedLocation('production', onBranch);
  const raised = await runCommand(
    raiseMaterialRequestCommand({ branchId: branchId(onBranch), ports }),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-10',
      neededBy: '2026-12-15',
      toLocationId,
      lines: [{ itemId, variantId: null, quantity: { value: '10', unit: 'KGM' } }],
    },
  );
  return raised.data.materialRequestId;
}

function cancel(materialRequestId: string) {
  return runCommand(cancelMaterialRequestCommand({ branchId: branchId() }), {
    commandId: uuidv7(),
    materialRequestId,
    expectedVersion: 1,
    reasonCode: 'no_longer_needed',
  });
}

/** The change sets of a page in the order they come, each with its rows. */
function changeSetsOf(page: DocumentHistoryPage | null): DocumentHistoryRow[][] {
  const sets: DocumentHistoryRow[][] = [];
  for (const row of page?.rows ?? []) {
    const latest = sets[sets.length - 1];
    if (latest?.[0]?.changeSetId === row.changeSetId) {
      latest.push(row);
    } else {
      sets.push([row]);
    }
  }
  return sets;
}

const changesOf = (rows: readonly DocumentHistoryRow[]) =>
  rows.map(({ fieldName, before, after }) => ({ field: fieldName, before, after }));

/**
 * The three rows the write pipeline stores for a save refused as stale. Inventory commands undo
 * the whole transaction instead, so the test stores them as the pipeline does.
 */
async function storeRefusedStaleSave(materialRequestId: string) {
  const user = clerk();
  await withAuditedTransaction(
    database.app,
    { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    database.resolver,
    { type: 'user', id: user.id, label: user.email },
    (tx) =>
      appendAudit(tx, {
        module: 'inventory',
        entity: 'material_request',
        entityId: materialRequestId,
        action: 'update',
        branchId: branchId(),
        fields: [
          { field: 'write_outcome', after: 'conflict' },
          { field: 'expected_version', after: 1 },
          { field: 'actual_version', after: 2 },
        ],
      }),
  );
}

describe('INS-T03 material request history', () => {
  beforeAll(seedMaterialRequestSeries);

  it('INS-T03 TC1 shows the cancel change set first and the raise second, each with the person, and no pipeline field', async () => {
    const materialRequestId = await raise();
    await cancel(materialRequestId);
    await storeRefusedStaleSave(materialRequestId);

    const page = await historyOf(materialRequestId);

    expect(documentHistoryPageSchema.safeParse(page).success).toBe(true);
    const [cancelled, raised, ...older] = changeSetsOf(page);
    expect(older).toHaveLength(0);
    expect(changesOf(cancelled ?? [])).toEqual(
      expect.arrayContaining([
        { field: 'state', before: 'open', after: 'cancelled' },
        { field: 'cancel_reason_code', before: null, after: 'no_longer_needed' },
      ]),
    );
    expect(changesOf(raised ?? [])).toEqual(
      expect.arrayContaining([
        { field: 'number', before: null, after: expect.stringMatching(/^MR-/) },
        { field: 'state', before: null, after: 'open' },
        { field: 'line_count', before: null, after: '1' },
      ]),
    );
    expect(page?.rows.every((row) => row.actorLabel === clerk().email)).toBe(true);
    const shown = page?.rows.map((row) => row.fieldName) ?? [];
    for (const field of [...historyPipelineFields, 'expected_version', 'actual_version']) {
      expect(shown).not.toContain(field);
    }
  });

  it('INS-T03 TC2 does not find a request of another branch, of another tenant, or one that is not there', async () => {
    await seedMaterialRequestSeriesAt(1);
    const atBranchOne = await raise(1);
    const atBranchZero = await raise(0);
    const branchUser = tenantBranchUser(homeTenant(database), 0);
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }
    const stranger = otherTenant.users.corporate;

    expect(await historyOf(atBranchOne)).not.toBeNull();
    expect(await historyOf(atBranchZero, {}, branchUser)).not.toBeNull();
    expect(await historyOf(atBranchOne, {}, branchUser)).toBeNull();
    expect(await historyOf(atBranchZero, {}, stranger)).toBeNull();
    expect(await historyOf(randomUUID())).toBeNull();

    const route = materialRequestController(database);
    const asClerk = inventoryHttpRequest(branchId());
    const found = await route.history(asClerk, atBranchZero, {});
    expect(documentHistoryPageSchema.safeParse(found.data).success).toBe(true);
    await expect(route.history(asClerk, randomUUID(), {})).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(route.history(asClerk, 'not-an-id', {})).rejects.toBeInstanceOf(NotFoundException);
  });

  it('INS-T03 TC3 gives a token and the next page without a repeat, and refuses a made-up token naming pageToken', async () => {
    const materialRequestId = await raise();
    await cancel(materialRequestId);
    const whole = await historyOf(materialRequestId);

    const first = await historyOf(materialRequestId, { pageSize: 1 });
    const seen: string[] = first?.rows.map((row) => row.id) ?? [];
    let token = first?.nextPageToken ?? null;
    while (token !== null) {
      const next = await historyOf(materialRequestId, { pageSize: 1, pageToken: token });
      expect(next?.rows.length ?? 0).toBeLessThanOrEqual(1);
      seen.push(...(next?.rows.map((row) => row.id) ?? []));
      token = next?.nextPageToken ?? null;
    }

    expect(first?.nextPageToken).not.toBeNull();
    expect(first?.rows.length ?? 0).toBeLessThanOrEqual(1);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toEqual(whole?.rows.map((row) => row.id));
    await expect(historyOf(materialRequestId, { pageToken: 'not-a-token' })).rejects.toMatchObject({
      code: WriteErrorCode.invalid,
      fields: [expect.objectContaining({ field: 'pageToken' })],
    });
  });
});
