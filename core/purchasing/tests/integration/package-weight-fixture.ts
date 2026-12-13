import { asc } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { saveExpectedReceiptCommand, submitExpectedReceiptCommand } from '../../index';
import {
  expectedReceiptUnit,
  goodsReceiptPackageWeight,
} from '../../infra/declared-package-schema';
import { callerWith, database, home, optionsFor, readAs, type Directory } from './command-fixture';
import { ORDERED_QUANTITIES, type Parties } from './receiving-fixture';

/** Two packages of 5 EA, each declaring a gross weight of 10 KGM, on the first line. */
const FIRST_LINE_PACKAGES = ['item_a-1', 'item_a-2'].map((label) => ({
  label,
  typeKey: 'box',
  quantity: { value: '5', unit: 'EA' },
  lotCode: null,
  netWeight: null,
  grossWeight: { value: '10', unit: 'KGM' },
  attributes: [],
}));

/** Saves and submits an expected receipt for both order lines, with packages on the first only. */
export async function submitWithPackages(
  directory: Directory,
  parties: Parties,
  lineIds: string[],
): Promise<string> {
  const at = home();
  const caller = await callerWith(at.user);
  const options = optionsFor(at, directory);
  const saved = await executeCommand(caller, saveExpectedReceiptCommand(options), {
    commandId: uuidv7(),
    expectedReceiptId: null,
    expectedVersion: null,
    supplierId: parties.supplierId,
    expectedArrivalDate: '2026-12-05',
    supplierDocumentRef: null,
    vehicleRef: null,
    replaces: null,
    source: null,
    lines: lineIds.map((purchaseOrderLineId, index) => ({
      purchaseOrderLineId,
      quantity: ORDERED_QUANTITIES[index],
      supplierLotCode: null,
      units: index === 0 ? FIRST_LINE_PACKAGES : [],
    })),
  });
  await executeCommand(caller, submitExpectedReceiptCommand(options), {
    commandId: uuidv7(),
    expectedReceiptId: saved.data.expectedReceiptId,
    expectedVersion: 1,
  });
  return saved.data.expectedReceiptId;
}

/** The declared packages' ids in insert order. */
export async function declaredPackageIds(): Promise<string[]> {
  const rows = await readAs(home().user, (tx) =>
    tx
      .select({ id: expectedReceiptUnit.id })
      .from(expectedReceiptUnit)
      .orderBy(asc(expectedReceiptUnit.id)),
  );
  return rows.map((row) => row.id);
}

/** Adds one stored weighing of 10 KGM declared with a 2 percent tolerance; the table is written directly so the test sets the result and reason. */
export async function addWeighing(
  goodsReceiptId: string,
  packageId: string,
  stored: Pick<typeof goodsReceiptPackageWeight.$inferInsert, 'result'> &
    Partial<typeof goodsReceiptPackageWeight.$inferInsert>,
): Promise<void> {
  const at = home();
  await asUser(database, at.user, (tx) =>
    tx.insert(goodsReceiptPackageWeight).values({
      tenantId: at.tenant.id,
      branchId: at.branch.id,
      createdBy: at.user.id,
      updatedBy: at.user.id,
      id: uuidv7(),
      goodsReceiptId,
      expectedReceiptUnitId: packageId,
      grossWeightValue: '10',
      grossWeightUnit: 'KGM',
      declaredGrossWeightValue: '10',
      declaredGrossWeightUnit: 'KGM',
      overPercent: '2',
      underPercent: '2',
      weighedAt: new Date(),
      weighedById: at.user.id,
      weighedByName: 'Sample Clerk',
      ...stored,
    }),
  );
}
