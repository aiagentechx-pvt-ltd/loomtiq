import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import {
  changeStatusCommand,
  readStockKeysTakenFrom,
  receiveStockCommand,
  reverseDocumentMovementCommand,
  transferCommand,
} from '../../index';
import {
  branchId,
  clerk,
  ports,
  qty,
  runCommand,
  seedItem,
  seedLocation,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

const DAY = '2026-12-05';
const DOCUMENT = { type: 'doc_a', id: '0199b2a0-7c31-7abc-8def-0000000000a1', code: 'DOC-1' };
const options = () => ({ branchId: branchId(), ports });

/** Receives 10 kg of a new item at a new place. */
async function received() {
  const toLocationId = await seedLocation('storage');
  const line = { itemId: await seedItem({ unit: 'KGM' }), variantId: null, toLocationId };
  const { data: receipt } = await runCommand(receiveStockCommand(options()), {
    commandId: uuidv7(),
    businessDate: DAY,
    sourceDocument: DOCUMENT,
    lines: [{ ...line, quantity: qty('10', 'KGM') }],
  });
  return { movementId: receipt.movementId, stockKeyId: receipt.lines[0]?.toStockKeyId ?? '' };
}

/** Moves 4 of the 10 kg to another place, and gives the movement. */
async function transferFrom(stockKeyId: string): Promise<string> {
  const { data: moved } = await runCommand(transferCommand(options()), {
    commandId: uuidv7(),
    businessDate: DAY,
    sourceDocument: DOCUMENT,
    lines: [{ stockKeyId, quantity: qty('4', 'KGM'), toLocationId: await seedLocation('storage') }],
  });
  return moved.movementId;
}

const reverse = (movementId: string) =>
  runCommand(reverseDocumentMovementCommand(options()), {
    commandId: uuidv7(),
    businessDate: DAY,
    movementId,
    sourceDocument: DOCUMENT,
    reasonCode: 'wrong_weight',
  });

const takenFromAmong = (stockKeyIds: readonly string[], user = clerk()) =>
  asUser(database, user, (tx) => readStockKeysTakenFrom(tx, stockKeyIds));

describe('stock keys that stock was taken from', () => {
  beforeEach(() => database.reset());

  it('#1944 TC1 gives the key of stock that was moved, and not one that was only filled', async () => {
    const [moved, untouched] = [await received(), await received()];
    await transferFrom(moved.stockKeyId);

    expect(await takenFromAmong([moved.stockKeyId, untouched.stockKeyId])).toEqual(
      new Set([moved.stockKeyId]),
    );
  });

  it('#1944 TC2 gives the key of stock whose status was changed', async () => {
    const { stockKeyId } = await received();
    await runCommand(changeStatusCommand(options()), {
      commandId: uuidv7(),
      businessDate: DAY,
      reasonCode: 'write_off',
      dispositionId: null,
      lines: [
        {
          stockKeyId,
          quantity: qty('1', 'KGM'),
          toStatus: 'damaged',
          toStatusReason: null,
        },
      ],
    });

    expect(await takenFromAmong([stockKeyId])).toEqual(new Set([stockKeyId]));
  });

  it('#1944 TC3 leaves out what a reversal took back', async () => {
    const { movementId, stockKeyId } = await received();
    await reverse(movementId);

    expect(await takenFromAmong([stockKeyId])).toEqual(new Set());
  });

  it('#1944 TC4 leaves out a movement that was reversed', async () => {
    const { stockKeyId } = await received();
    await reverse(await transferFrom(stockKeyId));

    expect(await takenFromAmong([stockKeyId])).toEqual(new Set());
  });

  it('#1944 TC5 shows nothing to a person of another tenant', async () => {
    const { stockKeyId } = await received();
    await transferFrom(stockKeyId);
    const [, otherTenant] = database.fixture.tenants;
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }

    expect(await takenFromAmong([stockKeyId], otherTenant.users.corporate)).toEqual(new Set());
  });

  it('#1944 gives nothing when no key is asked', async () => {
    expect(await takenFromAmong([])).toEqual(new Set());
  });
});
