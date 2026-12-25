import { eq } from 'drizzle-orm';
import { documentNumberErrors } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineTenantIsolation,
  expectPostgres,
  type SeededTenant,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import { executeCommand, WriteError } from '@loomtiq/write';
import { decideDispositionCommand } from '../../application/decide-disposition';
import type { InspectionRequested } from '../../application/ports';
import { insertInspectionRequest } from '../../infra/request-repository';
import { disposition, inspectionRequest } from '../../infra/schema';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  database,
  fakeStatusPort,
  home,
  inactiveItemId,
  inactiveSupplierId,
  itemId,
  requestBody,
  stampFor,
  storageKeyId,
  variantsPort,
} from './request-fixtures';

/** The tenant and the branch a row is written for. */
interface Placement {
  tenant: SeededTenant;
  branchId: string;
}

type RowOverrides = Partial<Parameters<typeof insertInspectionRequest>[2]> & {
  id: string;
  number: string;
};

async function insertRow(
  tx: AppDatabase,
  placement: Placement,
  overrides: RowOverrides,
): Promise<void> {
  await insertInspectionRequest(tx, stampFor(placement.tenant), {
    branchId: placement.branchId,
    kind: 'incoming',
    source: 'manual',
    itemId,
    lotCode: 'LOT',
    lotValue: '1',
    lotUnit: 'MTR',
    priority: 'normal',
    state: 'ready',
    ...overrides,
  });
}

async function insertDisposition(
  tx: AppDatabase,
  placement: Placement,
  overrides: { id: string; requestId: string },
): Promise<void> {
  const stamp = stampFor(placement.tenant);
  await tx.insert(disposition).values({
    ...overrides,
    tenantId: placement.tenant.id,
    branchId: placement.branchId,
    action: 'release',
    state: 'posted',
    decidedByName: 'Inspector',
    createdBy: stamp.actorId,
    createdAt: stamp.at,
    updatedBy: stamp.actorId,
    updatedAt: stamp.at,
    version: 1,
  });
}

function requestSubject(): TenantIsolationSubject {
  return {
    name: 'quality.inspection_request',
    schema: 'quality',
    table: 'inspection_request',
    ownership: 'branch',
    insertOwn: async (tx, tenant) => {
      const id = uuidv7();
      await insertRow(tx, { tenant, branchId: branchOf(tenant, 0).id }, { id, number: 'ISO-1' });
      return id;
    },
    readById: async (tx, id) =>
      (await tx.select().from(inspectionRequest).where(eq(inspectionRequest.id, id)))[0],
    updateById: async (tx, id) =>
      (
        await tx
          .update(inspectionRequest)
          .set({ note: 'Touched' })
          .where(eq(inspectionRequest.id, id))
          .returning({ id: inspectionRequest.id })
      ).length,
    insertForeign: async (tx, _actor, victim) => {
      await insertRow(
        tx,
        { tenant: victim, branchId: branchOf(victim, 0).id },
        { id: uuidv7(), number: 'FOR-1' },
      );
    },
  };
}

function dispositionSubject(): TenantIsolationSubject {
  return {
    name: 'quality.disposition',
    schema: 'quality',
    table: 'disposition',
    ownership: 'branch',
    insertOwn: async (tx, tenant) => {
      const requestId = uuidv7();
      const placement = { tenant, branchId: branchOf(tenant, 0).id };
      await insertRow(tx, placement, { id: requestId, number: 'ISO-2' });
      const id = uuidv7();
      await insertDisposition(tx, placement, { id, requestId });
      return id;
    },
    readById: async (tx, id) =>
      (await tx.select().from(disposition).where(eq(disposition.id, id)))[0],
    updateById: async (tx, id) =>
      (
        await tx
          .update(disposition)
          .set({ reason: 'Touched' })
          .where(eq(disposition.id, id))
          .returning({ id: disposition.id })
      ).length,
    insertForeign: async (tx, _actor, victim) => {
      const requestId = uuidv7();
      const placement = { tenant: victim, branchId: branchOf(victim, 0).id };
      await insertRow(tx, placement, { id: requestId, number: 'FOR-2' });
      await insertDisposition(tx, placement, { id: uuidv7(), requestId });
    },
  };
}

defineTenantIsolation(requestSubject());
defineTenantIsolation(dispositionSubject());

describe('inspection request', () => {
  beforeEach(async () => {
    await database.reset();
    const tenant = home();
    await createSeries(tenant.users.corporate, branchOf(tenant, 0).companyId);
  });

  const clerk = () => home().users.corporate;

  async function storedRequest(requestId: string) {
    const [row] = await asUser(database, clerk(), (tx) =>
      tx.select().from(inspectionRequest).where(eq(inspectionRequest.id, requestId)),
    );
    return row;
  }

  it('QA-T02 TC2 stores a request from a goods receipt line, numbered and ready', async () => {
    const { data: created } = await create(clerk(), requestBody());
    expect(created).toMatchObject({ version: 1, state: 'ready' });
    expect(await storedRequest(created.requestId)).toMatchObject({
      number: 'INSP-00001',
      state: 'ready',
      version: 1,
      sourceModule: 'purchasing',
      sourceType: 'goods_receipt',
      sourceId: 'GR-1',
      sourceLineId: 'L-1',
      stockKeyId: 'stock-key-1',
      lotCode: 'LOT-1',
      lotValue: '120.500000',
      lotUnit: 'MTR',
    });
  });

  it('QA-T02 TC3 refuses a second request for one line and gives its number back', async () => {
    await create(clerk(), requestBody());
    await expect(create(clerk(), requestBody())).rejects.toMatchObject({
      fields: [{ field: 'sourceDocument' }],
    });
    const otherLine = {
      module: 'purchasing',
      type: 'goods_receipt',
      id: 'GR-1',
      lineId: 'L-2',
    };
    const next = await create(clerk(), requestBody({ sourceDocument: otherLine }));
    expect((await storedRequest(next.data.requestId))?.number).toBe('INSP-00002');
  });

  it('#1118 TC1 refuses a request whose number another request holds, and stores none', async () => {
    const heldId = uuidv7();
    await asUser(database, clerk(), (tx) =>
      insertRow(
        tx,
        { tenant: home(), branchId: branchOf(home(), 0).id },
        { id: heldId, number: 'INSP-00001' },
      ),
    );

    const refusal: unknown = await create(clerk(), requestBody()).catch((error: unknown) => error);

    if (!(refusal instanceof WriteError)) {
      throw new Error(`expected a refusal, got ${String(refusal)}`);
    }
    expect(refusal.status).toBe(422);
    expect(refusal.toBody()).toMatchObject({
      code: documentNumberErrors.numberTaken.code,
      message: documentNumberErrors.numberTaken.message,
      fields: [
        { field: 'number', message: expect.stringContaining('inspection_request INSP-00001') },
      ],
    });
    const stored = await asUser(database, clerk(), (tx) =>
      tx.select({ id: inspectionRequest.id }).from(inspectionRequest),
    );
    expect(stored).toEqual([{ id: heldId }]);
  });

  it('#1118 TC1 still says that a request exists when the source document line has one', async () => {
    await create(clerk(), requestBody());

    await expect(create(clerk(), requestBody())).rejects.toMatchObject({
      fields: [
        {
          field: 'sourceDocument',
          message: 'An inspection request already exists for this document line.',
        },
      ],
    });
  });

  it('PUSH-T04c TC1 tells the inspectors once after the request commits, not on a refusal or a replay', async () => {
    const told: InspectionRequested[] = [];
    const inspectionRequested = async (request: InspectionRequested) => {
      told.push(request);
    };
    const body = requestBody();

    const { data: created } = await create(clerk(), body, { inspectionRequested });
    await create(clerk(), body, { inspectionRequested });
    await expect(
      create(clerk(), requestBody({ sourceDocument: body.sourceDocument }), {
        inspectionRequested,
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'sourceDocument' }] });

    expect(told).toEqual([
      {
        tenantId: home().id,
        branchId: branchOf(home(), 0).id,
        requestId: created.requestId,
        number: 'INSP-00001',
      },
    ]);
  });

  it('QA-T02 TC3 returns the first result for a retry with the same command id', async () => {
    const body = requestBody();
    const first = await create(clerk(), body);
    const replay = await create(clerk(), body);
    expect(replay.data).toEqual(first.data);
  });

  it.each([
    ['an unknown item', { itemId: uuidv7() }, 'itemId'],
    ['an inactive item', { itemId: inactiveItemId }, 'itemId'],
    ['an inactive supplier', { supplierId: inactiveSupplierId }, 'supplierId'],
    ['an unknown variant', { variantId: uuidv7() }, 'variantId'],
  ])('QA-T02 TC4 refuses %s with its field', async (_name, overrides, field) => {
    await expect(
      create(clerk(), requestBody(overrides), { lookupVariants: variantsPort([]) }),
    ).rejects.toMatchObject({ fields: [{ field }] });
  });

  it('QA-T02 TC4 accepts a goods receipt request with no stock key', async () => {
    const { data: created } = await create(clerk(), requestBody({ stockKeyId: null }));
    expect(created.state).toBe('ready');
  });

  it('#75 TC1 starts ready when the stock sits in a quality location', async () => {
    const { data: created } = await create(clerk(), requestBody());
    expect((await storedRequest(created.requestId))?.state).toBe('ready');
  });

  it('#75 TC2 starts requested when the stock sits elsewhere, and refuses a decision', async () => {
    const { data: created } = await create(clerk(), requestBody({ stockKeyId: storageKeyId }));
    expect(created.state).toBe('requested');
    expect((await storedRequest(created.requestId))?.state).toBe('requested');
    const branch = branchOf(home(), 0);
    const decision = decideDispositionCommand({
      branchId: branch.id,
      companyId: branch.companyId,
      ports: fakeStatusPort(),
    });
    const body = {
      commandId: uuidv7(),
      requestId: created.requestId,
      expectedRequestVersion: 1,
      action: 'release',
    };
    await expect(executeCommand(await callerOf(clerk()), decision, body)).rejects.toMatchObject({
      fields: [{ field: 'requestId' }],
    });
  });

  it('#75 TC3 stays ready when there is no stock key', async () => {
    const { data: created } = await create(clerk(), requestBody({ stockKeyId: null }));
    expect(created.state).toBe('ready');
  });

  it('QA-T02 TC5 refuses values the checks forbid and a second disposition', async () => {
    const tenant = home();
    const branchId = branchOf(tenant, 0).id;
    const put = (overrides: RowOverrides) =>
      asUser(database, clerk(), (tx) => insertRow(tx, { tenant, branchId }, overrides));
    const decide = (onBranch: string, requestId: string) =>
      asUser(database, clerk(), (tx) =>
        insertDisposition(tx, { tenant, branchId: onBranch }, { id: uuidv7(), requestId }),
      );
    await expectPostgres('23514', () => put({ id: uuidv7(), number: 'X-1', state: 'done' }));
    await expectPostgres('23514', () => put({ id: uuidv7(), number: 'X-2', kind: 'rush' }));
    await expectPostgres('23514', () => put({ id: uuidv7(), number: 'X-3', lotValue: '0' }));
    const requestId = uuidv7();
    await put({ id: requestId, number: 'X-4' });
    await decide(branchId, requestId);
    await expectPostgres('23505', () => decide(branchId, requestId));
    const undecidedId = uuidv7();
    await put({ id: undecidedId, number: 'X-5' });
    await expectPostgres('23503', () => decide(branchOf(tenant, 1).id, undecidedId));
  });
});
