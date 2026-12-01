import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import {
  changeStatusCommand,
  createLocationCommand,
  receiveStockCommand,
  setInspectionRequiredCommand,
} from '../../index';
import { balance, movement, movementLine, stockKey } from '../../infra/schema';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  ports,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';

function pieces(value: string) {
  return { value, unit: 'NAR' };
}

const database = useTestDatabase();
useFixtureDatabase(database);

describe('change status', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  async function run<Input, Result>(
    command: CommandDefinition<Input, Result>,
    body: unknown,
    granted?: ReadonlySet<string>,
  ) {
    return executeCommand(await callerOf(clerk(), granted), command, body);
  }

  /** Receives `quantity` of a new item on hold and returns what a decision needs. */
  async function holdStock(quantity: string, onBranch: 0 | 1 = 0) {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('storage', onBranch);
    await run(setInspectionRequiredCommand, {
      commandId: uuidv7(),
      itemId,
      inspectionRequired: true,
    });
    const received = await run(receiveStockCommand({ branchId: branchId(onBranch), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      sourceDocument: null,
      lines: [{ itemId, variantId: null, quantity: pieces(quantity), toLocationId: bin }],
    });
    return { itemId, holdKeyId: received.data.lines[0]?.toStockKeyId ?? '' };
  }

  function statusBody(holdKeyId: string, overrides: Record<string, unknown> = {}) {
    return {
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
      ...overrides,
    };
  }

  function change(body: unknown, options: { branch?: string; granted?: ReadonlySet<string> } = {}) {
    return run(
      changeStatusCommand({ branchId: options.branch ?? branchId(), ports }),
      body,
      options.granted,
    );
  }

  function movements() {
    return asUser(database, clerk(), (tx) => tx.select().from(movement));
  }

  function storedLines() {
    return asUser(database, clerk(), (tx) => tx.select().from(movementLine));
  }

  async function targetKeyOf(movementId: string) {
    const stored = (await storedLines()).find((row) => row.movementId === movementId);
    return stored?.toStockKeyId ?? '';
  }

  it('INV-T15 TC1 releases held stock to available with the disposition id', async () => {
    const { holdKeyId } = await holdStock('10');
    const dispositionId = uuidv7();
    const { data: released } = await change(statusBody(holdKeyId, { dispositionId }));
    const availableKeyId = await targetKeyOf(released.movementId);
    expect(await balanceOf(holdKeyId)).toBe('0.000000');
    expect(await balanceOf(availableKeyId)).toBe('10.000000');
    const posted = (await movements()).filter((row) => row.movementType === 'status_change');
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ dispositionId, reasonCode: 'quality_release' });
    const [line] = (await storedLines()).filter((row) => row.movementId === released.movementId);
    expect(line).toMatchObject({ fromStockKeyId: holdKeyId, toStockKeyId: availableKeyId });
    const [target] = await asUser(database, clerk(), (tx) =>
      tx.select().from(stockKey).where(eq(stockKey.id, availableKeyId)),
    );
    expect(target).toMatchObject({ status: 'available', statusReason: null });
  });

  it('INV-T15 TC2 releases part of the stock and then the rest', async () => {
    const { holdKeyId } = await holdStock('10');
    const first = await change(
      statusBody(holdKeyId, {
        lines: [
          {
            stockKeyId: holdKeyId,
            quantity: pieces('4'),
            toStatus: 'available',
            toStatusReason: null,
          },
        ],
      }),
    );
    expect(await balanceOf(holdKeyId)).toBe('6.000000');
    expect(await balanceOf(await targetKeyOf(first.data.movementId))).toBe('4.000000');
    await change(
      statusBody(holdKeyId, {
        lines: [
          {
            stockKeyId: holdKeyId,
            quantity: pieces('6'),
            toStatus: 'available',
            toStatusReason: null,
          },
        ],
      }),
    );
    expect(await balanceOf(holdKeyId)).toBe('0.000000');
  });

  it('INV-T15 TC3 blocks rejected stock with a reason', async () => {
    const { holdKeyId } = await holdStock('10');
    const { data: rejected } = await change(
      statusBody(holdKeyId, {
        reasonCode: 'quality_reject',
        lines: [
          {
            stockKeyId: holdKeyId,
            quantity: pieces('10'),
            toStatus: 'blocked',
            toStatusReason: 'rejected',
          },
        ],
      }),
    );
    const blockedKeyId = await targetKeyOf(rejected.movementId);
    const [blocked] = await asUser(database, clerk(), (tx) =>
      tx.select().from(stockKey).where(eq(stockKey.id, blockedKeyId)),
    );
    expect(blocked).toMatchObject({ status: 'blocked', statusReason: 'rejected' });
  });

  it('INV-T15 TC4 refuses a missing disposition, an unchanged status and a key of another branch', async () => {
    const { holdKeyId } = await holdStock('10');
    await expect(change(statusBody(holdKeyId, { dispositionId: null }))).rejects.toMatchObject({
      fields: [{ field: 'lines.0.stockKeyId', message: expect.stringContaining('awaiting_qc') }],
    });
    const sameStatus = {
      lines: [
        {
          stockKeyId: holdKeyId,
          quantity: pieces('1'),
          toStatus: 'quality_hold',
          toStatusReason: 'awaiting_qc',
        },
      ],
    };
    await expect(change(statusBody(holdKeyId, sameStatus))).rejects.toMatchObject({
      fields: [
        { field: 'lines.0.toStatus', message: expect.stringContaining('status_must_change') },
      ],
    });
    const elsewhere = await holdStock('5', 1);
    await expect(change(statusBody(elsewhere.holdKeyId))).rejects.toMatchObject({
      fields: [{ field: 'lines.0.stockKeyId' }],
    });
    expect(await balanceOf(holdKeyId)).toBe('10.000000');
  });

  it('INV-T15 TC5 refuses more than the balance and names the key and the free quantity', async () => {
    const { holdKeyId } = await holdStock('10');
    const tooMuch = {
      lines: [
        {
          stockKeyId: holdKeyId,
          quantity: pieces('11'),
          toStatus: 'available',
          toStatusReason: null,
        },
      ],
    };
    await expect(change(statusBody(holdKeyId, tooMuch))).rejects.toMatchObject({
      fields: [
        {
          field: 'lines.0.quantity',
          message: expect.stringContaining(`${holdKeyId} has 10 unreserved`),
        },
      ],
    });
    expect(await balanceOf(holdKeyId)).toBe('10.000000');
    expect(await movements()).toHaveLength(1);
  });

  it('INV-T15 TC6 cannot take reserved stock', async () => {
    const { holdKeyId } = await holdStock('10');
    await asUser(database, clerk(), (tx) =>
      tx.update(balance).set({ reservedBase: '3' }).where(eq(balance.stockKeyId, holdKeyId)),
    );
    const take = (value: string) =>
      statusBody(holdKeyId, {
        lines: [
          {
            stockKeyId: holdKeyId,
            quantity: pieces(value),
            toStatus: 'available',
            toStatusReason: null,
          },
        ],
      });
    await expect(change(take('8'))).rejects.toMatchObject({
      fields: [{ field: 'lines.0.quantity', message: expect.stringContaining('7 unreserved') }],
    });
    await change(take('7'));
    expect(await balanceOf(holdKeyId)).toBe('3.000000');
  });

  it('INV-T15 TC7 lets only one of two simultaneous releases take the stock', async () => {
    const { holdKeyId } = await holdStock('10');
    const six = {
      lines: [
        {
          stockKeyId: holdKeyId,
          quantity: pieces('6'),
          toStatus: 'available',
          toStatusReason: null,
        },
      ],
    };
    const outcomes = await Promise.allSettled([
      change(statusBody(holdKeyId, six)),
      change(statusBody(holdKeyId, six)),
    ]);
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    const refused = outcomes.find((outcome) => outcome.status === 'rejected');
    expect(refused?.status === 'rejected' && JSON.stringify(refused.reason)).toContain(
      'unreserved',
    );
    expect(await balanceOf(holdKeyId)).toBe('4.000000');
  });

  it('INV-T15 TC8 keeps every balance equal to the ledger', async () => {
    const { itemId, holdKeyId } = await holdStock('10');
    await change(
      statusBody(holdKeyId, {
        lines: [
          {
            stockKeyId: holdKeyId,
            quantity: pieces('4'),
            toStatus: 'available',
            toStatusReason: null,
          },
        ],
      }),
    );
    const lines = await storedLines();
    const net = new Map<string, string>();
    for (const row of lines) {
      const take = (keyId: string, sign: 1 | -1) => {
        const before = parseDecimal(net.get(keyId) ?? '0');
        const delta = parseDecimal(row.baseQuantity);
        net.set(keyId, plainString(sign === 1 ? before.plus(delta) : before.minus(delta)));
      };
      take(row.toStockKeyId, 1);
      take(row.fromStockKeyId, -1);
    }
    const keys = await asUser(database, clerk(), (tx) =>
      tx.select().from(stockKey).where(eq(stockKey.itemId, itemId)),
    );
    let total = parseDecimal('0');
    for (const key of keys) {
      const ledger = net.get(key.id) ?? '0';
      total = total.plus(parseDecimal(ledger));
      const stored = await balanceOf(key.id);
      expect(parseDecimal(stored ?? '0').equals(parseDecimal(ledger)) || stored === undefined).toBe(
        true,
      );
    }
    expect(total.isZero()).toBe(true);
  });

  it('INV-T15 TC12 refuses a status change without its permission', async () => {
    const { holdKeyId } = await holdStock('10');
    await expect(change(statusBody(holdKeyId), { granted: new Set() })).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    expect(await balanceOf(holdKeyId)).toBe('10.000000');
  });

  it('INV-T15 TC12 refuses the policy and location commands without their permissions', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await expect(
      run(
        setInspectionRequiredCommand,
        { commandId: uuidv7(), itemId, inspectionRequired: true },
        new Set(),
      ),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      run(
        createLocationCommand({ branchId: branchId() }),
        { commandId: uuidv7(), parentId: null, locationType: 'storage', code: 'X-1', name: 'X' },
        new Set(),
      ),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
  });
});
