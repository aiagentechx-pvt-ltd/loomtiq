import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand, WriteError, WriteErrorCode } from '@loomtiq/write';
import {
  changeStatusCommand,
  readLedger,
  receiveStockCommand,
  setInspectionRequiredCommand,
} from '../../index';
import { movementLine } from '../../infra/schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  callerOf,
  clerk,
  ports,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { stockReadPorts, stockReaderOf } from './stock-read-fixture';

const readPorts = stockReadPorts(
  [
    { key: 'qc_pending', label: 'QC pending', tone: 'amber', order: 1 },
    { key: 'available', label: 'Available', tone: 'teal', order: 2 },
  ],
  [
    { stateKey: 'qc_pending', statuses: ['quality_hold'], statusReasons: ['awaiting_qc'] },
    { stateKey: 'available', statuses: ['available'] },
  ],
);

const database = useTestDatabase();
useFixtureDatabase(database);

function readerOf(user = clerk()) {
  return stockReaderOf(database, user);
}

function pieces(value: string) {
  return { value, unit: 'NAR' };
}

async function toKeyOf(movementId: string) {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select().from(movementLine).where(eq(movementLine.movementId, movementId)),
  );
  return row?.toStockKeyId ?? '';
}

async function holdAndRelease() {
  const itemId = await seedItem({ unit: 'NAR' });
  const bin = await seedLocation('receiving');
  await executeCommand(await callerOf(clerk()), setInspectionRequiredCommand, {
    commandId: uuidv7(),
    itemId,
    inspectionRequired: true,
  });
  const sourceId = uuidv7();
  const received = await executeCommand(
    await callerOf(clerk()),
    receiveStockCommand({ branchId: branchId(), ports }),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      sourceDocument: { type: 'goods_receipt', id: sourceId, code: 'GR-LEDGER' },
      lines: [{ itemId, variantId: null, quantity: pieces('10'), toLocationId: bin }],
    },
  );
  const holdKeyId = received.data.lines[0]?.toStockKeyId ?? '';
  const released = await executeCommand(
    await callerOf(clerk()),
    changeStatusCommand({ branchId: branchId(), ports }),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-03',
      reasonCode: 'quality_release',
      dispositionId: uuidv7(),
      lines: [
        {
          stockKeyId: holdKeyId,
          quantity: pieces('10'),
          toStatus: 'available',
          toStatusReason: null,
        },
      ],
    },
  );
  return {
    itemId,
    holdKeyId,
    availableKeyId: await toKeyOf(released.data.movementId),
    sourceId,
    bin,
  };
}

describe('ledger reads', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-T16 TC7 lists receipt and release by stock key, newest first', async () => {
    const seeded = await holdAndRelease();
    const page = await readLedger(readerOf(), readPorts, {
      stockKeyId: seeded.holdKeyId,
      pageSize: 50,
    });
    expect(page.rows.length).toBeGreaterThanOrEqual(2);
    expect(page.rows[0]?.movementType).toBe('status_change');
    expect(page.rows[0]).toMatchObject({
      reasonCode: 'quality_release',
      postedBy: { id: clerk().id, name: clerk().email },
      baseQuantity: { value: '10', unit: 'NAR' },
      from: { status: 'quality_hold' },
      to: { status: 'available' },
    });
    const receipt = page.rows.find((row) => row.movementType === 'receipt');
    expect(receipt).toMatchObject({
      sourceDocument: { type: 'goods_receipt', id: seeded.sourceId, code: 'GR-LEDGER' },
      to: { locationId: seeded.bin, status: 'quality_hold' },
      baseQuantity: { value: '10', unit: 'NAR' },
      quantity: { value: '10', unit: 'NAR' },
    });
  });

  it('INV-T16 TC8 filters by item, dates and movement type; refuses both or neither', async () => {
    const seeded = await holdAndRelease();
    const byItem = await readLedger(readerOf(), readPorts, {
      itemId: seeded.itemId,
      from: '2026-12-02',
      to: '2026-12-03',
      movementType: 'receipt',
      pageSize: 50,
    });
    expect(byItem.rows).toHaveLength(1);
    expect(byItem.rows[0]?.movementType).toBe('receipt');
    try {
      await readLedger(readerOf(), readPorts, { pageSize: 50 });
      expect.fail('expected WRITE-001 for neither target');
    } catch (error) {
      expect(error).toBeInstanceOf(WriteError);
      if (!(error instanceof WriteError)) {
        throw error;
      }
      expect(error.code).toBe(WriteErrorCode.invalid);
    }
    try {
      await readLedger(readerOf(), readPorts, {
        stockKeyId: seeded.holdKeyId,
        itemId: seeded.itemId,
        pageSize: 50,
      });
      expect.fail('expected WRITE-001 for both targets');
    } catch (error) {
      expect(error).toBeInstanceOf(WriteError);
      if (!(error instanceof WriteError)) {
        throw error;
      }
      expect(error.code).toBe(WriteErrorCode.invalid);
    }
  });

  it('INV-T16 TC10 hides ledger rows of the other branch', async () => {
    const seeded = await holdAndRelease();
    await executeCommand(
      await callerOf(clerk()),
      receiveStockCommand({ branchId: branchId(1), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        sourceDocument: null,
        lines: [
          {
            itemId: await seedItem({ unit: 'NAR' }),
            variantId: null,
            quantity: pieces('2'),
            toLocationId: await seedLocation('storage', 1),
          },
        ],
      },
    );
    const branchUser = tenantBranchUser(homeTenant(database), 0);
    const page = await readLedger(readerOf(branchUser), readPorts, {
      stockKeyId: seeded.holdKeyId,
      pageSize: 50,
    });
    expect(page.rows.length).toBeGreaterThan(0);
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }
    const foreign = await readLedger(readerOf(otherTenant.users.corporate), readPorts, {
      stockKeyId: seeded.holdKeyId,
      pageSize: 50,
    });
    expect(foreign.rows).toHaveLength(0);
  });
});
