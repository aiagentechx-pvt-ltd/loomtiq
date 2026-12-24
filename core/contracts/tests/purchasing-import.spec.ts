import * as contractsIndex from '../src/index';
import { purchasingCommandErrors } from '../src/purchasing-commands';
import {
  commitPackingListSchema,
  packingListCommitResultSchema,
  packingListDateFormats,
  packingListErrors,
  packingListImportSchema,
  packingListLimits,
  packingListMappingSchema,
  packingListPreviewSchema,
  packingListRequiredFields,
  packingListRowOutcomes,
  packingListRowSchema,
  packingListTemplateHeaders,
  packingListTemplateQuerySchema,
  purchasingImportPaths,
} from '../src/purchasing-import';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const meters = { value: '120', unit: 'MTR' };
const emptyMapping = { fields: {}, attributes: {} };
const importBody = {
  supplierId: id,
  expectedArrivalDate: '2026-12-10',
  vehicleRef: null,
  fileFormat: 'xlsx' as const,
  decimalSeparator: '.' as const,
  dateFormat: 'YYYY-MM-DD' as const,
  mapping: emptyMapping,
};
const readyRow = {
  rowNumber: 1,
  packageNumber: 'P-01',
  purchaseOrderNumber: 'PO-1',
  purchaseOrderLineNumber: 1,
  itemCode: 'FAB-1',
  purchaseOrderLineId: id,
  quantity: meters,
  unitDecimals: 0,
  outcome: 'ready' as const,
  issues: [],
};
const previewLine = {
  purchaseOrderLineId: id,
  purchaseOrderNumber: 'PO-1',
  lineNumber: 1,
  quantity: meters,
  packageCount: 1,
  openQuantity: meters,
  alreadyDeclared: { value: '0', unit: 'MTR' },
};
const preview = {
  supplierDocumentNumber: 'PL-100',
  supplierDocumentDate: '2026-12-01',
  commandId: id,
  liveReceipt: null,
  headers: ['Package number', 'Quantity'],
  mapping: emptyMapping,
  suggestedMapping: null,
  rows: [readyRow],
  missingValues: [{ field: 'netWeight', rowNumbers: [1] }],
  unusedHeadings: ['Shade'],
  readyCount: 1,
  refusedCount: 0,
  lines: [previewLine],
};

describe('packing list import request', () => {
  it('PUR-T00e TC1 accepts a well-formed import and defaults replaces to null', () => {
    expect(packingListImportSchema.parse(importBody).replaces).toBeNull();
  });

  it('PUR-T00e TC1 lets an omitted mapped field parse', () => {
    expect(
      packingListMappingSchema.safeParse({
        fields: { packageNumber: 'Package number' },
        attributes: {},
      }).success,
    ).toBe(true);
  });

  it.each([
    ['a missing supplier', { supplierId: undefined }, 'supplierId'],
    ['a bad arrival date', { expectedArrivalDate: '10/12/2026' }, 'expectedArrivalDate'],
    ['an unknown date format', { dateFormat: 'YYYYMMDD' }, 'dateFormat'],
    [
      'an empty header',
      { mapping: { fields: { itemCode: '' }, attributes: {} } },
      'mapping.fields.itemCode',
    ],
  ])('PUR-T00e TC1 refuses %s', (_name, change, path) => {
    const result = packingListImportSchema.safeParse({ ...importBody, ...change });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toContain(path);
  });

  it('PUR-T00e TC1 accepts a template query and the listed date formats', () => {
    expect(packingListTemplateQuerySchema.safeParse({ supplierId: id }).success).toBe(true);
    expect(packingListTemplateQuerySchema.safeParse({}).success).toBe(false);
    expect([...packingListDateFormats]).toEqual([
      'YYYY-MM-DD',
      'DD/MM/YYYY',
      'MM/DD/YYYY',
      'DD-MM-YYYY',
      'DD.MM.YYYY',
    ]);
  });
});

describe('packing list preview', () => {
  it('PUR-T00e TC2 accepts ready rows, refuses rounded and number quantities, bounds packageCount', () => {
    expect(packingListPreviewSchema.safeParse(preview).success).toBe(true);
    expect(packingListRowOutcomes).toEqual(['ready', 'refused']);
    expect(packingListRowSchema.safeParse({ ...readyRow, outcome: 'rounded' }).success).toBe(false);
    expect(
      packingListRowSchema.safeParse({ ...readyRow, quantity: { value: 120, unit: 'MTR' } })
        .success,
    ).toBe(false);
    expect(
      packingListPreviewSchema.safeParse({
        ...preview,
        lines: [{ ...previewLine, packageCount: 0 }],
      }).success,
    ).toBe(false);
    expect(commitPackingListSchema.safeParse({ ...importBody, commandId: id }).success).toBe(true);
    expect(
      packingListCommitResultSchema.safeParse({
        commandId: id,
        expectedReceiptId: id,
        number: 'ER-1',
      }).success,
    ).toBe(true);
  });
});

describe('packing list errors and paths', () => {
  it('PUR-T00e TC3 gives every import code a unique lowercase code and a sentence', () => {
    const codes = Object.values(packingListErrors).map((error) => error.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const error of Object.values(packingListErrors)) {
      expect(error.code).toMatch(/^[a-z]+(_[a-z]+)*$/);
      expect(error.message).toMatch(/^[A-Z].*\.$/);
    }
  });

  it('PUR-T00e TC3 codes do not repeat across purchasingCommandErrors and packingListErrors', () => {
    const packingCodes = Object.values(packingListErrors).map((error) => error.code);
    const commandCodes = new Set<string>(
      Object.values(purchasingCommandErrors).map((error) => error.code),
    );
    // The packing list reuses the live-document wire code; every other code is new.
    expect(packingCodes.filter((code) => commandCodes.has(code))).toEqual([
      purchasingCommandErrors.supplierDocumentInUse.code,
    ]);
  });

  it('PUR-T00e TC3 names the template headers, required fields, limits and paths', () => {
    expect(packingListRequiredFields).toContain('packageNumber');
    expect(packingListTemplateHeaders.packageNumber).toBe('Package number');
    expect(packingListLimits.fileBytesMax).toBe(2_000_000);
    expect(purchasingImportPaths.packingListPreview).toBe('/v1/purchasing/packing-lists/preview');
    expect(contractsIndex.packingListImportSchema).toBe(packingListImportSchema);
    expect(contractsIndex.packingListErrors).toBe(packingListErrors);
  });
});
