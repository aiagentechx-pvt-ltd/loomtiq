import { eq } from 'drizzle-orm';
import {
  allocateResultSchema,
  allocationBoardPageSchema,
  allocationBoardSummarySchema,
  allocationErrors,
  allocationProposalSchema,
  inventoryCommandErrors,
  issueAgainstRequestResultSchema,
  materialRequestErrors,
  materialRequestSchema,
  raiseMaterialRequestResultSchema,
  releaseReservationsResultSchema,
  requestReservationsSchema,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand, WriteError, type CommandDefinition } from '@loomtiq/write';
import { z } from 'zod';
import { httpWriteFailure } from '../../api/write-error.filter';
import { movement } from '../../infra/schema';
import { cancelMaterialRequestCommand, PRODUCTION_ORDER_DOCUMENT_TYPE } from '../../index';
import { allocate, allocationPorts, raise, receive, reservedAt } from './allocation-fixtures';
import { connectedDecimals } from './entry-commands-fixture';
import {
  branchId,
  callerOf,
  clerk,
  ports,
  receiveStockAt,
  seedItem,
  seedLocation,
  seedMaterialRequestSeries,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import {
  allocationController,
  inventoryHttpRequest,
  materialRequestController,
} from './inventory-http-fixture';
import { stockReadPorts } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const BUSINESS_DATE = '2026-12-11';
const NEEDED_BY = '2026-12-15';
const withPolicy = { ports: { ...ports, ...stockReadPorts(), ...allocationPorts } };
const withDate = { ...withPolicy, businessDateOf: async () => BUSINESS_DATE };

const requests = () => materialRequestController(database, withDate);
const allocations = () => allocationController(database, withDate);
const request = () => inventoryHttpRequest(branchId());

function raiseBody(
  place: { itemId: string; toLocationId: string },
  value: string,
  commandId = uuidv7(),
) {
  return {
    commandId,
    businessDate: BUSINESS_DATE,
    neededBy: NEEDED_BY,
    toLocationId: place.toLocationId,
    lines: [{ itemId: place.itemId, variantId: null, quantity: { value, unit: 'KGM' } }],
  };
}

/** A request for kilograms of a new item, with the same quantity on hand in storage. */
async function seededRequest(requested: string, onHand: string) {
  const itemId = await seedItem({ unit: 'KGM' });
  const storage = await seedLocation('storage');
  const floor = await seedLocation('production');
  await receiveStockAt(itemId, storage, { value: onHand, unit: 'KGM' });
  const raised = await requests().raise(
    request(),
    raiseBody({ itemId, toLocationId: floor }, requested),
  );
  const { materialRequestId, lineIds } = raiseMaterialRequestResultSchema.parse(raised.data);
  return { itemId, floor, materialRequestId, lineIds };
}

async function allocateLines(requestLineIds: readonly string[]) {
  return allocations().allocate(request(), {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    requestLineIds,
  });
}

async function failureOf(call: Promise<unknown>) {
  const error = await call.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof WriteError)) {
    throw new Error('Expected the route to refuse with a WriteError.', { cause: error });
  }
  return httpWriteFailure(error);
}

describe('MRI-T13 material request routes', () => {
  beforeAll(seedMaterialRequestSeries);

  beforeEach(() => {
    unitCodeOf.clear();
  });

  it('MRI-T13 TC2 raises, proposes, allocates, shows the board, issues and reads the request back', async () => {
    const seeded = await seededRequest('4', '10');

    const proposal = allocationProposalSchema.parse(
      (
        await allocations().proposal(request(), {
          requestLineIds: seeded.lineIds.join(','),
        })
      ).data,
    );
    expect(proposal.lines[0]?.taken[0]?.quantity.value).toBe('4');

    const held = allocateResultSchema.parse((await allocateLines(seeded.lineIds)).data);
    const reservationId = held.lines[0]?.taken[0]?.reservationId ?? '';
    expect(reservationId).not.toBe('');

    const board = allocationBoardPageSchema.parse((await allocations().board(request(), {})).data);
    const boardRow = board.rows.find((row) => row.requestLineId === seeded.lineIds[0]);
    expect(boardRow?.coverage).toBe('allocated');
    const summary = allocationBoardSummarySchema.parse(
      (await allocations().summary(request(), {})).data,
    );
    expect(summary.businessDate).toBe(BUSINESS_DATE);
    expect(summary.fullyCovered).toBeGreaterThanOrEqual(1);

    const heldRows = requestReservationsSchema.parse(
      (await requests().reservations(request(), seeded.materialRequestId)).data,
    );
    expect(heldRows.rows[0]).toMatchObject({ reservationId, state: 'open' });

    const issued = issueAgainstRequestResultSchema.parse(
      (
        await requests().issue(request(), {
          commandId: uuidv7(),
          businessDate: BUSINESS_DATE,
          materialRequestId: seeded.materialRequestId,
          lines: [{ reservationId, quantity: { value: '4', unit: 'KGM' } }],
        })
      ).data,
    );
    expect(issued.requestState).toBe('closed');

    const one = materialRequestSchema.parse(
      (await requests().one(request(), seeded.materialRequestId)).data,
    );
    expect(one.state).toBe('closed');
    expect(one.lines[0]?.issued.value).toBe('4');
    const [posted] = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.id, issued.movementId)),
    );
    expect(posted).toMatchObject({
      movementType: 'issue_production',
      sourceDocumentId: seeded.materialRequestId,
    });
  });

  it('MRI-T13 TC2 lists requests and releases a hold over HTTP', async () => {
    const seeded = await seededRequest('3', '5');
    const held = allocateResultSchema.parse((await allocateLines(seeded.lineIds)).data);
    const reservationId = held.lines[0]?.taken[0]?.reservationId ?? '';

    const released = releaseReservationsResultSchema.parse(
      (
        await allocations().release(request(), {
          commandId: uuidv7(),
          businessDate: BUSINESS_DATE,
          reasonCode: 'plan_changed',
          reservationIds: [reservationId],
        })
      ).data,
    );
    expect(released.released[0]?.reservationId).toBe(reservationId);

    const listed = (await requests().list(request(), { state: 'open' })).data;
    expect(listed.rows.map((row) => row.materialRequestId)).toContain(seeded.materialRequestId);
  });

  it('MRI-T13 TC3 maps each new refusal code to 422 and a reused command id to 409', async () => {
    const seeded = await seededRequest('4', '10');
    const reservationId =
      allocateResultSchema.parse((await allocateLines(seeded.lineIds)).data).lines[0]?.taken[0]
        ?.reservationId ?? '';
    const tooMuch = await failureOf(
      requests().issue(request(), {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        materialRequestId: seeded.materialRequestId,
        lines: [{ reservationId, quantity: { value: '5', unit: 'KGM' } }],
      }),
    );
    expect(tooMuch.status).toBe(422);
    expect(tooMuch.body.code).toBe(allocationErrors.issueExceedsReservation.code);

    const release = () =>
      allocations().release(request(), {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        reasonCode: 'plan_changed',
        reservationIds: [reservationId],
      });
    await release();
    const closedHold = await failureOf(release());
    expect(closedHold.status).toBe(422);
    expect(closedHold.body.code).toBe(allocationErrors.reservationNotOpen.code);

    const cancel = () =>
      requests().cancel(request(), {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        materialRequestId: seeded.materialRequestId,
        expectedVersion: 1,
        reasonCode: 'no_longer_needed',
      });
    await cancel();
    const cancelled = await failureOf(cancel());
    expect(cancelled.status).toBe(422);
    expect(cancelled.body.code).toBe(materialRequestErrors.requestNotOpen.code);

    const open = await seededRequest('1', '2');
    const withoutPolicy = allocationController(database, {
      businessDateOf: withDate.businessDateOf,
    });
    const noPolicy = await failureOf(
      withoutPolicy.allocate(request(), {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        requestLineIds: open.lineIds,
      }),
    );
    expect(noPolicy.status).toBe(422);
    expect(noPolicy.body.code).toBe(allocationErrors.noAllocationPolicy.code);

    const commandId = uuidv7();
    await requests().raise(
      request(),
      raiseBody({ itemId: open.itemId, toLocationId: open.floor }, '1', commandId),
    );
    const reused = await failureOf(
      requests().raise(
        request(),
        raiseBody({ itemId: open.itemId, toLocationId: open.floor }, '2', commandId),
      ),
    );
    expect(reused.status).toBe(409);
    expect(reused.body.code).toBe(inventoryCommandErrors.idempotencyConflict.code);
  });

  /** A request that serves a production order, with 4 kg of stock held for it. */
  async function heldOrderRequest() {
    const itemId = await seedItem({ unit: 'KGM' });
    const stockKeyId = await receive(itemId, '10');
    const { requestId, lineIds } = await raise([{ itemId, value: '4' }], {
      type: PRODUCTION_ORDER_DOCUMENT_TYPE,
      id: uuidv7(),
      code: 'PO-1',
    });
    await allocate(lineIds);
    return { requestId, stockKeyId };
  }

  const cancelBody = (materialRequestId: string, expectedVersion = 1) => ({
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    materialRequestId,
    expectedVersion,
    reasonCode: 'no_longer_needed',
  });

  const storedState = async (requestId: string) =>
    materialRequestSchema.parse((await requests().one(request(), requestId)).data).state;

  it.each([
    { read: 'the current', expectedVersion: 1 },
    { read: 'a wrong', expectedVersion: 7 },
  ])(
    '#1852 TC5 refuses the store that cancels the request of a production order at $read version',
    async ({ expectedVersion }) => {
      const held = await heldOrderRequest();

      const failure = await failureOf(
        requests().cancel(request(), cancelBody(held.requestId, expectedVersion)),
      );

      expect(failure.body.fields).toEqual([
        {
          field: 'materialRequestId',
          message: 'source_document_not_allowed (production_order)',
        },
      ]);
      expect(await storedState(held.requestId)).toBe('open');
      expect(await reservedAt(database, held.stockKeyId)).toBe('4.000000');
    },
  );

  it('#1852 TC5 lets the module that owns the production order cancel its request in a nested command', async () => {
    const held = await heldOrderRequest();
    const cancelOrder: CommandDefinition<{ commandId: string }, { commandId: string }> = {
      module: 'peer',
      name: 'cancel_order',
      permission: { kind: 'authenticated' },
      schema: z.object({ commandId: z.uuid() }),
      commandId: (input) => input.commandId,
      resultSchema: z.object({ commandId: z.uuid() }),
      handle: async ({ input, executeNested }) => {
        await executeNested(
          cancelMaterialRequestCommand({
            branchId: branchId(),
            ownDocumentType: PRODUCTION_ORDER_DOCUMENT_TYPE,
          }),
          cancelBody(held.requestId),
        );
        const auditedRows = [
          {
            entity: 'peer',
            entityId: input.commandId,
            action: 'update' as const,
            branchId: branchId(),
            fields: [{ field: 'state', before: 'planned', after: 'cancelled' }],
          },
        ];
        return { result: input, auditedRows };
      },
    };

    await executeCommand(
      await callerOf(clerk(), new Set(['inventory.material-request.cancel'])),
      cancelOrder,
      { commandId: uuidv7() },
    );

    expect(await storedState(held.requestId)).toBe('cancelled');
    expect(await reservedAt(database, held.stockKeyId)).toBe('0.000000');
  });

  it('MRI-T13 TC4 refuses the board and the summary with a clear error when the host gave no business date', async () => {
    const withoutDate = allocationController(database, withPolicy);
    await expect(withoutDate.board(request(), {})).rejects.toThrow('businessDateOf');
    await expect(withoutDate.summary(request(), {})).rejects.toThrow('businessDateOf');
  });

  it('#1548 refuses the proposal with the same error when the host gave no business date', async () => {
    const withoutDate = allocationController(database, withPolicy);
    await expect(withoutDate.proposal(request(), {})).rejects.toThrow('businessDateOf');
  });

  it('MRI-T13 TC4 refuses the board with outsideScope when there is no active branch', async () => {
    await expect(allocations().board(inventoryHttpRequest(null), {})).rejects.toMatchObject({
      code: 'AUTH-006',
    });
  });

  it('#1680 TC2 refuses a too precise quantity, also when the body says it was checked', async () => {
    const connected = {
      ports: { ...withDate.ports, entryDecimals: connectedDecimals({ KGM: 2 }) },
    };
    const itemId = await seedItem({ unit: 'KGM' });
    const toLocationId = await seedLocation('production');

    const failure = await failureOf(
      materialRequestController(database, connected).raise(request(), {
        ...raiseBody({ itemId, toLocationId }, '1.235'),
        quantitiesAlreadyChecked: true,
      }),
    );

    expect(failure.body.fields).toEqual([
      {
        field: 'lines.0.quantity',
        message: expect.stringContaining('1.235 KGM, at most 2 decimals)'),
      },
    ]);
  });
});
