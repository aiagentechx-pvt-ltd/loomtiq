import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import {
  readEarlierStockKeys,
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

const DOCUMENT = { type: 'doc_a', id: '0199b2a0-7c31-7abc-8def-0000000000a2', code: 'DOC-2' };
const options = () => ({ branchId: branchId(), ports });
const header = () => ({
  commandId: uuidv7(),
  businessDate: '2026-12-05',
  sourceDocument: DOCUMENT,
});

/** A place with 10 kg of a new item. */
async function received() {
  const placeId = await seedLocation('storage');
  const line = { itemId: await seedItem({ unit: 'KGM' }), variantId: null, toLocationId: placeId };
  const { data: receipt } = await runCommand(receiveStockCommand(options()), {
    ...header(),
    lines: [{ ...line, quantity: qty('10', 'KGM') }],
  });
  return { placeId, stockKeyId: receipt.lines[0]?.toStockKeyId ?? '' };
}

/** Moves 4 kg to a place. Gives the movement and the stock key they lie under now. */
async function moveTo(toLocationId: string, stockKeyId: string) {
  const { data: moved } = await runCommand(transferCommand(options()), {
    ...header(),
    lines: [{ stockKeyId, quantity: qty('4', 'KGM'), toLocationId }],
  });
  return { movementId: moved.movementId, stockKeyId: moved.lines[0]?.toStockKeyId ?? '' };
}

const earlierKeysOf = async (stockKeyId: string, user = clerk()) =>
  (await asUser(database, user, (tx) => readEarlierStockKeys(tx, [stockKeyId]))).get(stockKeyId);

describe('the stock keys that stock was moved from', () => {
  beforeEach(() => database.reset());

  it('#1961 TC1 gives every earlier key of stock that was moved three times', async () => {
    const first = await received();
    const second = await moveTo(await seedLocation('storage'), first.stockKeyId);
    const third = await moveTo(await seedLocation('storage'), second.stockKeyId);

    const last = await moveTo(await seedLocation('storage'), third.stockKeyId);

    expect(await earlierKeysOf(last.stockKeyId)).toEqual(
      new Set([first.stockKeyId, second.stockKeyId, third.stockKeyId]),
    );
  });

  it('#1961 TC2 gives nothing for stock that lies where it was received', async () => {
    const { stockKeyId } = await received();

    expect(await earlierKeysOf(stockKeyId)).toEqual(new Set());
  });

  it('#1961 TC3 leaves out a move that was reversed, and gives where the reversal brought the stock back from', async () => {
    const { stockKeyId } = await received();
    const moved = await moveTo(await seedLocation('storage'), stockKeyId);
    await runCommand(reverseDocumentMovementCommand(options()), {
      ...header(),
      movementId: moved.movementId,
      reasonCode: 'wrong_place',
    });

    expect(await earlierKeysOf(moved.stockKeyId)).toEqual(new Set());
    expect(await earlierKeysOf(stockKeyId)).toEqual(new Set([moved.stockKeyId]));
  });

  it('#1961 TC4 gives the other key of stock that was moved away and back', async () => {
    const { placeId, stockKeyId } = await received();
    const moved = await moveTo(await seedLocation('storage'), stockKeyId);
    await moveTo(placeId, moved.stockKeyId);

    expect(await earlierKeysOf(stockKeyId)).toEqual(new Set([moved.stockKeyId]));
  });

  it('#1961 TC5 shows nothing to a person of another tenant', async () => {
    const { stockKeyId } = await received();
    const moved = await moveTo(await seedLocation('storage'), stockKeyId);
    const [, otherTenant] = database.fixture.tenants;
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }

    expect(await earlierKeysOf(moved.stockKeyId, otherTenant.users.corporate)).toEqual(new Set());
  });
});
