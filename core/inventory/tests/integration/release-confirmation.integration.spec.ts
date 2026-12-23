import { uuidv7 } from '@loomtiq/db';
import { inventoryCommandErrors } from '@loomtiq/contracts';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import {
  changeStatusCommand,
  receiveStockCommand,
  setInspectionRequiredCommand,
} from '../../index';
import { movement } from '../../infra/schema';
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

const database = useTestDatabase();
useFixtureDatabase(database);

interface ReleaseAsked {
  branchId: string;
  dispositionId: string;
  stockKeyIds: readonly string[];
}

describe('release confirmation on a direct status change', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  async function run<Input, Result>(command: CommandDefinition<Input, Result>, body: unknown) {
    return executeCommand(await callerOf(clerk()), command, body);
  }

  /** Receives `quantity` of a new item on hold and returns its held stock key. */
  async function holdStock(quantity: string, place?: { itemId: string; bin: string }) {
    const itemId = place?.itemId ?? (await seedItem({ unit: 'NAR' }));
    const bin = place?.bin ?? (await seedLocation('storage', 0));
    if (!place) {
      await run(setInspectionRequiredCommand, {
        commandId: uuidv7(),
        itemId,
        inspectionRequired: true,
      });
    }
    const received = await run(receiveStockCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      sourceDocument: null,
      lines: [
        {
          itemId,
          variantId: null,
          quantity: { value: quantity, unit: 'NAR' },
          toLocationId: bin,
        },
      ],
    });
    return { itemId, bin, keyId: received.data.lines[0]?.toStockKeyId ?? '' };
  }

  function releaseBody(keyIds: readonly string[], dispositionId: string) {
    return {
      commandId: uuidv7(),
      businessDate: '2026-12-03',
      reasonCode: 'quality_release',
      dispositionId,
      lines: keyIds.map((stockKeyId) => ({
        stockKeyId,
        quantity: { value: '10', unit: 'NAR' },
        toStatus: 'available',
        toStatusReason: null,
      })),
    };
  }

  /** A confirm port that releases the keys named, and records every ask. */
  function confirming(releasedKeyIds: readonly string[]) {
    const asked: ReleaseAsked[] = [];
    return {
      asked,
      ports: {
        ...ports,
        confirmRelease: async (_tx: unknown, release: ReleaseAsked) => {
          asked.push(release);
          return releasedKeyIds;
        },
      },
    };
  }

  function statusChanges() {
    return asUser(database, clerk(), (tx) => tx.select().from(movement));
  }

  it('#990 refuses held stock the disposition does not release, naming the stock key', async () => {
    const { keyId: holdKeyId } = await holdStock('10');
    const dispositionId = uuidv7();
    const confirm = confirming([]);
    await expect(
      run(
        changeStatusCommand({ branchId: branchId(), ports: confirm.ports }),
        releaseBody([holdKeyId], dispositionId),
      ),
    ).rejects.toMatchObject({
      refusalCode: inventoryCommandErrors.dispositionRequired.code,
      fields: [{ field: 'lines.0.stockKeyId' }],
    });
    expect(confirm.asked).toEqual([
      { branchId: branchId(), dispositionId, stockKeyIds: [holdKeyId] },
    ]);
    expect(await balanceOf(holdKeyId)).toBe('10.000000');
    expect((await statusChanges()).filter((row) => row.movementType === 'status_change')).toEqual(
      [],
    );
  });

  it('#990 releases held stock when the disposition releases its stock key', async () => {
    const { keyId: holdKeyId } = await holdStock('10');
    const confirm = confirming([holdKeyId]);
    const { data: released } = await run(
      changeStatusCommand({ branchId: branchId(), ports: confirm.ports }),
      releaseBody([holdKeyId], uuidv7()),
    );
    expect(released.lineIds).toHaveLength(1);
    expect(await balanceOf(holdKeyId)).toBe('0.000000');
    expect(confirm.asked).toHaveLength(1);
  });

  it('#990 asks once for every held key and refuses the first one left out', async () => {
    const { keyId: releasedKeyId } = await holdStock('10');
    const { keyId: leftOutKeyId } = await holdStock('10');
    const confirm = confirming([releasedKeyId]);
    await expect(
      run(
        changeStatusCommand({ branchId: branchId(), ports: confirm.ports }),
        releaseBody([releasedKeyId, leftOutKeyId], uuidv7()),
      ),
    ).rejects.toMatchObject({
      refusalCode: inventoryCommandErrors.dispositionRequired.code,
      fields: [{ field: 'lines.1.stockKeyId' }],
    });
    expect(confirm.asked).toHaveLength(1);
    expect(confirm.asked[0]?.stockKeyIds).toEqual([releasedKeyId, leftOutKeyId]);
    expect(await balanceOf(releasedKeyId)).toBe('10.000000');
    expect(await balanceOf(leftOutKeyId)).toBe('10.000000');
  });

  it('#990 does not ask quality when its own decision runs the change nested', async () => {
    const { keyId: holdKeyId } = await holdStock('10');
    const confirm = confirming([]);
    await run(
      changeStatusCommand({
        branchId: branchId(),
        ports: confirm.ports,
        releaseAlreadyDecided: true,
      }),
      releaseBody([holdKeyId], uuidv7()),
    );
    expect(confirm.asked).toEqual([]);
    expect(await balanceOf(holdKeyId)).toBe('0.000000');
  });

  it('#990 keeps asking only for a disposition id when no confirm port is wired', async () => {
    const { keyId: holdKeyId } = await holdStock('10');
    await run(
      changeStatusCommand({ branchId: branchId(), ports }),
      releaseBody([holdKeyId], uuidv7()),
    );
    expect(await balanceOf(holdKeyId)).toBe('0.000000');
  });

  it('#990 refuses a hand release that reuses a disposition quality already applied to the key', async () => {
    const first = await holdStock('10');
    const dispositionId = uuidv7();
    await run(
      changeStatusCommand({
        branchId: branchId(),
        ports,
        releaseAlreadyDecided: true,
      }),
      releaseBody([first.keyId], dispositionId),
    );
    const second = await holdStock('10', first);
    expect(second.keyId).toBe(first.keyId);
    expect(await balanceOf(first.keyId)).toBe('10.000000');
    const confirm = confirming([first.keyId]);
    await expect(
      run(
        changeStatusCommand({ branchId: branchId(), ports: confirm.ports }),
        releaseBody([first.keyId], dispositionId),
      ),
    ).rejects.toMatchObject({
      refusalCode: inventoryCommandErrors.dispositionRequired.code,
      fields: [{ field: 'lines.0.stockKeyId' }],
    });
    expect(await balanceOf(first.keyId)).toBe('10.000000');
  });
});
