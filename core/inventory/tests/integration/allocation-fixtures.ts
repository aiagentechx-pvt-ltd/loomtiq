import { eq } from 'drizzle-orm';
import type { SourceDocument } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, type TestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  allocateCommand,
  type AllocateFactoryInput,
  raiseMaterialRequestCommand,
  type AllocationPolicyPack,
} from '../../index';
import { balance } from '../../infra/schema';
import {
  branchId,
  callerOf,
  clerk,
  ports,
  receiveStockAt,
  runCommand,
  seedLocation,
} from './inventory-fixtures';

const withAllocation = new Set(['inventory.allocation.save']);

const oldestFirst: AllocationPolicyPack = {
  defaultPolicyId: 'policy_a',
  policies: [
    {
      id: 'policy_a',
      version: 1,
      messageKey: 'inventory.allocation.policy.policyA',
      consistency: 'none',
      order: ['first_in'],
    },
  ],
};

/** Takes the earliest expiry date first, then the oldest stock. */
export const firstExpired: AllocationPolicyPack = {
  defaultPolicyId: 'policy_b',
  policies: [
    {
      id: 'policy_b',
      version: 1,
      messageKey: 'inventory.allocation.policy.policyB',
      consistency: 'none',
      order: ['first_expired', 'first_in'],
    },
  ],
};

export const allocationPorts: AllocateFactoryInput['ports'] = {
  unitCodes: ports.unitCodes,
  branchToday: ports.branchToday,
  allocationPolicy: () => oldestFirst,
};

/** Raises a request in kilograms for a new production place. */
export async function raise(
  lines: readonly { itemId: string; value: string }[],
  forDocument: SourceDocument | null = null,
  neededBy = '2026-12-15',
) {
  const floor = await seedLocation('production');
  const raised = await runCommand(raiseMaterialRequestCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate: '2026-12-10',
    forDocument,
    neededBy,
    toLocationId: floor,
    lines: lines.map((line) => ({
      itemId: line.itemId,
      variantId: null,
      quantity: { value: line.value, unit: 'KGM' },
    })),
  });
  return { requestId: raised.data.materialRequestId, lineIds: raised.data.lineIds, floor };
}

/** Raises a request on one of the home tenant's branches. */
export async function raiseAtBranch(
  lines: readonly { itemId: string; value: string }[],
  onBranch: 0 | 1,
) {
  const floor = await seedLocation('production', onBranch);
  const raised = await runCommand(
    raiseMaterialRequestCommand({ branchId: branchId(onBranch), ports }),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-10',
      forDocument: null,
      neededBy: '2026-12-15',
      toLocationId: floor,
      lines: lines.map((line) => ({
        itemId: line.itemId,
        variantId: null,
        quantity: { value: line.value, unit: 'KGM' },
      })),
    },
  );
  return { requestId: raised.data.materialRequestId, lineIds: raised.data.lineIds, floor };
}

/** Holds stock for the lines and returns the reservation ids. */
export async function allocate(requestLineIds: readonly string[], onBranch: 0 | 1 = 0) {
  const held = await executeCommand(
    await callerOf(clerk(), withAllocation),
    allocateCommand({ branchId: branchId(onBranch), ports: allocationPorts }),
    { commandId: uuidv7(), businessDate: '2026-12-11', requestLineIds },
  );
  return held.data.lines.flatMap((line) => line.taken.map((taken) => taken.reservationId));
}

/** Receives kilograms into a new storage place and returns the stock key id. */
export async function receive(itemId: string, value: string, onBranch: 0 | 1 = 0) {
  const storage = await seedLocation('storage', onBranch);
  const posted = await receiveStockAt(itemId, storage, { value, unit: 'KGM', onBranch });
  return posted.data.lines.map((line) => line.toStockKeyId).join('');
}

export async function reservedAt(database: TestDatabase, stockKeyId: string) {
  const rows = await asUser(database, clerk(), (tx) =>
    tx.select().from(balance).where(eq(balance.stockKeyId, stockKeyId)),
  );
  return rows[0]?.reservedBase;
}
