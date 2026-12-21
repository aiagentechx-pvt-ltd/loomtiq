import { saveGoodsReceiptDraftSchema } from '../src/purchasing-commands';
import {
  closePalletSchema,
  receivedUnitErrors,
  receivedUnitsSchema,
  recordReceivedUnitSchema,
} from '../src/purchasing-received-unit';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const versionFourId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
const pallet = { code: 'PAL-000001', typeKey: 'pallet' };

const body = {
  commandId: id,
  businessDate: '2026-12-12',
  goodsReceiptId: id,
  packageId: id,
  pallet,
};
const closeBody = {
  commandId: id,
  businessDate: '2026-12-12',
  goodsReceiptId: id,
  palletCode: 'PAL-000001',
};

const unitRow = {
  unitId: id,
  packageId: id,
  code: 'PKG-000001',
  typeKey: 'carton',
  quantity: { value: '10', unit: 'MTR' },
  attributes: [],
  palletCode: 'PAL-000001',
  receivedAt: '2026-12-12T08:30:00.000Z',
  receivedBy: { id, name: 'Clerk A' },
};

const draftLine = {
  lineId: null,
  purchaseOrderLineId: id,
  countedQuantity: { value: '120', unit: 'MTR' },
  toLocationId: id,
  lot: null,
  units: [] as unknown[],
  discrepancies: [],
};
const draft = {
  commandId: id,
  supplierId: id,
  expectedReceiptId: null,
  deliveryNoteRef: null,
  vehicleRef: null,
  goodsReceiptId: null,
  expectedVersion: null,
  lines: [draftLine],
};

const issuePaths = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.')) ?? [];

describe('received unit contract', () => {
  it.each([
    ['without attributes', body],
    [
      'with attributes',
      { ...body, attributes: [{ code: 'weight', value: '12.5', source: 'measured' }] },
    ],
  ])('PUR-FA01 TC1 parses a scan %s and keeps the pallet', (_name, scan) => {
    const parsed = recordReceivedUnitSchema.safeParse(scan);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.attributes).toEqual('attributes' in scan ? scan.attributes : []);
    expect(parsed.data?.pallet).toEqual(pallet);
  });

  it('PUR-FA01 TC2 refuses a supplier attribute at its field', () => {
    const scan = { ...body, attributes: [{ code: 'weight', value: '12.5', source: 'supplier' }] };
    expect(issuePaths(recordReceivedUnitSchema.safeParse(scan))).toEqual(['attributes.0']);
  });

  it.each([
    ['record a unit', recordReceivedUnitSchema, body],
    ['close a pallet', closePalletSchema, closeBody],
  ])('PUR-FA01 TC3 needs a version 7 command id to %s', (_name, schema, command) => {
    const { commandId: _omitted, ...withoutId } = command;
    expect(issuePaths(schema.safeParse(withoutId))).toEqual(['commandId']);
    expect(issuePaths(schema.safeParse({ ...command, commandId: versionFourId }))).toEqual([
      'commandId',
    ]);
  });

  it('PUR-FA01 TC4 parses a draft save with no units unchanged', () => {
    const parsed = saveGoodsReceiptDraftSchema.safeParse(draft);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.lines[0]?.units).toEqual([]);
  });

  it('PUR-FA01 extra refuses the same measured attribute twice in one scan', () => {
    const measured = { code: 'weight', value: '12.5', source: 'measured' };
    const repeated = { ...body, attributes: [measured, measured] };
    expect(issuePaths(recordReceivedUnitSchema.safeParse(repeated))).toEqual(['attributes']);
  });

  it('PUR-FA01 TC4 gives a unit with no pallet a null pallet', () => {
    const unit = {
      code: null,
      typeKey: 'carton',
      quantity: { value: '60', unit: 'MTR' },
      attributes: [],
      matchesDeclaredUnitId: null,
    };
    const parsed = saveGoodsReceiptDraftSchema.safeParse({
      ...draft,
      lines: [{ ...draftLine, units: [unit] }],
    });
    expect(parsed.data?.lines[0]?.units[0]?.pallet).toBeNull();
  });

  it('PUR-FA01 TC5 refuses 501 received units', () => {
    const units = Array.from({ length: 501 }, () => unitRow);
    const read = { goodsReceiptId: id, units, pallets: [] };
    expect(issuePaths(receivedUnitsSchema.safeParse(read))).toEqual(['units']);
    expect(receivedUnitsSchema.safeParse({ ...read, units: units.slice(1) }).success).toBe(true);
  });

  it('PUR-F3 TC1 gives the refusal of a changed expected receipt its own code and message', () => {
    const refusal = receivedUnitErrors.expectedReceiptHasReceivedUnits;
    expect(refusal.code).toBe('expected_receipt_has_received_units');
    expect(refusal.message).toContain('Discard the draft');
    const codes = Object.values(receivedUnitErrors).map((entry) => entry.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('#908 TC1 gives the refusal of a pallet type that may not hold the package its own code and message', () => {
    const refusal = receivedUnitErrors.palletTypeMayNotHold;
    expect(refusal.code).toBe('pallet_type_may_not_hold');
    expect(refusal.message).toContain('may not hold');
  });

  it('#966 TC1 gives the refusal of an item not kept in handling units its own code and message', () => {
    const refusal = receivedUnitErrors.itemNotKeptInUnits;
    expect(refusal.code).toBe('item_not_kept_in_units');
    expect(refusal.message).toContain('not kept in handling units');
  });
});
