import { eq } from 'drizzle-orm';
import { allocationErrors, materialRequestErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  cancelMaterialRequestCommand,
  raiseMaterialRequestCommand,
  readAllocationProposal,
  setInspectionRequiredCommand,
  type AllocationPolicyPack,
  type AllocationPorts,
} from '../../index';
import { materialRequest, reservation } from '../../infra/material-request-schema';
import { balance } from '../../infra/schema';
import {
  branchId,
  callerOf,
  clerk,
  ports,
  receiveStockAt,
  seedItem,
  seedLocation,
  seedMaterialRequestSeries,
  useFixtureDatabase,
} from './inventory-fixtures';
import { countingReaderOf, stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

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

const allocationPorts: AllocationPorts = {
  unitCodes: ports.unitCodes,
  allocationPolicy: () => oldestFirst,
};

const TODAY = '2026-12-10';

const reader = () => stockReaderOf(database, clerk());

function propose(requestLineIds: readonly string[], withPorts: AllocationPorts = allocationPorts) {
  return readAllocationProposal(reader(), withPorts, { query: { requestLineIds }, today: TODAY });
}

async function raise(input: { lines: { itemId: string; value: string }[]; neededBy?: string }) {
  const raised = await executeCommand(
    await callerOf(clerk()),
    raiseMaterialRequestCommand({ branchId: branchId(), ports }),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-10',
      neededBy: input.neededBy ?? '2026-12-15',
      toLocationId: await seedLocation('production'),
      lines: input.lines.map((line) => ({
        itemId: line.itemId,
        variantId: null,
        quantity: { value: line.value, unit: 'KGM' },
      })),
    },
  );
  return raised.data;
}

async function receive(itemId: string, locationType: string, value: string) {
  const posted = await receiveStockAt(itemId, await seedLocation(locationType), {
    value,
    unit: 'KGM',
  });
  return posted.data.lines[0]?.toStockKeyId ?? '';
}

async function setInspection(itemId: string, inspectionRequired: boolean) {
  await executeCommand(await callerOf(clerk()), setInspectionRequiredCommand, {
    commandId: uuidv7(),
    itemId,
    inspectionRequired,
  });
}

function takenKeys(line: { taken: { stockKeyId: string }[] } | undefined) {
  return line?.taken.map((taken) => taken.stockKeyId);
}

const FIFTY_LINES = 50;
const ITEMS_IN_FIFTY_LINES = 10;

describe('MRI-T06 allocation proposal', () => {
  beforeAll(seedMaterialRequestSeries);

  it('MRI-T06 TC1 takes the older stock first and names why other stock was left out', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const older = await receive(itemId, 'storage', '4');
    const newer = await receive(itemId, 'storage', '4');
    const onQualityPlace = await receive(itemId, 'quality', '5');
    await setInspection(itemId, true);
    const held = await receive(itemId, 'storage', '6');
    await setInspection(itemId, false);
    const { lineIds } = await raise({ lines: [{ itemId, value: '10' }] });

    const proposal = await propose(lineIds);

    const [line] = proposal.lines;
    expect(line?.policy).toEqual({ id: 'policy_a', version: 1 });
    expect(line?.need).toEqual({ value: '10', unit: 'KGM' });
    expect(takenKeys(line)).toEqual([older, newer]);
    expect(line?.taken.map((taken) => taken.quantity.value)).toEqual(['4', '4']);
    expect(line?.skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ stockKeyId: held, reason: 'not_available' }),
        expect.objectContaining({ stockKeyId: onQualityPlace, reason: 'not_issuable_place' }),
      ]),
    );
    expect(line?.short).toEqual({ value: '2', unit: 'KGM' });
  });

  it('MRI-T06 TC2 never offers the same free stock to two lines', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const onlyKey = await receive(itemId, 'storage', '5');
    const later = await raise({ lines: [{ itemId, value: '3' }], neededBy: '2026-12-16' });
    const sooner = await raise({ lines: [{ itemId, value: '3' }], neededBy: '2026-12-14' });

    const proposal = await propose([...later.lineIds, ...sooner.lineIds]);

    expect(proposal.lines.map((line) => line.requestLineId)).toEqual([
      ...sooner.lineIds,
      ...later.lineIds,
    ]);
    const [first, second] = proposal.lines;
    expect(first?.taken).toEqual([expect.objectContaining({ stockKeyId: onlyKey })]);
    expect(first?.taken[0]?.quantity.value).toBe('3');
    expect(first?.short.value).toBe('0');
    expect(second?.taken[0]?.quantity.value).toBe('2');
    expect(second?.short.value).toBe('1');
  });

  it('MRI-T06 TC3 offers only the part of the stock that no other request holds', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const stockKeyId = await receive(itemId, 'storage', '10');
    await asUser(database, clerk(), (tx) =>
      tx.update(balance).set({ reservedBase: '6' }).where(eq(balance.stockKeyId, stockKeyId)),
    );
    const { lineIds } = await raise({ lines: [{ itemId, value: '10' }] });

    const [line] = (await propose(lineIds)).lines;

    expect(line?.taken).toEqual([
      expect.objectContaining({ stockKeyId, quantity: { value: '4', unit: 'KGM' } }),
    ]);
    expect(line?.short.value).toBe('6');
  });

  it('MRI-T06 TC3 asks only for what a line does not already hold', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const stockKeyId = await receive(itemId, 'storage', '10');
    const { lineIds } = await raise({ lines: [{ itemId, value: '10' }] });
    const actor = clerk();
    await asUser(database, actor, (tx) =>
      tx.insert(reservation).values({
        tenantId: actor.tenantId,
        branchId: branchId(),
        createdBy: actor.id,
        updatedBy: actor.id,
        materialRequestLineId: lineIds[0] ?? '',
        stockKeyId,
        reservedBase: '4',
        policyId: 'policy_a',
        policyVersion: 1,
        reservedByName: 'Sample Clerk',
      }),
    );

    const [line] = (await propose(lineIds)).lines;

    expect(line?.need.value).toBe('6');
    expect(line?.taken[0]?.quantity.value).toBe('6');
  });

  it('MRI-T06 TC4 refuses when the host gave no allocation policy', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const { lineIds } = await raise({ lines: [{ itemId, value: '1' }] });

    await expect(propose(lineIds, { unitCodes: ports.unitCodes })).rejects.toMatchObject({
      refusalCode: allocationErrors.noAllocationPolicy.code,
    });
  });

  it('MRI-T06 TC5 refuses a request that is closed or cancelled', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const closed = await raise({ lines: [{ itemId, value: '1' }] });
    await asUser(database, clerk(), (tx) =>
      tx
        .update(materialRequest)
        .set({ state: 'closed' })
        .where(eq(materialRequest.id, closed.materialRequestId)),
    );
    const cancelled = await raise({ lines: [{ itemId, value: '1' }] });
    await executeCommand(
      await callerOf(clerk()),
      cancelMaterialRequestCommand({ branchId: branchId() }),
      {
        commandId: uuidv7(),
        materialRequestId: cancelled.materialRequestId,
        expectedVersion: 1,
        reasonCode: 'no_longer_needed',
      },
    );

    for (const { lineIds } of [closed, cancelled]) {
      await expect(propose(lineIds)).rejects.toMatchObject({
        refusalCode: materialRequestErrors.requestNotOpen.code,
      });
    }
  });

  it('MRI-T06 TC6 sends the same number of statements for fifty lines as for two', async () => {
    const itemIds: string[] = [];
    for (let count = 0; count < ITEMS_IN_FIFTY_LINES; count += 1) {
      itemIds.push(await seedItem({ unit: 'KGM' }));
    }
    // A request lists each item once, so fifty lines take several requests.
    const lineIds: string[] = [];
    for (let request = 0; request < FIFTY_LINES / ITEMS_IN_FIFTY_LINES; request += 1) {
      const raised = await raise({
        lines: itemIds.map((itemId) => ({ itemId, value: '1' })),
      });
      lineIds.push(...raised.lineIds);
    }
    const counting = countingReaderOf(database, clerk());
    try {
      await readAllocationProposal(counting.reader, allocationPorts, {
        query: { requestLineIds: lineIds.slice(0, 2) },
        today: TODAY,
      });
      const forTwo = counting.statements();
      const proposal = await readAllocationProposal(counting.reader, allocationPorts, {
        query: { requestLineIds: lineIds },
        today: TODAY,
      });
      expect(proposal.lines).toHaveLength(FIFTY_LINES);
      expect(counting.statements() - forTwo).toBe(forTwo);
    } finally {
      await counting.end();
    }
  });
});
