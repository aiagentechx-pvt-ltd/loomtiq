import type { PgTable } from 'drizzle-orm/pg-core';
import { closeRestErrors, purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import type { SeededUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  closeExpectedReceiptRestCommand,
  saveExpectedReceiptCommand,
  voidExpectedReceiptCommand,
} from '../../index';
import { findClosuresOf } from '../../infra/line-closure-repository';
import {
  goodsReceipt,
  goodsReceiptDiscrepancy,
  goodsReceiptLine,
  goodsReceiptWaitingCharge,
  purchaseOrderLine,
} from '../../infra/schema';
import {
  ALL_KEYS,
  auditedValues,
  callerWith,
  createSeries,
  Directory,
  home,
  HOST_BUSINESS_DATE,
  optionsFor,
  otherBranch,
  readAs,
  type Home,
} from './command-fixture';
import {
  closingOf,
  partlyReceived,
  readForClosing,
  REST_REASON,
  type ClosingBody,
} from './rest-fixture';
import { insertExpectedReceiptWithLines, insertPart } from './parts-fixture';
import {
  confirmCount,
  declareDelivery,
  hostOptions,
  parties,
  progressOf,
  saveCount,
} from './parts-desk';
import { expectedReceiptBody } from './receiving-fixture';

const withoutApprove = ALL_KEYS.filter((key) => !key.endsWith('goods-receipt.approve'));

const FIELD = 'expectedReceiptId';
const refusal = ({ code }: { code: string }, field: string) => ({
  refusalCode: code,
  fields: [{ field }],
});
const nothingLeft = refusal(purchasingCommandErrors.nothingStillExpected, FIELD);

async function closeRest(
  body: ClosingBody,
  by: { user?: SeededUser; granted?: readonly string[]; at?: Home } = {},
) {
  const { user = home().user, granted = ALL_KEYS, at = home() } = by;
  const options = optionsFor(at, new Directory(), { granted });
  return executeCommand(
    await callerWith(user, granted),
    closeExpectedReceiptRestCommand({
      ...options,
      ports: { ...options.ports, restClosureReasons: () => [REST_REASON] },
    }),
    body,
  );
}

/** Someone who counted and confirmed nothing in these specs. */
function secondPerson(): SeededUser {
  const [user] = home().tenant.users.company;
  if (!user) {
    throw new Error('the fixture needs a company user');
  }
  return user;
}

const closuresOf = (id: string) => readAs(home().user, (tx) => findClosuresOf(tx, id));

const rowsOf = (tables: readonly PgTable[]) =>
  readAs(home().user, async (tx) => {
    const rows: unknown[][] = [];
    for (const table of tables) {
      rows.push(await tx.select().from(table));
    }
    return rows;
  });

beforeEach(async () => {
  await createSeries(home());
});

describe('closing the rest of a delivery', () => {
  it('#2102 TC1 stores the decision, closes the line and marks the delivery received', async () => {
    const { expectedReceiptId } = await partlyReceived('82', '4');
    const body = await closingOf(expectedReceiptId, '4');

    const closed = await closeRest(body, { granted: withoutApprove });

    expect(closed.data).toEqual({
      commandId: body.commandId,
      expectedReceiptId,
      version: body.expectedVersion + 1,
      status: 'received',
    });
    const [closure, ...others] = await closuresOf(expectedReceiptId);
    expect(others).toEqual([]);
    expect(closure).toMatchObject({
      expectedReceiptLineId: body.lines[0]?.expectedReceiptLineId,
      quantityValue: '4.000000',
      unit: 'EA',
      decision: 'claim',
      reasonCode: REST_REASON.code,
      note: 'Agreed by telephone',
      closedOn: HOST_BUSINESS_DATE,
      neededApproval: false,
      createdBy: home().user.id,
    });
    expect(await progressOf(expectedReceiptId)).toMatchObject({
      status: 'received',
      lines: [{ received: '82.000000', closed: '4.000000', stillExpected: '0.000000' }],
    });
    expect((await readForClosing(expectedReceiptId)).version).toBe(closed.data.version);
    expect(await auditedValues(home().user, closure?.id ?? '', 'decision')).toEqual(['claim']);
    expect(await auditedValues(home().user, expectedReceiptId, 'status')).toContain('received');
  });

  it('#2390 TC3 adds the damaged goods of the parts to the rest that is closed', async () => {
    const { expectedReceiptId, orderLineIds } = await declareDelivery(['86']);
    const [orderLineId = ''] = orderLineIds;
    const shorts = [{ quantity: '4', disposition: 'keep_open' as const }];
    await confirmCount(
      await saveCount(expectedReceiptId, [{ orderLineId, counted: '82', shorts, damaged: '4' }]),
      { granted: withoutApprove },
    );
    const body = await closingOf(expectedReceiptId, '4');

    await expect(closeRest(body, { granted: withoutApprove })).rejects.toMatchObject(
      refusal(purchasingCommandErrors.approvalRequired, 'lines.0'),
    );
    expect((await closeRest(body, { user: secondPerson() })).data.status).toBe('received');
  });

  it('#2102 TC2 needs a second person beyond the tolerance, and says so on the row', async () => {
    const { expectedReceiptId } = await partlyReceived('80', '6');
    const body = await closingOf(expectedReceiptId, '6');
    const closer = secondPerson();

    await expect(closeRest(body, { user: closer, granted: withoutApprove })).rejects.toMatchObject(
      refusal(purchasingCommandErrors.approvalRequired, 'lines.0'),
    );
    await expect(closeRest(body)).rejects.toMatchObject(
      refusal(purchasingCommandErrors.samePersonApproval, 'lines.0'),
    );
    expect(await closuresOf(expectedReceiptId)).toEqual([]);

    await closeRest(body, { user: closer });
    expect(await closuresOf(expectedReceiptId)).toMatchObject([
      { neededApproval: true, createdBy: closer.id },
    ]);
  });

  it('#2102 TC7 changes no goods receipt and no order line', async () => {
    const { expectedReceiptId } = await partlyReceived('82', '4');
    const untouched = [
      goodsReceipt,
      goodsReceiptLine,
      goodsReceiptDiscrepancy,
      goodsReceiptWaitingCharge,
      purchaseOrderLine,
    ];
    const before = await rowsOf(untouched);

    await closeRest(await closingOf(expectedReceiptId, '4'));

    expect(await rowsOf(untouched)).toEqual(before);
  });
});

describe('a rest that cannot be closed', () => {
  it('#2102 TC3 refuses a draft and a voided delivery', async () => {
    const { orderLineIds, expectedReceiptId: voided } = await declareDelivery(['86']);
    const draft = await executeCommand(
      await callerWith(home().user),
      saveExpectedReceiptCommand(hostOptions()),
      expectedReceiptBody(parties, {
        lineIds: orderLineIds,
        arrival: '2026-12-05',
        quantities: [{ value: '1', unit: 'EA' }],
      }),
    );
    await executeCommand(await callerWith(home().user), voidExpectedReceiptCommand(hostOptions()), {
      commandId: uuidv7(),
      expectedReceiptId: voided,
      expectedVersion: (await readForClosing(voided)).version,
      reason: 'Declared twice',
    });

    await expect(
      closeRest(await closingOf(draft.data.expectedReceiptId, '1')),
    ).rejects.toMatchObject({
      fields: [{ field: FIELD, message: 'The expected receipt is still a draft.' }],
    });
    await expect(closeRest(await closingOf(voided, '86'))).rejects.toMatchObject(
      refusal(purchasingCommandErrors.expectedReceiptVoided, FIELD),
    );
  });

  it('#2102 TC3 refuses a delivery with nothing still expected or with no confirmed part', async () => {
    const { expectedReceiptId: untouched } = await declareDelivery(['86']);
    const { expectedReceiptId: received } = await partlyReceived('82', '4');
    await closeRest(await closingOf(received, '4'));

    await expect(closeRest(await closingOf(untouched, '86'))).rejects.toMatchObject(nothingLeft);
    await expect(closeRest(await closingOf(received, '4'))).rejects.toMatchObject(nothingLeft);
  });

  it('#2102 TC3 refuses a delivery confirmed before parts were kept', async () => {
    const { tenant, branch, user } = home();
    const writer = { tenant, branchId: branch.id };
    const id = await readAs(user, async (tx) => {
      const expected = await insertExpectedReceiptWithLines(tx, writer, {
        supplierId: parties.supplierId,
        declared: ['86'],
      });
      await insertPart(tx, writer, {
        expected,
        lines: [{ line: expected.lines[0], counted: '82' }],
      });
      return expected.id;
    });

    await expect(closeRest(await closingOf(id, '4'))).rejects.toMatchObject(nothingLeft);
  });

  it('#2102 TC4 refuses while a goods receipt of the delivery is still a draft', async () => {
    const { expectedReceiptId, orderLineId } = await partlyReceived('82', '4');
    await saveCount(expectedReceiptId, [{ orderLineId, counted: '4' }]);

    await expect(closeRest(await closingOf(expectedReceiptId, '4'))).rejects.toMatchObject(
      refusal(purchasingCommandErrors.expectedReceiptInUse, FIELD),
    );
    expect(await closuresOf(expectedReceiptId)).toEqual([]);
  });

  it('#2102 TC5 refuses a version that is not the stored one', async () => {
    const { expectedReceiptId } = await partlyReceived('82', '4');
    const body = await closingOf(expectedReceiptId, '4', { expectedVersion: 1 });

    await expect(closeRest(body)).rejects.toMatchObject({
      code: 'WRITE-003',
      conflict: { version: 2 },
    });
  });

  it('#2102 TC6 answers a repeated command with the stored result and writes it once', async () => {
    const { expectedReceiptId } = await partlyReceived('82', '4');
    const body = await closingOf(expectedReceiptId, '4');

    const first = await closeRest(body);

    expect(await closeRest(body)).toEqual(first);
    expect(await closuresOf(expectedReceiptId)).toHaveLength(1);
    await expect(closeRest({ ...body, expectedVersion: 7 })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it('#2102 TC8 does not find a delivery of another branch', async () => {
    const { expectedReceiptId } = await partlyReceived('82', '4');
    const body = await closingOf(expectedReceiptId, '4');

    await expect(closeRest(body, { at: otherBranch() })).rejects.toMatchObject({
      message: `Expected receipt ${expectedReceiptId} was not found.`,
    });
  });

  it('#2102 TC9 refuses a reason the edition does not list, and writes nothing', async () => {
    const { expectedReceiptId } = await partlyReceived('82', '4');
    const body = await closingOf(expectedReceiptId, '4');
    const lines = body.lines.map((line) => ({ ...line, reasonCode: 'lost_interest' }));

    await expect(closeRest({ ...body, lines })).rejects.toMatchObject(
      refusal(closeRestErrors.restReasonUnknown, 'lines.0.reasonCode'),
    );
    expect(await closuresOf(expectedReceiptId)).toEqual([]);
  });
});
