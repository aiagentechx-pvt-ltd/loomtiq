import { receivingFindingSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import {
  confirmGoodsReceiptCommand,
  readPackageWeightFindings,
  saveGoodsReceiptDraftCommand,
} from '../../index';
import { goodsReceiptLine } from '../../infra/schema';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  readAs,
} from './command-fixture';
import { addWeighing, declaredPackageIds, submitWithPackages } from './package-weight-fixture';
import { draftBody, placeOrder, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const reasons = [
  { code: 'moisture', label: 'Moisture' },
  { code: 'damaged_package', label: 'Damaged package' },
];

/** A confirmed two-line receipt over an expected receipt with two packages on line 1. */
async function confirmedReceipt() {
  const at = home();
  const lineIds = await placeOrder(directory, parties);
  const expectedReceiptId = await submitWithPackages(directory, parties, lineIds);
  const caller = await callerWith(at.user);
  const options = optionsFor(at, directory);
  const saved = await executeCommand(
    caller,
    saveGoodsReceiptDraftCommand(options),
    draftBody(parties, lineIds, { expectedReceiptId }),
  );
  const goodsReceiptId = saved.data.goodsReceiptId;
  const [first, second] = await declaredPackageIds();
  if (!first || !second) {
    throw new Error('the expected receipt needs two packages');
  }
  await addWeighing(goodsReceiptId, first, {
    result: 'over',
    grossWeightValue: '10.5',
    reasonCode: 'moisture',
  });
  await addWeighing(goodsReceiptId, second, { result: 'within' });
  await executeCommand(caller, confirmGoodsReceiptCommand(options), {
    commandId: uuidv7(),
    businessDate: '2026-12-02',
    goodsReceiptId,
    expectedVersion: 1,
  });
  const lines = await readAs(at.user, (tx) =>
    tx.select().from(goodsReceiptLine).orderBy(goodsReceiptLine.lineNumber),
  );
  return { goodsReceiptId, lineIds: lines.map((line) => line.id) };
}

describe('package weight findings of a goods receipt line', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('RCV-T07 TC4 gives the line with the package beyond tolerance its finding and the other line none', async () => {
    const { goodsReceiptId, lineIds } = await confirmedReceipt();
    const [firstLine, secondLine] = lineIds;
    if (!firstLine || !secondLine) {
      throw new Error('the receipt needs two lines');
    }
    const findingsOf = (goodsReceiptLineId: string) =>
      readAs(home().user, (tx) =>
        readPackageWeightFindings(tx, { goodsReceiptId, goodsReceiptLineId }, reasons),
      );

    const first = await findingsOf(firstLine);
    const second = await findingsOf(secondLine);

    expect(first).toHaveLength(1);
    expect(receivingFindingSchema.safeParse(first[0]).success).toBe(true);
    expect(first[0]).toEqual({
      packageCode: 'PKG-000001',
      packageLabel: 'item_a-1',
      kind: 'gross_weight',
      declared: { value: '10', unit: 'KGM' },
      measured: { value: '10.5', unit: 'KGM' },
      difference: { value: '0.5', unit: 'KGM' },
      differencePercent: '5.0',
      tolerance: { overPercent: '2', underPercent: '2' },
      result: 'over',
      reason: { code: 'moisture', label: 'Moisture' },
    });
    expect(second).toEqual([]);
  });
});
