import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  closeMaterialRequestCommand,
  holdMaterialRequest,
  issueAgainstRequestCommand,
  PRODUCTION_ORDER_DOCUMENT_TYPE,
  releaseReservationsCommand,
  type HeldMaterialRequest,
} from '../../index';
import { allocate, raise, receive } from './allocation-fixtures';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  callerOf,
  clerk,
  ports,
  seedItem,
  seedMaterialRequestSeries,
  useFixtureDatabase,
} from './inventory-fixtures';
import { stillPending } from './still-pending';

const database = useTestDatabase();
useFixtureDatabase(database);

const BUSINESS_DATE = '2026-12-11';
const WAIT_MS = 250;
const withStoreRights = new Set([
  'inventory.issue-production.save',
  'inventory.allocation.cancel',
  'inventory.material-request.cancel',
]);

/** A request for 4 kg, held in full, that serves a production order. */
async function heldRequest() {
  const itemId = await seedItem({ unit: 'KGM' });
  await receive(itemId, '10');
  const id = uuidv7();
  const forDocument = { type: PRODUCTION_ORDER_DOCUMENT_TYPE, id, code: `PO-${id.slice(-6)}` };
  const { requestId, lineIds } = await raise([{ itemId, value: '4' }], forDocument);
  const [reservationId = ''] = await allocate(lineIds);
  return { requestId, reservationId, forDocument };
}

async function issue(held: { requestId: string; reservationId: string }, value: string) {
  return executeCommand(
    await callerOf(clerk(), withStoreRights),
    issueAgainstRequestCommand({ branchId: branchId(), ports }),
    {
      commandId: uuidv7(),
      businessDate: BUSINESS_DATE,
      materialRequestId: held.requestId,
      lines: [{ reservationId: held.reservationId, quantity: { value, unit: 'KGM' } }],
    },
  );
}

async function release(reservationId: string) {
  return executeCommand(
    await callerOf(clerk(), withStoreRights),
    releaseReservationsCommand({ branchId: branchId(), ports }),
    {
      commandId: uuidv7(),
      businessDate: BUSINESS_DATE,
      reasonCode: 'plan_changed',
      reservationIds: [reservationId],
    },
  );
}

const hold = (materialRequestId: string, heldBranchId = branchId(), user = clerk()) =>
  asUser(database, user, (tx) =>
    holdMaterialRequest(tx, { materialRequestId, branchId: heldBranchId }),
  );

/** Holds the request in a transaction that stays open until `finish` runs. */
async function holdUntilFinished(
  materialRequestId: string,
  heldBranchId = branchId(),
  user = clerk(),
) {
  let finish: () => void = () => undefined;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let transaction: Promise<void> = Promise.resolve();
  const answer = await new Promise<HeldMaterialRequest | null>((resolve, reject) => {
    transaction = asUser(database, user, async (tx) => {
      resolve(await holdMaterialRequest(tx, { materialRequestId, branchId: heldBranchId }));
      await finished;
    });
    transaction.catch(reject);
  });
  return {
    answer,
    finish: async () => {
      finish();
      await transaction;
    },
  };
}

describe('hold a material request', () => {
  beforeAll(seedMaterialRequestSeries);

  it('#1852 TC1 answers the open request with the document it serves', async () => {
    const { requestId, forDocument } = await heldRequest();

    expect(await hold(requestId)).toEqual({
      materialRequestId: requestId,
      number: expect.stringMatching(/\d+$/),
      version: 1,
      forDocument,
      isOpen: true,
      hasIssues: false,
    });
  });

  it('#1852 TC1 answers no document for a request that serves none', async () => {
    const { requestId } = await raise([{ itemId: await seedItem({ unit: 'KGM' }), value: '4' }]);

    expect(await hold(requestId)).toMatchObject({ forDocument: null, isOpen: true });
  });

  it('#1852 TC1 keeps an issue waiting until the transaction ends', async () => {
    const held = await heldRequest();
    const holding = await holdUntilFinished(held.requestId);

    const issuing = issue(held, '1');
    try {
      expect(await stillPending(issuing, WAIT_MS)).toBe(true);
    } finally {
      await holding.finish();
    }

    expect((await issuing).data.requestState).toBe('open');
  });

  it('#1852 TC2 says that something was issued after an issue of part of a line', async () => {
    const held = await heldRequest();
    await issue(held, '0.5');

    expect(await hold(held.requestId)).toMatchObject({ isOpen: true, hasIssues: true });
  });

  it('#1852 TC2 says that nothing was issued when a hold was only let go', async () => {
    const held = await heldRequest();
    await release(held.reservationId);

    expect(await hold(held.requestId)).toMatchObject({ isOpen: true, hasIssues: false });
  });

  it('#1852 TC2 tells a closed request with issues apart from an open one', async () => {
    const held = await heldRequest();
    await issue(held, '1');
    await executeCommand(
      await callerOf(clerk(), withStoreRights),
      closeMaterialRequestCommand({ branchId: branchId() }),
      { commandId: uuidv7(), materialRequestId: held.requestId, version: 1 },
    );

    expect(await hold(held.requestId)).toMatchObject({
      version: 2,
      isOpen: false,
      hasIssues: true,
    });
  });

  it('#1852 TC3 answers null for an unknown request', async () => {
    expect(await hold(uuidv7())).toBeNull();
  });

  it('#1852 TC3 answers null and locks nothing for a request of another branch', async () => {
    const { requestId } = await heldRequest();
    const { corporate } = homeTenant(database).users;
    // This user sees both branches, so only the branch asked for keeps the row out.
    const holding = await holdUntilFinished(requestId, branchId(1), corporate);
    const rightHold = hold(requestId);
    try {
      expect(holding.answer).toBeNull();
      expect(await rightHold).toMatchObject({ materialRequestId: requestId });
    } finally {
      await holding.finish();
    }
  });

  it('#1852 TC3 answers null to a user whose scope leaves the branch out', async () => {
    const { requestId } = await heldRequest();

    expect(await hold(requestId, branchId(), tenantBranchUser(homeTenant(database), 1))).toBeNull();
  });

  it('#1852 TC4 a second hold of the same request waits for the first transaction', async () => {
    const { requestId } = await heldRequest();
    const first = await holdUntilFinished(requestId);

    const second = hold(requestId);
    try {
      expect(await stillPending(second, WAIT_MS)).toBe(true);
    } finally {
      await first.finish();
    }

    expect(await second).toEqual(first.answer);
  });
});
