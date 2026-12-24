import { eq } from 'drizzle-orm';
import { pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from '@loomtiq/db';
import { asUser, type SeededUser } from '@loomtiq/testing';
import { deriveCommandId, executeCommand } from '@loomtiq/write';
import { QualityController } from '../../api/quality.controller';
import { decideDispositionCommand } from '../../application/decide-disposition';
import type { QualityPorts } from '../../application/ports';
import { disposition, inspectionRequest } from '../../infra/schema';
import { auditedFields } from './capture-fixtures';
import {
  branchOf,
  callerOf,
  catalogue,
  create,
  createSeries,
  createUnitRequest,
  database,
  fakeStatusPort,
  GRANTED,
  home,
  ports,
  requestBody,
  STATUS_CHANGE_KEY,
  unitKeys,
} from './request-fixtures';

/** The branch's business date the host gives; a fixed past day, so never the UTC date of the run. */
const BUSINESS_DATE = '2026-12-03';

const receiptProbe = pgSchema('write').table('command_receipt', {
  commandId: uuid('command_id').primaryKey(),
  commandType: text('command_type').notNull(),
});

describe('decide disposition', () => {
  const status = fakeStatusPort();
  const clerk = () => home().users.corporate;

  beforeEach(async () => {
    await database.reset();
    const tenant = home();
    await createSeries(tenant.users.corporate, branchOf(tenant, 0).companyId);
    status.calls.length = 0;
    status.behaviour.refuse = false;
  });

  async function heldRequest(overrides: Parameters<typeof requestBody>[0] = {}) {
    const { data: created } = await create(
      clerk(),
      requestBody({ stockKeyId: uuidv7(), ...overrides }),
    );
    return created.requestId;
  }

  function decisionBody(requestId: string, overrides: Record<string, unknown> = {}) {
    return {
      commandId: uuidv7(),
      requestId,
      expectedRequestVersion: 1,
      action: 'release',
      ...overrides,
    };
  }

  async function decide(
    body: unknown,
    options: { granted?: ReadonlySet<string>; user?: SeededUser; businessDate?: string } = {},
  ) {
    const branch = branchOf(home(), 0);
    const command = decideDispositionCommand({
      branchId: branch.id,
      companyId: branch.companyId,
      ...(options.businessDate ? { businessDate: options.businessDate } : {}),
      ports: status,
    });
    const caller = await callerOf(options.user ?? clerk(), options.granted);
    return executeCommand(caller, command, body);
  }

  async function storedRequest(requestId: string) {
    const [row] = await asUser(database, clerk(), (tx) =>
      tx.select().from(inspectionRequest).where(eq(inspectionRequest.id, requestId)),
    );
    return row;
  }

  function storedDispositions(requestId: string) {
    return asUser(database, clerk(), (tx) =>
      tx.select().from(disposition).where(eq(disposition.requestId, requestId)),
    );
  }

  it('QA-T03 TC1 QUA-U3 TC5 releases held stock through inventory and records the decision', async () => {
    const requestId = await heldRequest();
    const body = decisionBody(requestId);
    const { data: decided } = await decide(body);
    expect(status.calls).toHaveLength(1);
    const call = status.calls[0];
    expect(call).toMatchObject({
      commandId: deriveCommandId(body.commandId, 'change-status'),
      dispositionId: decided.dispositionId,
      lines: [
        {
          quantity: { value: '120.500000', unit: 'MTR' },
          toStatus: 'available',
          toStatusReason: null,
        },
      ],
    });
    expect(await storedRequest(requestId)).toMatchObject({ state: 'decided', version: 2 });
    const [stored] = await storedDispositions(requestId);
    expect(stored).toMatchObject({ state: 'posted', movementId: decided.movementId });
    expect(decided).toMatchObject({ state: 'posted', version: 1 });
    expect(call?.lines).toHaveLength(1);
  });

  it('QA-T03 TC2 refuses a reject without a reason, and a reject with one blocks the stock', async () => {
    const requestId = await heldRequest();
    await expect(decide(decisionBody(requestId, { action: 'reject' }))).rejects.toMatchObject({
      fields: [{ field: 'reason' }],
    });
    expect(status.calls).toHaveLength(0);
    await decide(decisionBody(requestId, { action: 'reject', reason: 'Failed the visual check' }));
    expect(status.calls[0]?.lines[0]).toMatchObject({
      toStatus: 'blocked',
      toStatusReason: 'rejected',
    });
    const [stored] = await storedDispositions(requestId);
    expect(stored).toMatchObject({ action: 'reject', reason: 'Failed the visual check' });
  });

  it('QA-T03 TC3 stores nothing when inventory refuses, and a retry then succeeds once', async () => {
    const requestId = await heldRequest();
    const body = decisionBody(requestId);
    status.behaviour.refuse = true;
    await expect(decide(body)).rejects.toThrow('insufficient_stock');
    expect(await storedRequest(requestId)).toMatchObject({ state: 'ready', version: 1 });
    expect(await storedDispositions(requestId)).toEqual([]);
    const receipts = await asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(receiptProbe)
        .where(eq(receiptProbe.commandType, 'quality.decide_disposition')),
    );
    expect(receipts).toEqual([]);
    status.behaviour.refuse = false;
    await decide(body);
    expect(await storedDispositions(requestId)).toHaveLength(1);
  });

  it('QA-T03 TC4 refuses a decided or cancelled request, a stale version and a missing permission', async () => {
    const decidedId = await heldRequest();
    await decide(decisionBody(decidedId));
    await expect(
      decide(decisionBody(decidedId, { expectedRequestVersion: 2 })),
    ).rejects.toMatchObject({ fields: [{ field: 'requestId' }] });
    const cancelledId = await heldRequest({
      sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-9', lineId: 'L-9' },
    });
    await asUser(database, clerk(), (tx) =>
      tx
        .update(inspectionRequest)
        .set({ state: 'cancelled' })
        .where(eq(inspectionRequest.id, cancelledId)),
    );
    await expect(decide(decisionBody(cancelledId))).rejects.toMatchObject({
      fields: [{ field: 'requestId' }],
    });
    const staleId = await heldRequest({
      sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-8', lineId: 'L-8' },
    });
    await expect(
      decide(decisionBody(staleId, { expectedRequestVersion: 5 })),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
    await expect(
      decide(decisionBody(staleId), { granted: new Set([STATUS_CHANGE_KEY]) }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
  });

  it('QA-T03 TC5 QUA-U3 TC5 only records a decision on a lot that has no stock key', async () => {
    const requestId = await heldRequest({ stockKeyId: null });
    const { data: decided } = await decide(decisionBody(requestId));
    expect(status.calls).toHaveLength(0);
    expect(decided).toMatchObject({ state: 'recorded', movementId: null });
    expect(await storedDispositions(requestId)).toHaveLength(1);
    expect((await storedRequest(requestId))?.state).toBe('decided');
  });

  it("#1273 TC1 stores and audits the branch's date of a decision, the same as its stock movement", async () => {
    const requestId = await heldRequest();
    const { data: decided } = await decide(decisionBody(requestId), {
      businessDate: BUSINESS_DATE,
    });
    expect(await storedDispositions(requestId)).toMatchObject([{ decidedOn: BUSINESS_DATE }]);
    expect(status.calls).toMatchObject([{ businessDate: BUSINESS_DATE }]);
    expect(await auditedFields('disposition', decided.dispositionId)).toMatchObject({
      decided_on: BUSINESS_DATE,
    });
  });

  it('#1273 TC3 stores the date of a decision that moves no stock', async () => {
    const requestId = await heldRequest({ stockKeyId: null });
    await decide(decisionBody(requestId), { businessDate: BUSINESS_DATE });
    expect(status.calls).toHaveLength(0);
    expect(await storedDispositions(requestId)).toMatchObject([
      { state: 'recorded', decidedOn: BUSINESS_DATE },
    ]);
  });

  it('#1273 TC4 stores no date when the host gives none, and never the UTC date of the movement', async () => {
    const requestId = await heldRequest();
    const { data: decided } = await decide(decisionBody(requestId));
    expect(status.calls).toHaveLength(1);
    expect(await storedDispositions(requestId)).toMatchObject([{ decidedOn: null }]);
    expect(await auditedFields('disposition', decided.dispositionId)).toMatchObject({
      decided_on: null,
    });
  });

  it('QA-T03 TC6 decides once for a retry and refuses the same id with another body', async () => {
    const requestId = await heldRequest();
    const body = decisionBody(requestId);
    const first = await decide(body);
    const replay = await decide(body);
    expect(replay.data).toEqual(first.data);
    expect(status.calls).toHaveLength(1);
    await expect(
      decide({ ...body, action: 'reject', reason: 'Changed my mind' }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  describe('a request made of handling units', () => {
    /** Stored quantities read back with six decimals. */
    const STORED_QUANTITY: Record<string, string> = {
      '50': '50.000000',
      '40.25': '40.250000',
      '30.25': '30.250000',
    };

    async function unitRequest() {
      const { requestId, stockKeys } = await createUnitRequest(clerk());
      const keys = [...stockKeys].sort((left, right) =>
        left.stockKeyId < right.stockKeyId ? -1 : 1,
      );
      return { requestId, keys };
    }

    function expectedLines(
      keys: ReturnType<typeof unitKeys>,
      target: { toStatus: string; toStatusReason: string | null },
    ) {
      return keys.map((key) => ({
        stockKeyId: key.stockKeyId,
        quantity: { value: STORED_QUANTITY[key.quantity.value], unit: 'MTR' },
        ...target,
      }));
    }

    it('QUA-U3 TC1 releases every key in one change-status command and stores one disposition', async () => {
      const { requestId, keys } = await unitRequest();
      const body = decisionBody(requestId);
      const { data: decided } = await decide(body);
      expect(status.calls).toHaveLength(1);
      expect(status.calls[0]).toMatchObject({
        commandId: deriveCommandId(body.commandId, 'change-status'),
        dispositionId: decided.dispositionId,
        lines: expectedLines(keys, { toStatus: 'available', toStatusReason: null }),
      });
      expect(status.calls[0]?.lines).toHaveLength(3);
      const stored = await storedDispositions(requestId);
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({ state: 'posted', movementId: decided.movementId });
      expect(decided.movementId).not.toBeNull();
      expect(await storedRequest(requestId)).toMatchObject({ state: 'decided', version: 2 });
    });

    it('QUA-U3 TC2 blocks every key on a reject with a reason and refuses one without', async () => {
      const { requestId, keys } = await unitRequest();
      await expect(decide(decisionBody(requestId, { action: 'reject' }))).rejects.toMatchObject({
        fields: [{ field: 'reason' }],
      });
      expect(status.calls).toHaveLength(0);
      await decide(decisionBody(requestId, { action: 'reject', reason: 'Shade variation' }));
      expect(status.calls[0]?.lines).toEqual(
        expectedLines(keys, { toStatus: 'blocked', toStatusReason: 'rejected' }),
      );
      expect(status.calls[0]?.reasonCode).toBe('quality_reject');
    });

    it('QUA-U3 TC3 stores nothing when inventory refuses, and a retry succeeds once', async () => {
      const { requestId } = await unitRequest();
      const body = decisionBody(requestId);
      status.behaviour.refuse = true;
      await expect(decide(body)).rejects.toThrow('insufficient_stock');
      expect(await storedRequest(requestId)).toMatchObject({ state: 'ready', version: 1 });
      expect(await storedDispositions(requestId)).toEqual([]);
      status.behaviour.refuse = false;
      await decide(body);
      expect(await storedDispositions(requestId)).toHaveLength(1);
      expect(await storedRequest(requestId)).toMatchObject({ state: 'decided', version: 2 });
    });

    it('QUA-U3 TC4 decides once for a retry and refuses the same id with another action', async () => {
      const { requestId } = await unitRequest();
      const body = decisionBody(requestId);
      const first = await decide(body);
      const callsAfterFirst = status.calls.length;
      const replay = await decide(body);
      expect(replay.data).toEqual(first.data);
      expect(callsAfterFirst).toBe(1);
      expect(status.calls).toHaveLength(1);
      await expect(
        decide({ ...body, action: 'reject', reason: 'Changed my mind' }),
      ).rejects.toMatchObject({ code: 'idempotency_conflict' });
    });

    it('QUA-U3 TC6 never records a request with key rows and a null column without moving stock', async () => {
      const { requestId, keys } = await unitRequest();
      expect((await storedRequest(requestId))?.stockKeyId).toBeNull();
      const { data: decided } = await decide(decisionBody(requestId));
      expect(decided.state).toBe('posted');
      expect(status.calls).toHaveLength(1);
      expect(status.calls[0]?.lines.map((line) => line.stockKeyId)).toEqual(
        keys.map((key) => key.stockKeyId),
      );
    });
  });

  describe('through the controller', () => {
    function controller() {
      const branch = branchOf(home(), 0);
      const fullPorts: QualityPorts = {
        ...ports,
        changeStockStatus: status.changeStockStatus,
        lockStockToReject: status.lockStockToReject,
        findUncoveredStock: status.findUncoveredStock,
        findShortStock: status.findShortStock,
        companyOfBranch: async () => branch.companyId,
      };
      return new QualityController({
        db: database.app,
        catalogue,
        resolver: database.resolver,
        ports: fullPorts,
      });
    }

    function principalRequest(activeBranchId: string | null) {
      const user = clerk();
      return {
        accessPrincipal: {
          loginId: user.email,
          permissions: GRANTED,
          activeBranchId,
          auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
        },
      };
    }

    it('QA-T03 TC10 decides through the route, and checks the ids and the branch', async () => {
      const requestId = await heldRequest();
      const branchId = branchOf(home(), 0).id;
      const body = decisionBody(requestId);
      const { data: decided } = await controller().decide(
        principalRequest(branchId),
        requestId,
        body,
      );
      expect(decided.state).toBe('posted');
      await expect(
        controller().decide(principalRequest(branchId), uuidv7(), decisionBody(requestId)),
      ).rejects.toMatchObject({ fields: [{ field: 'requestId' }] });
      await expect(
        controller().decide(principalRequest(null), requestId, decisionBody(requestId)),
      ).rejects.toMatchObject({ code: 'AUTH-006' });
    });
  });
});
