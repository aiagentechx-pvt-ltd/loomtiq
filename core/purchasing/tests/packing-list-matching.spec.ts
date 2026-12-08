import { packingListErrors, purchasingCommandErrors } from '@loomtiq/contracts';
import { matchPackageRow, type MatchableOpenLine } from '../application/packing-list-matching';
import type { NamedRecord, UnitRecord } from '../application/ports';

const line = (
  overrides: Partial<MatchableOpenLine> &
    Pick<MatchableOpenLine, 'purchaseOrderLineId' | 'lineNumber'>,
): MatchableOpenLine => ({
  purchaseOrderNumber: 'PO-1',
  itemCode: 'ITEM-A',
  orderedUnit: 'H87',
  openQuantityValue: '100',
  alreadyDeclaredValue: '0',
  unitDecimals: 0,
  orderedUnitKnown: true,
  ...overrides,
});
const units = new Map<string, UnitRecord>([
  ['H87', { code: 'H87', standardCode: 'H87', decimals: 0, active: true }],
  ['KGM', { code: 'KGM', standardCode: 'KGM', decimals: 6, active: true }],
]);
const items: NamedRecord[] = [
  { id: 'i1', code: 'ITEM-A', name: 'A', active: true },
  { id: 'i2', code: 'ITEM-B', name: 'B', active: true },
];
const match = (
  row: Partial<Parameters<typeof matchPackageRow>[0]['row']>,
  open: MatchableOpenLine[],
) =>
  matchPackageRow({
    row: {
      purchaseOrderNumber: 'PO-1',
      purchaseOrderLineNumber: 1,
      itemCode: 'ITEM-A',
      quantityValue: '10',
      unit: 'H87',
      ...row,
    },
    openLines: open,
    units,
    itemsByCode: items,
  });

describe('packing list matching', () => {
  it('PUR-T10b TC3 matches one open line by item when the line number is blank', () => {
    const open = line({ purchaseOrderLineId: 'L1', lineNumber: 1 });
    expect(match({ purchaseOrderLineNumber: null, itemCode: 'item-a' }, [open])).toEqual(
      expect.objectContaining({
        purchaseOrderLineId: 'L1',
        orderedUnit: 'H87',
        issues: [],
      }),
    );
  });

  it('PUR-T10b TC4 refuses ambiguous lines, missing lines, item mismatch and a non-positive quantity', () => {
    const open = line({ purchaseOrderLineId: 'L1', lineNumber: 1 });
    const ambiguous = match({ purchaseOrderLineNumber: null }, [
      open,
      line({ purchaseOrderLineId: 'L2', lineNumber: 2 }),
    ]);
    expect(ambiguous.issues[0]?.code).toBe(packingListErrors.lineAmbiguous.code);
    expect(ambiguous.issues[0]?.value).toContain('PO-1 line 2');
    expect(match({ purchaseOrderLineNumber: 9 }, [open]).issues[0]?.code).toBe(
      packingListErrors.lineNotOpen.code,
    );
    expect(match({ itemCode: 'ITEM-B' }, [open]).issues[0]?.code).toBe(
      packingListErrors.itemMismatch.code,
    );
    expect(match({ quantityValue: '0' }, [open]).issues[0]).toMatchObject({
      code: 'invalid',
      field: 'quantity',
      value: '0',
    });
    expect(match({ quantityValue: '-1' }, [open]).issues[0]).toMatchObject({
      code: 'invalid',
      field: 'quantity',
      value: '-1',
    });
  });

  it('PUR-T10b TC5 refuses too many decimals and a unit the line does not allow', () => {
    const open = line({ purchaseOrderLineId: 'L1', lineNumber: 1 });
    expect(match({ quantityValue: '12.5' }, [open]).issues[0]).toMatchObject({
      code: purchasingCommandErrors.tooManyDecimals.code,
      value: '12.5',
    });
    expect(match({ unit: 'KGM' }, [open]).issues[0]?.code).toBe(
      purchasingCommandErrors.unitNotAllowed.code,
    );
    expect(match({ unit: 'BOX' }, [open]).issues[0]?.code).toBe(
      purchasingCommandErrors.unitUnknown.code,
    );
  });

  it('PUR-T10b TC6 gives unit_unknown only when the matched open line has a retired unit', () => {
    const retired = line({
      purchaseOrderLineId: 'L1',
      lineNumber: 1,
      orderedUnit: 'OLD',
      orderedUnitKnown: false,
    });
    expect(match({ unit: 'OLD' }, [retired]).issues[0]?.code).toBe(
      purchasingCommandErrors.unitUnknown.code,
    );
    const known = line({ purchaseOrderLineId: 'L2', lineNumber: 2 });
    expect(match({ purchaseOrderLineNumber: 2 }, [retired, known]).issues).toEqual([]);
  });
});
