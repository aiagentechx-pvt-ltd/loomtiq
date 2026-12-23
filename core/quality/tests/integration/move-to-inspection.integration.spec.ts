import { and, eq } from 'drizzle-orm';
import { inspectionMoveErrors, qualityDecisionErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, type SeededUser } from '@loomtiq/testing';
import { deriveCommandId, executeCommand } from '@loomtiq/write';
import { decideDispositionCommand } from '../../application/decide-disposition';
import { moveToInspectionCommand } from '../../application/move-to-inspection';
import { inspectionRequest } from '../../infra/schema';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  createUnitRequest,
  database,
  fakeStatusPort,
  fakeTransferPort,
  GRANTED,
  home,
  ports,
  requestBody,
  storageKeyId,
} from './request-fixtures';

const BUSINESS_DATE = '2026-12-11';

describe('move a request lot to an inspection place', () => {
  const transfer = fakeTransferPort();
  const status = fakeStatusPort();
  const clerk = () => home().users.corporate;
  const toLocationId = uuidv7();
  let lineNumber = 0;

  beforeEach(async () => {
    await database.reset();
    const tenant = home();
    await createSeries(tenant.users.corporate, branchOf(tenant, 0).companyId);
    transfer.calls.length = 0;
    transfer.behaviour.toStockKeyId = null;
    status.calls.length = 0;
    status.checkedKeys.length = 0;
    status.behaviour.uncovered = [];
    status.behaviour.short = [];
  });

  async function request(overrides: Parameters<typeof requestBody>[0] = {}) {
    lineNumber += 1;
    const { data: created } = await create(
      clerk(),
      requestBody({
        stockKeyId: uuidv7(),
        sourceDocument: {
          module: 'purchasing',
          type: 'goods_receipt',
          id: 'GR-1',
          lineId: `L-${lineNumber}`,
        },
        ...overrides,
      }),
    );
    return created.requestId;
  }

  function moveBody(requestId: string, overrides: Record<string, unknown> = {}) {
    return {
      commandId: uuidv7(),
      businessDate: BUSINESS_DATE,
      requestId,
      expectedRequestVersion: 1,
      toLocationId,
      ...overrides,
    };
  }

  async function move(
    body: unknown,
    options: {
      granted?: ReadonlySet<string>;
      user?: SeededUser;
      withTransferPort?: boolean;
    } = {},
  ) {
    const command = moveToInspectionCommand({
      branchId: branchOf(home(), 0).id,
      ports: {
        lookupStockLocationType: ports.lookupStockLocationType,
        findUncoveredStock: status.findUncoveredStock,
        findShortStock: status.findShortStock,
        ...(options.withTransferPort === false ? {} : { transferStock: transfer.transferStock }),
      },
    });
    return executeCommand(await callerOf(options.user ?? clerk(), options.granted), command, body);
  }

  async function storedRequest(requestId: string) {
    const [row] = await asUser(database, clerk(), (tx) =>
      tx.select().from(inspectionRequest).where(eq(inspectionRequest.id, requestId)),
    );
    return row;
  }

  async function setState(requestId: string, state: string) {
    await asUser(database, clerk(), (tx) =>
      tx.update(inspectionRequest).set({ state }).where(eq(inspectionRequest.id, requestId)),
    );
  }

  /** The moves audited on the request row, as field name to before and after. */
  async function movedFields(requestId: string) {
    const rows = await asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(auditEntryProbe)
        .where(
          and(
            eq(auditEntryProbe.entityId, requestId),
            eq(auditEntryProbe.entity, 'inspection_request'),
            eq(auditEntryProbe.action, 'update'),
          ),
        ),
    );
    return Object.fromEntries(
      rows.map((row) => [row.fieldName, { before: row.beforeValue, after: row.afterValue }]),
    );
  }

  it('INS-T05 TC1 moves a ready request lot through a transfer that names the request', async () => {
    const requestId = await request();
    const before = await storedRequest(requestId);
    const body = moveBody(requestId, { note: 'To the bench' });
    const { data: moved } = await move(body);
    expect(transfer.calls).toHaveLength(1);
    expect(transfer.calls[0]).toMatchObject({
      commandId: deriveCommandId(body.commandId, 'move-to-inspection'),
      businessDate: BUSINESS_DATE,
      note: 'To the bench',
      sourceDocument: { type: 'inspection_request', id: requestId, code: 'INSP-00001' },
      lines: [
        {
          stockKeyId: before?.stockKeyId,
          quantity: { value: '120.500000', unit: 'MTR' },
          toLocationId,
        },
      ],
    });
    const after = await storedRequest(requestId);
    expect(after).toMatchObject({ state: 'ready', version: 2 });
    expect(after?.stockKeyId).not.toBe(before?.stockKeyId);
    expect(moved).toMatchObject({ requestId, version: 2, state: 'ready' });
    expect(await movedFields(requestId)).toMatchObject({
      stock_key_id: { before: before?.stockKeyId, after: after?.stockKeyId },
      movement_id: { before: null, after: moved.movementId },
    });
  });

  it('INS-T05 TC2 makes a requested request ready and audits the state change', async () => {
    const requestId = await request({ stockKeyId: storageKeyId });
    expect(await storedRequest(requestId)).toMatchObject({ state: 'requested' });
    const { data: moved } = await move(moveBody(requestId));
    expect(moved).toMatchObject({ state: 'ready', version: 2 });
    expect(await storedRequest(requestId)).toMatchObject({ state: 'ready', version: 2 });
    expect(await movedFields(requestId)).toMatchObject({
      state: { before: 'requested', after: 'ready' },
    });
  });

  describe('TC3 refusals leave the request unchanged', () => {
    const refusals: readonly {
      name: string;
      prepare: (requestId: string) => Promise<void>;
      overrides?: Record<string, unknown>;
      held?: Parameters<typeof requestBody>[0];
      expected: Record<string, unknown>;
    }[] = [
      ...['in_progress', 'decided', 'cancelled'].map((state) => ({
        name: `a ${state} request is not movable`,
        prepare: (requestId: string) => setState(requestId, state),
        expected: {
          fields: [{ field: 'requestId', message: inspectionMoveErrors.requestNotMovable.message }],
        },
      })),
      {
        name: 'a request with no stock key has nothing to move',
        prepare: async () => undefined,
        held: { stockKeyId: null },
        expected: {
          fields: [{ field: 'requestId', message: inspectionMoveErrors.noStock.message }],
        },
      },
      {
        name: 'a stale version is a conflict',
        prepare: async () => undefined,
        overrides: { expectedRequestVersion: 5 },
        expected: { code: 'WRITE-003' },
      },
      {
        name: 'a destination on a storage place is not an inspection place',
        prepare: async () => {
          transfer.behaviour.toStockKeyId = storageKeyId;
        },
        expected: {
          fields: [
            { field: 'toLocationId', message: inspectionMoveErrors.notInspectionPlace.message },
          ],
        },
      },
    ];

    it.each(refusals)('INS-T05 TC3 $name', async (refusal) => {
      const requestId = await request(refusal.held);
      await refusal.prepare(requestId);
      const before = await storedRequest(requestId);
      await expect(move(moveBody(requestId, refusal.overrides))).rejects.toMatchObject(
        refusal.expected,
      );
      expect(await storedRequest(requestId)).toEqual(before);
      expect(await movedFields(requestId)).toEqual({});
    });

    it('INS-T05 TC3 refuses an unknown request as not found', async () => {
      await expect(move(moveBody(uuidv7()))).rejects.toMatchObject({ code: 'WRITE-002' });
    });

    it('INS-T05 TC3 reports a missing transferStock port as a wiring mistake', async () => {
      const requestId = await request();
      await expect(move(moveBody(requestId), { withTransferPort: false })).rejects.toThrow(
        'transferStock',
      );
      expect(await storedRequest(requestId)).toMatchObject({ version: 1 });
    });
  });

  describe('a request made of handling units', () => {
    it.each(['ready', 'requested'])(
      'QUA-U3 TC7 refuses a %s request made of units and transfers nothing',
      async (state) => {
        const { requestId } = await createUnitRequest(clerk());
        await setState(requestId, state);
        const before = await storedRequest(requestId);
        await expect(move(moveBody(requestId))).rejects.toMatchObject({
          fields: [{ field: 'requestId', message: inspectionMoveErrors.unitsNotMovable.message }],
        });
        expect(transfer.calls).toHaveLength(0);
        expect(await storedRequest(requestId)).toEqual(before);
        expect(await movedFields(requestId)).toEqual({});
      },
    );

    it('QUA-U3 TC7 still refuses a stale version before the units check', async () => {
      const { requestId } = await createUnitRequest(clerk());
      await expect(move(moveBody(requestId, { expectedRequestVersion: 5 }))).rejects.toMatchObject({
        code: 'WRITE-003',
      });
    });

    it('QUA-U3 TC7 still moves a single-key request', async () => {
      const requestId = await request();
      await move(moveBody(requestId));
      expect(transfer.calls).toHaveLength(1);
    });
  });

  it('INS-T05 TC4 moves once for a retry and refuses the same id with another body', async () => {
    const requestId = await request();
    const body = moveBody(requestId);
    const first = await move(body);
    const replay = await move(body);
    expect(replay.data).toEqual(first.data);
    expect(transfer.calls).toHaveLength(1);
    await expect(move({ ...body, note: 'Another note' })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it('INS-T05 TC5 refuses a user without the move key and a branch outside the scope', async () => {
    const requestId = await request();
    const withoutKey = new Set(
      [...GRANTED].filter((key) => key !== 'quality.inspection-move.save'),
    );
    await expect(move(moveBody(requestId), { granted: withoutKey })).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    const otherBranchUser = home().users.branch[1];
    if (!otherBranchUser) {
      throw new Error('the fixture needs a user on branch 1');
    }
    await expect(move(moveBody(requestId), { user: otherBranchUser })).rejects.toMatchObject({
      code: 'AUTH-006',
    });
    expect(transfer.calls).toHaveLength(0);
    expect(await storedRequest(requestId)).toMatchObject({ version: 1 });
  });

  it('#900 TC1 refuses a move that would leave stock on hold at the old place, naming the lot, and stores nothing', async () => {
    const requestId = await request({ stockKeyId: storageKeyId });
    status.behaviour.uncovered = [
      {
        stockKeyId: storageKeyId,
        held: { value: '125.5', unit: 'MTR' },
        covered: { value: '120.5', unit: 'MTR' },
      },
    ];
    const before = await storedRequest(requestId);
    await expect(move(moveBody(requestId))).rejects.toMatchObject({
      fields: [
        {
          field: 'requestId',
          message: expect.stringContaining('LOT-1: 125.5 MTR / 120.5 MTR'),
        },
      ],
    });
    expect(await storedRequest(requestId)).toEqual(before);
  });

  it('#1151 TC1 refuses a move that would leave another open request short at the old place, and stores nothing', async () => {
    const requestId = await request({ stockKeyId: storageKeyId });
    status.behaviour.short = [
      {
        stockKeyId: storageKeyId,
        held: { value: '220.5', unit: 'MTR' },
        covered: { value: '241', unit: 'MTR' },
      },
    ];
    const before = await storedRequest(requestId);
    await expect(move(moveBody(requestId))).rejects.toMatchObject({
      fields: [
        {
          field: 'requestId',
          message: `${qualityDecisionErrors.heldStockShort.message} LOT-1: 220.5 MTR / 241 MTR`,
        },
      ],
    });
    expect(await storedRequest(requestId)).toEqual(before);
  });

  it('#900 TC2 moves one of two lots on a stock key, counting only the other lot as waiting there', async () => {
    const moving = await request({ stockKeyId: storageKeyId });
    await request({ stockKeyId: storageKeyId });
    await move(moveBody(moving));
    const lot = { value: '120.500000', unit: 'MTR' };
    expect(status.checkedKeys).toEqual([
      { stockKeyId: storageKeyId, moved: [lot], waiting: [lot] },
    ]);
  });

  it('INS-T05 TC6 decides a moved request on the stock where it now is', async () => {
    const requestId = await request({ stockKeyId: storageKeyId });
    const { data: moved } = await move(moveBody(requestId));
    const newKeyId = (await storedRequest(requestId))?.stockKeyId;
    const branch = branchOf(home(), 0);
    await executeCommand(
      await callerOf(clerk()),
      decideDispositionCommand({
        branchId: branch.id,
        companyId: branch.companyId,
        ports: status,
      }),
      {
        commandId: uuidv7(),
        requestId,
        expectedRequestVersion: moved.version,
        action: 'release',
      },
    );
    expect(newKeyId).not.toBe(storageKeyId);
    expect(status.calls).toHaveLength(1);
    expect(status.calls[0]?.lines[0]).toMatchObject({ stockKeyId: newKeyId });
  });
});
