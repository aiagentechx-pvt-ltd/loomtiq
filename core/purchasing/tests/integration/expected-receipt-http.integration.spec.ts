import { InMemoryObjectStorage } from '@loomtiq/files';
import { eq } from 'drizzle-orm';
import { PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import type { SeededUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { PurchasingController } from '../../api/purchasing.controller';
import type { PurchasingRequest } from '../../api/request';
import { readInboundBoard } from '../../application/read-board';
import {
  confirmGoodsReceiptCommand,
  discardGoodsReceiptDraftCommand,
  permissions,
  saveGoodsReceiptDraftCommand,
} from '../../index';
import { expectedReceipt } from '../../infra/schema';
import {
  ALL_KEYS,
  auditedValues,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  readAs,
  readerFor,
} from './command-fixture';
import { draftBody, placeOrder, type Parties } from './receiving-fixture';

const BUSINESS_DATE = '2026-12-05';
const REASON = 'The supplier cancelled the shipment.';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

function requestOf(user: SeededUser, branchId: string | null): PurchasingRequest {
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: new Set(ALL_KEYS),
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      activeBranchId: branchId,
    },
  };
}

const requestAtHome = () => requestOf(home().user, home().branch.id);

/** The same person working at their other branch. */
function requestAtOtherBranch(): PurchasingRequest {
  const branch = home().tenant.branches.find((candidate) => candidate.id !== home().branch.id);
  if (!branch) {
    throw new Error('the fixture needs a second branch');
  }
  return requestOf(home().user, branch.id);
}

function saveBody(firstLineId: string, secondLineId: string, overrides = {}) {
  const line = (purchaseOrderLineId: string, value: string, unit: string) => ({
    purchaseOrderLineId,
    quantity: { value, unit },
    supplierLotCode: null,
    units: [],
  });
  return {
    commandId: uuidv7(),
    expectedReceiptId: null,
    expectedVersion: null,
    supplierId: parties.supplierId,
    expectedArrivalDate: BUSINESS_DATE,
    supplierDocumentRef: null,
    vehicleRef: null,
    replaces: null,
    source: null,
    lines: [line(firstLineId, '10', 'EA'), line(secondLineId, '5', 'KG')],
    ...overrides,
  };
}

const submitBody = (id: string, expectedVersion = 1) => ({
  commandId: uuidv7(),
  expectedReceiptId: id,
  expectedVersion,
});

const voidBody = (id: string, expectedVersion: number) => ({
  ...submitBody(id, expectedVersion),
  reason: REASON,
});

function storedReceipt(id: string) {
  return readAs(home().user, async (tx) => {
    const rows = await tx.select().from(expectedReceipt).where(eq(expectedReceipt.id, id));
    return rows[0];
  });
}

async function boardIds(): Promise<(string | null)[]> {
  const reader = readerFor(home().user, directory, () => Promise.resolve(BUSINESS_DATE));
  const board = await readInboundBoard(reader, {});
  return board.rows.map((row) => row.expectedReceiptId);
}

const idMismatch = { code: 'WRITE-001', fields: [{ field: 'expectedReceiptId' }] };
const voidedRefusal = {
  code: 'WRITE-001',
  fields: [{ field: 'expectedReceiptId', message: 'The expected receipt was voided.' }],
};

describe('expected receipt routes through the controller', () => {
  let controller: PurchasingController;

  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    controller = new PurchasingController({
      db: database.app,
      catalogue,
      resolver: database.resolver,
      ports: optionsFor(home(), directory).ports,
      storage: new InMemoryObjectStorage(),
    });
  });

  /** An expected receipt saved at the home branch, and submitted when asked. */
  async function expectedReceiptOf(submit: boolean) {
    const lineIds = await placeOrder(directory, parties);
    const [first = '', second = ''] = lineIds;
    const saved = await controller.saveExpectedReceipt(requestAtHome(), saveBody(first, second));
    const id = saved.data.expectedReceiptId;
    if (submit) {
      await controller.submitExpectedReceipt(requestAtHome(), id, submitBody(id));
    }
    return { id, lineIds };
  }

  /** A goods receipt draft naming the expected receipt, with the commands to finish it. */
  async function startReceiving(lineIds: string[], expectedReceiptId: string) {
    const at = home();
    const caller = await callerWith(at.user);
    const options = optionsFor(at, directory);
    const saved = await executeCommand(
      caller,
      saveGoodsReceiptDraftCommand(options),
      draftBody(parties, lineIds, { expectedReceiptId }),
    );
    const goodsReceiptId = saved.data.goodsReceiptId;
    const finish = { commandId: uuidv7(), businessDate: BUSINESS_DATE, goodsReceiptId };
    return {
      goodsReceiptId,
      confirm: () =>
        executeCommand(caller, confirmGoodsReceiptCommand(options), {
          ...finish,
          expectedVersion: 1,
        }),
      discard: () =>
        executeCommand(caller, discardGoodsReceiptDraftCommand(options), {
          ...finish,
          expectedVersion: 1,
          reason: 'Counted at the wrong dock.',
        }),
    };
  }

  it('PUR-T08a TC1 saves a draft at the active branch', async () => {
    const { id } = await expectedReceiptOf(false);
    expect(await storedReceipt(id)).toMatchObject({
      status: 'draft',
      number: null,
      branchId: home().branch.id,
    });
  });

  it('PUR-T08a TC1 submits the draft and gives it a number', async () => {
    const { id } = await expectedReceiptOf(false);
    const submitted = await controller.submitExpectedReceipt(requestAtHome(), id, submitBody(id));
    expect(submitted.data).toMatchObject({ expectedReceiptId: id, version: 2 });
    expect(await storedReceipt(id)).toMatchObject({
      status: 'submitted',
      number: 'ER-00001',
      branchId: home().branch.id,
    });
  });

  it('PUR-T08a TC2 returns the stored result when a save is sent again, and refuses a changed body', async () => {
    const [first = '', second = ''] = await placeOrder(directory, parties);
    const body = saveBody(first, second);
    const saved = await controller.saveExpectedReceipt(requestAtHome(), body);
    expect(await controller.saveExpectedReceipt(requestAtHome(), body)).toEqual(saved);
    await expect(
      controller.saveExpectedReceipt(requestAtHome(), { ...body, vehicleRef: 'TRUCK-2' }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict', status: 409 });
  });

  it('PUR-T08a TC2 returns the stored result when a submit is sent again, and refuses a changed body', async () => {
    const { id } = await expectedReceiptOf(false);
    const body = submitBody(id);
    const submitted = await controller.submitExpectedReceipt(requestAtHome(), id, body);
    expect(await controller.submitExpectedReceipt(requestAtHome(), id, body)).toEqual(submitted);
    await expect(
      controller.submitExpectedReceipt(requestAtHome(), id, { ...body, expectedVersion: 5 }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict', status: 409 });
  });

  it('PUR-T08a TC2 returns the stored result when a void is sent again, and refuses a changed body', async () => {
    const { id } = await expectedReceiptOf(true);
    const body = voidBody(id, 2);
    const voided = await controller.voidExpectedReceipt(requestAtHome(), id, body);
    expect(await controller.voidExpectedReceipt(requestAtHome(), id, body)).toEqual(voided);
    await expect(
      controller.voidExpectedReceipt(requestAtHome(), id, { ...body, reason: 'Another reason.' }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict', status: 409 });
    expect(await storedReceipt(id)).toMatchObject({ status: 'voided', version: 3 });
  });

  it('PUR-T08a TC3 refuses a submit or a void whose body id differs from the address', async () => {
    const { id } = await expectedReceiptOf(false);
    await expect(
      controller.submitExpectedReceipt(requestAtHome(), uuidv7(), submitBody(id)),
    ).rejects.toMatchObject(idMismatch);
    await expect(
      controller.voidExpectedReceipt(requestAtHome(), uuidv7(), voidBody(id, 1)),
    ).rejects.toMatchObject(idMismatch);
    expect(await storedReceipt(id)).toMatchObject({ status: 'draft', version: 1 });
  });

  it('PUR-T08a TC3 refuses a save, a submit and a void when no branch is active', async () => {
    const { id, lineIds } = await expectedReceiptOf(false);
    const [first = '', second = ''] = lineIds;
    const noBranch = requestOf(home().user, null);
    await expect(
      controller.saveExpectedReceipt(noBranch, saveBody(first, second)),
    ).rejects.toMatchObject({ code: 'AUTH-006' });
    await expect(
      controller.submitExpectedReceipt(noBranch, id, submitBody(id)),
    ).rejects.toMatchObject({ code: 'AUTH-006' });
    await expect(
      controller.voidExpectedReceipt(noBranch, id, voidBody(id, 1)),
    ).rejects.toMatchObject({ code: 'AUTH-006' });
  });

  it('PUR-T08a TC4 refuses a save that names one order line twice at lines', async () => {
    const [first = '', second = ''] = await placeOrder(directory, parties);
    const line = {
      purchaseOrderLineId: first,
      quantity: { value: '1', unit: 'EA' },
      supplierLotCode: null,
      units: [],
    };
    await expect(
      controller.saveExpectedReceipt(
        requestAtHome(),
        saveBody(first, second, { lines: [line, line] }),
      ),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'lines', message: 'A line appears twice.' }],
    });
  });

  it('PUR-T08a TC5 voids a submitted receipt, raises its version and keeps the reason in the audit row', async () => {
    const { id } = await expectedReceiptOf(true);
    const voided = await controller.voidExpectedReceipt(requestAtHome(), id, voidBody(id, 2));
    expect(voided.data).toMatchObject({ expectedReceiptId: id, version: 3 });
    expect(await storedReceipt(id)).toMatchObject({ status: 'voided', version: 3 });
    expect(await auditedValues(home().user, id, 'reason')).toEqual([REASON]);
  });

  it('PUR-T08a TC5 takes a voided receipt off the inbound board', async () => {
    const { id } = await expectedReceiptOf(true);
    expect(await boardIds()).toEqual([id]);
    await controller.voidExpectedReceipt(requestAtHome(), id, voidBody(id, 2));
    expect(await boardIds()).toEqual([]);
  });

  it('PUR-T08a TC5 voids a draft receipt', async () => {
    const { id } = await expectedReceiptOf(false);
    await controller.voidExpectedReceipt(requestAtHome(), id, voidBody(id, 1));
    expect(await storedReceipt(id)).toMatchObject({ status: 'voided', version: 2 });
  });

  it('PUR-T08a TC6 refuses a void while a goods receipt draft names the receipt, naming the draft', async () => {
    const { id, lineIds } = await expectedReceiptOf(true);
    const receiving = await startReceiving(lineIds, id);
    await expect(
      controller.voidExpectedReceipt(requestAtHome(), id, voidBody(id, 2)),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [
        { field: 'expectedReceiptId', message: expect.stringContaining(receiving.goodsReceiptId) },
      ],
    });
    expect(await storedReceipt(id)).toMatchObject({ status: 'submitted' });
  });

  it('PUR-T08a TC6 allows a void when the only goods receipt is discarded', async () => {
    const { id, lineIds } = await expectedReceiptOf(true);
    await (await startReceiving(lineIds, id)).discard();
    await controller.voidExpectedReceipt(requestAtHome(), id, voidBody(id, 2));
    expect(await storedReceipt(id)).toMatchObject({ status: 'voided' });
  });

  it('PUR-T08a TC6b refuses a void while a confirmed goods receipt names the receipt', async () => {
    const { id, lineIds } = await expectedReceiptOf(true);
    const receiving = await startReceiving(lineIds, id);
    await receiving.confirm();
    await expect(
      controller.voidExpectedReceipt(requestAtHome(), id, voidBody(id, 2)),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [
        { field: 'expectedReceiptId', message: expect.stringContaining('goods receipt GRN-00001') },
      ],
    });
  });

  it('PUR-T08a TC6c refuses a goods receipt draft that names a voided expected receipt', async () => {
    const { id, lineIds } = await expectedReceiptOf(true);
    await controller.voidExpectedReceipt(requestAtHome(), id, voidBody(id, 2));
    await expect(startReceiving(lineIds, id)).rejects.toMatchObject(voidedRefusal);
  });

  it('PUR-T08a TC7 refuses a second void', async () => {
    const { id } = await expectedReceiptOf(false);
    await controller.voidExpectedReceipt(requestAtHome(), id, voidBody(id, 1));
    await expect(
      controller.voidExpectedReceipt(requestAtHome(), id, voidBody(id, 2)),
    ).rejects.toMatchObject(voidedRefusal);
  });

  it('PUR-T08a TC7 refuses a void with a stale version', async () => {
    const { id } = await expectedReceiptOf(false);
    await expect(
      controller.voidExpectedReceipt(requestAtHome(), id, voidBody(id, 4)),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
  });

  it('PUR-T08a TC7 refuses a submit after a void', async () => {
    const { id } = await expectedReceiptOf(false);
    await controller.voidExpectedReceipt(requestAtHome(), id, voidBody(id, 1));
    await expect(
      controller.submitExpectedReceipt(requestAtHome(), id, submitBody(id, 2)),
    ).rejects.toMatchObject(voidedRefusal);
  });

  it('#1111 TC1 does not find a draft of another branch on submit, and gives it no number', async () => {
    const { id } = await expectedReceiptOf(false);
    await expect(
      controller.submitExpectedReceipt(requestAtOtherBranch(), id, submitBody(id)),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
    expect(await storedReceipt(id)).toMatchObject({ status: 'draft', number: null, version: 1 });
  });

  it('#1111 TC2 does not find a receipt of another branch on void, and leaves it unchanged', async () => {
    const { id } = await expectedReceiptOf(true);
    const before = await storedReceipt(id);
    await expect(
      controller.voidExpectedReceipt(requestAtOtherBranch(), id, voidBody(id, 2)),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
    expect(await storedReceipt(id)).toEqual(before);
  });

  it('PUR-T08a TC8 does not find the receipt of another tenant', async () => {
    const { id } = await expectedReceiptOf(false);
    const tenant = database.fixture.tenants[1];
    const branch = tenant?.branches[0];
    if (!tenant || !branch) {
      throw new Error('the fixture needs a second tenant with a branch');
    }
    const elsewhere = requestOf(tenant.users.corporate, branch.id);
    await expect(
      controller.voidExpectedReceipt(elsewhere, id, voidBody(id, 1)),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
    expect(await storedReceipt(id)).toMatchObject({ status: 'draft' });
  });
});
