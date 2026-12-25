import { QUANTITY_INTEGER_DIGITS } from '@loomtiq/quantity';
import { inventoryCommandPaths } from '../src/inventory-commands';
import {
  handlingUnitViewSchema,
  inventoryReadLimits,
  inventoryReadPaths,
  ledgerQuerySchema,
  ledgerRowSchema,
  locationListSchema,
  lotInputsSchema,
  pickOrderQuerySchema,
  pickOrderSchema,
  quantitySchema,
  scanQuerySchema,
  scanReferenceSchema,
  scanResultSchema,
  signedQuantitySchema,
  stockAttributeSchema,
  stockLineSchema,
  stockQuerySchema,
} from '../src/inventory-read';

const id = '0199b2a0-7c31-7abc-8def-000000000010';

const ledgerPlace = { locationId: id, code: 'BIN-1', status: 'available' as const };

const ledgerRowBase = {
  movementId: id,
  lineId: id,
  movementType: 'production_report',
  postedAt: '2026-12-03T10:00:00.000Z',
  businessDate: '2026-12-03',
  from: ledgerPlace,
  to: ledgerPlace,
  quantity: { value: '1', unit: 'NAR' },
  baseQuantity: { value: '1', unit: 'NAR' },
  reasonCode: null,
  postedBy: { id, name: 'clerk@example.com' },
  reversalOf: null,
};

const stockLineWithMissingData = {
  stockKeyId: id,
  item: { id, code: 'FAB-001', name: 'Cotton poplin' },
  variant: null,
  location: { id, code: 'RACK-A1', type: 'rack', path: 'Main store / Rack A1' },
  status: 'available',
  statusReason: null,
  stateKey: 'in_stock',
  segment: null,
  onHand: { value: '12.5', unit: 'MTR' },
  reserved: null,
  availableToPromise: null,
  lot: null,
  handlingUnit: null,
  lastMovementAt: '2026-11-25T09:30:00Z',
};

describe('inventory read contract', () => {
  it('INV-T02 TC1 keeps quantities exact: no numbers, at most 6 decimals, no negatives except in the ledger', () => {
    expect(quantitySchema.safeParse({ value: 12.5, unit: 'MTR' }).success).toBe(false);
    expect(quantitySchema.parse({ value: '12.5', unit: 'MTR' })).toEqual({
      value: '12.5',
      unit: 'MTR',
    });
    expect(quantitySchema.safeParse({ value: '1.1234567', unit: 'MTR' }).success).toBe(false);
    expect(quantitySchema.safeParse({ value: '-1', unit: 'MTR' }).success).toBe(false);
    expect(quantitySchema.safeParse({ value: '007.5', unit: 'MTR' }).success).toBe(false);
    expect(quantitySchema.parse({ value: '0.5', unit: 'MTR' }).value).toBe('0.5');
    expect(signedQuantitySchema.parse({ value: '-1', unit: 'MTR' }).value).toBe('-1');
  });

  it('INV-T02 TC2 bounds paging: 501 rows is refused and a missing page size is 50', () => {
    expect(stockQuerySchema.safeParse({ pageSize: 501 }).success).toBe(false);
    expect(stockQuerySchema.parse({}).pageSize).toBe(50);
    expect(ledgerQuerySchema.parse({ itemId: id }).pageSize).toBe(50);
  });

  it('#77 TC1 accepts a location type on a stock query and refuses an empty one', () => {
    expect(stockQuerySchema.parse({ locationType: 'quality' }).locationType).toBe('quality');
    expect(stockQuerySchema.safeParse({ locationType: '' }).success).toBe(false);
  });

  it('#77 TC2 still accepts a stock query without a location type', () => {
    expect(stockQuerySchema.parse({ search: 'cotton' }).locationType).toBeUndefined();
  });

  it('INV-T02 TC3 lets a stock line leave reserved, lot, handling unit, segment and reason empty', () => {
    expect(stockLineSchema.safeParse(stockLineWithMissingData).success).toBe(true);
  });

  it('INV-T02 TC4 makes a ledger query ask one question about one stock key or one item', () => {
    expect(ledgerQuerySchema.safeParse({ stockKeyId: id, itemId: id }).success).toBe(false);
    expect(ledgerQuerySchema.safeParse({}).success).toBe(false);
    expect(ledgerQuerySchema.safeParse({ itemId: id }).success).toBe(true);
    expect(
      ledgerQuerySchema.safeParse({ itemId: id, from: '2026-11-20', to: '2026-11-10' }).success,
    ).toBe(false);
    expect(
      ledgerQuerySchema.safeParse({ itemId: id, from: '2026-11-10', to: '2026-11-10' }).success,
    ).toBe(true);
  });

  it('INV-T02 TC5 makes every attribute say whether the supplier or a measurement gave it', () => {
    expect(stockAttributeSchema.safeParse({ code: 'width', value: '150' }).success).toBe(false);
    expect(
      stockAttributeSchema.safeParse({ code: 'width', value: '150', source: 'measured' }).success,
    ).toBe(true);
  });

  it('shares the endpoint paths between the screens and the API', () => {
    expect(inventoryReadPaths.stock).toBe('/v1/inventory/stock');
  });

  it('INV-T35a TC1 parses a ledger source document with a null id', () => {
    const row = ledgerRowSchema.parse({
      ...ledgerRowBase,
      sourceDocument: { type: 'cut_order', id: null, code: 'CO-17' },
    });
    expect(row.sourceDocument).toEqual({ type: 'cut_order', id: null, code: 'CO-17' });
  });

  it('INV-T35a TC2 refuses a ledger source document with no code', () => {
    expect(
      ledgerRowSchema.safeParse({
        ...ledgerRowBase,
        sourceDocument: { type: 'cut_order', id: null },
      }).success,
    ).toBe(false);
  });

  it('#991 TC4 lets a ledger row leave its direction out, and refuses null or another word', () => {
    const row = { ...ledgerRowBase, sourceDocument: null };
    expect(ledgerRowSchema.parse(row)).not.toHaveProperty('direction');
    expect(ledgerRowSchema.parse({ ...row, direction: 'in' }).direction).toBe('in');
    expect(ledgerRowSchema.parse({ ...row, direction: 'out' }).direction).toBe('out');
    expect(ledgerRowSchema.safeParse({ ...row, direction: null }).success).toBe(false);
    expect(ledgerRowSchema.safeParse({ ...row, direction: 'gain' }).success).toBe(false);
  });
});

describe('location list', () => {
  it('DEMO-C1 TC8 reads from the path the location command writes to, and accepts an empty list', () => {
    expect(inventoryReadPaths.locations).toBe(inventoryCommandPaths.location);
    expect(locationListSchema.parse({ rows: [], nextPageToken: null }).rows).toEqual([]);
  });
});

describe('handling unit view and scan', () => {
  const scannedItem = { id, code: 'FAB-001', name: 'Cotton poplin' };

  it('INV-M2-T04 TC1 parses an empty handling unit view with no location, parent or contents', () => {
    const emptyHandlingUnitView = {
      id,
      code: 'HU-EMPTY',
      typeKey: 'pallet',
      parent: null,
      location: null,
      attributes: [],
      children: [],
      contents: [],
      nestedContents: [],
    };
    expect(handlingUnitViewSchema.parse(emptyHandlingUnitView)).toEqual(emptyHandlingUnitView);
  });

  it('INV-M2-T04 TC2 refuses an empty scan or one over the max length and keeps a group separator as sent', () => {
    expect(scanQuerySchema.safeParse({ scanned: '' }).success).toBe(false);
    expect(
      scanQuerySchema.safeParse({ scanned: 'x'.repeat(inventoryReadLimits.scanLengthMax + 1) })
        .success,
    ).toBe(false);
    const maxLengthScan = 'x'.repeat(inventoryReadLimits.scanLengthMax);
    expect(scanQuerySchema.parse({ scanned: maxLengthScan }).scanned).toBe(maxLengthScan);
    const groupSeparator = '\u001d';
    const scannedWithGs = `01${groupSeparator}12345678901234`;
    expect(scanQuerySchema.parse({ scanned: scannedWithGs }).scanned).toBe(scannedWithGs);
  });

  it('INV-M2-T04 TC3 parses each reference kind, refuses serial, accepts null gs1 elements and duplicate lot codes', () => {
    const variantRefInput = {
      kind: 'variant' as const,
      item: scannedItem,
      variantId: id,
      gtin: '01234567890123',
    };
    expect(scanReferenceSchema.parse(variantRefInput)).toEqual(variantRefInput);

    const lotRefInput = {
      kind: 'lot' as const,
      lotId: id,
      item: scannedItem,
      code: 'LOT-A',
      originLotCode: null,
    };
    expect(scanReferenceSchema.parse(lotRefInput)).toEqual(lotRefInput);

    const handlingUnitRefInput = {
      kind: 'handling_unit' as const,
      handlingUnitId: id,
      code: 'HU-1',
      typeKey: 'carton',
    };
    expect(scanReferenceSchema.parse(handlingUnitRefInput)).toEqual(handlingUnitRefInput);

    const locationRefInput = {
      kind: 'location' as const,
      locationId: id,
      path: 'Main store / Rack A1',
    };
    expect(scanReferenceSchema.parse(locationRefInput)).toEqual(locationRefInput);

    expect(
      scanReferenceSchema.safeParse({
        kind: 'serial',
        serialId: id,
        code: 'SN-1',
      }).success,
    ).toBe(false);

    const gs1Elements = [{ applicationIdentifier: '01', value: '12345678901234' }];
    const scanResultWithGs1 = scanResultSchema.parse({
      scanned: '01',
      gs1Elements,
      references: [],
    });
    expect(scanResultWithGs1.gs1Elements).toEqual(gs1Elements);
    expect(
      scanResultSchema.safeParse({
        scanned: '01',
        gs1Elements: [{ applicationIdentifier: '1', value: 'x' }],
        references: [],
      }).success,
    ).toBe(false);

    const lotIdB = '0199b2a0-7c31-7abc-8def-000000000011';
    const scanResult = scanResultSchema.parse({
      scanned: 'LOT-A',
      gs1Elements: null,
      references: [
        {
          kind: 'lot',
          lotId: id,
          item: scannedItem,
          code: 'LOT-A',
          originLotCode: 'ORIG-A',
        },
        {
          kind: 'lot',
          lotId: lotIdB,
          item: scannedItem,
          code: 'LOT-A',
          originLotCode: null,
        },
      ],
    });
    expect(scanResult).toEqual({
      scanned: 'LOT-A',
      gs1Elements: null,
      references: [
        {
          kind: 'lot',
          lotId: id,
          item: scannedItem,
          code: 'LOT-A',
          originLotCode: 'ORIG-A',
        },
        {
          kind: 'lot',
          lotId: lotIdB,
          item: scannedItem,
          code: 'LOT-A',
          originLotCode: null,
        },
      ],
    });
  });

  it('INV-M2-T04 TC4 keeps every inventory read path unique', () => {
    expect(inventoryReadPaths.handlingUnit).toBe('/v1/inventory/handling-units/{handlingUnitId}');
    expect(inventoryReadPaths.scan).toBe('/v1/inventory/scan');
    const paths = Object.values(inventoryReadPaths);
    expect(new Set(paths).size).toBe(paths.length);
  });
});

describe('lot inputs', () => {
  it('#1423 TC4 parses the inputs of a lot at both levels, with and without a lot, a unit and a document, and refuses another level', () => {
    const item = { id, code: 'ITEM-1', name: 'Item one' };
    const byReport = {
      level: 'by_report',
      movementId: id,
      sourceDocument: { type: 'job', id: null, code: 'JOB-1' },
      item,
      lot: { id, code: 'R-1' },
      handlingUnit: { id, code: 'HU-1' },
      quantity: { value: '12.5', unit: 'KGM' },
    };
    const byDocument = {
      ...byReport,
      level: 'by_source_document',
      sourceDocument: null,
      lot: null,
      handlingUnit: null,
    };
    const answer = {
      lot: { id, code: 'B-1', item },
      inputs: [byReport, byDocument],
      truncated: false,
    };

    expect(lotInputsSchema.parse(answer)).toEqual(answer);
    expect(
      lotInputsSchema.safeParse({ ...answer, inputs: [{ ...byReport, level: 'exact' }] }).success,
    ).toBe(false);
  });
});

describe('#755 quantity digits match the column', () => {
  const fourteenDigits = '12345678901234';
  const fifteenDigits = '123456789012345';

  it('#755 TC1 keeps the contract limit equal to the integer digits of the quantity column', () => {
    expect(inventoryReadLimits.integerDigits).toBe(QUANTITY_INTEGER_DIGITS);
  });

  it('#755 TC2 accepts 14 integer digits with 6 decimals', () => {
    expect(
      quantitySchema.safeParse({ value: `${fourteenDigits}.123456`, unit: 'KGM' }).success,
    ).toBe(true);
    expect(
      signedQuantitySchema.safeParse({ value: `-${fourteenDigits}`, unit: 'KGM' }).success,
    ).toBe(true);
  });

  it('#755 TC3 refuses 15 integer digits with a message that states the limit', () => {
    const result = quantitySchema.safeParse({ value: fifteenDigits, unit: 'KGM' });
    expect(result.success).toBe(false);
    const issue = result.error?.issues[0];
    expect(issue?.path).toEqual(['value']);
    expect(issue?.message).toContain('up to 14 digits before the decimal point');
    expect(
      signedQuantitySchema.safeParse({ value: `-${fifteenDigits}`, unit: 'KGM' }).success,
    ).toBe(false);
  });
});

describe('stock in pick order', () => {
  const looseRow = {
    kind: 'loose',
    stockKeyId: id,
    handlingUnit: null,
    lot: { id, code: 'LOT-1' },
    expiryDate: '2027-01-01',
    onHand: { value: '12.5', unit: 'KGM' },
    belowMinimumLife: false,
  };
  const unitRow = {
    ...looseRow,
    kind: 'unit',
    stockKeyId: null,
    handlingUnit: { id, code: 'HU-1', typeKey: 'type_box' },
    lot: null,
  };
  const pickOrder = { policy: { id: 'policy_a', version: 1 }, ordered: true };

  it('#1541 TC4 asks for one item, at one place or at all of them', () => {
    expect(pickOrderQuerySchema.safeParse({}).success).toBe(false);
    expect(pickOrderQuerySchema.parse({ itemId: id })).toEqual({ itemId: id });
    expect(pickOrderQuerySchema.parse({ itemId: id, placeId: id }).placeId).toBe(id);
  });

  it('#1541 TC4 lists loose stock by its stock key and a handling unit as one row', () => {
    const rows = [looseRow, unitRow];

    expect(pickOrderSchema.parse({ ...pickOrder, rows }).rows).toEqual(rows);
  });

  it('#1541 TC4 refuses a loose row with no stock key and a unit row with no unit', () => {
    for (const row of [
      { ...looseRow, stockKeyId: null },
      { ...unitRow, handlingUnit: null },
    ]) {
      expect(pickOrderSchema.safeParse({ ...pickOrder, rows: [row] }).success, row.kind).toBe(
        false,
      );
    }
  });
});

describe('expiry date on a stock line', () => {
  it('#1541 TC5 reads a lot with an expiry date, with none, and with the field left out', () => {
    const lot = { id, code: 'LOT-1', attributes: [] };

    for (const readLot of [
      { ...lot, expiryDate: '2027-01-01' },
      { ...lot, expiryDate: null },
      lot,
    ]) {
      expect(stockLineSchema.parse({ ...stockLineWithMissingData, lot: readLot }).lot).toEqual(
        readLot,
      );
    }
  });
});
