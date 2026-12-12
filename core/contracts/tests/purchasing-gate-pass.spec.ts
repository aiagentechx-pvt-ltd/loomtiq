import {
  gatePassCode,
  gatePassMessages,
  gatePassSheetSchema,
  issueGatePassSchema,
} from '../src/purchasing-gate-pass';

const commandId = '0199b2a0-7c31-7abc-8def-000000000001';
const receiptId = '0199b2a0-7c31-7abc-8def-000000000010';
const passId = '0199b2a0-7c31-7abc-8def-000000000020';
const passCode = 'gp-3f2b8c1e-5d4a-4b7c-9e1f-0a2b3c4d5e6f';

const issueBody = {
  commandId,
  businessDate: '2026-12-12',
  expectedReceiptId: receiptId,
  vehicleRef: 'KA01AB1234',
  driverName: 'Ravi',
};

const failedPaths = (input: unknown) => {
  const result = issueGatePassSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};

const sheetWithoutPass = {
  expectedReceipt: {
    id: receiptId,
    number: 'ER-00001',
    status: 'submitted',
    supplier: { id: passId, code: 'SUP-1', name: 'Supplier A' },
    supplierDocumentRef: 'PL-1',
    expectedArrivalDate: '2026-12-13',
    vehicleRef: null,
  },
  lines: [
    {
      purchaseOrder: { id: passId, number: 'PO-00001' },
      lineNumber: 1,
      item: { id: passId, code: 'item_a', name: 'Item A' },
      lotCode: null,
      packageCount: 2,
      quantity: { value: '10.5', unit: 'KGM' },
    },
  ],
  packageCount: 2,
  gatePass: null,
};

const pass = {
  gatePassId: passId,
  number: 'GP-00001',
  passCode,
  vehicleRef: 'KA01AB1234',
  driverName: 'Ravi',
  sealRef: null,
  issuedBy: { kind: 'buyer', id: passId, name: 'Buyer A' },
  issuedAt: '2026-12-12T04:30:00.000Z',
};

describe('RCV-T00 gate pass contract', () => {
  it('RCV-T00 TC1 accepts a body with a receipt, a vehicle and a driver and defaults the seal to null', () => {
    expect(issueGatePassSchema.parse(issueBody).sealRef).toBeNull();
  });

  it.each([
    [
      'a command id that is not UUIDv7',
      { commandId: '0199b2a0-7c31-4abc-8def-000000000001' },
      'commandId',
    ],
    ['no business date', { businessDate: undefined }, 'businessDate'],
    ['a 31-character vehicle', { vehicleRef: 'V'.repeat(31) }, 'vehicleRef'],
    ['an empty driver', { driverName: '' }, 'driverName'],
    [
      'an expected receipt id that is not a UUID',
      { expectedReceiptId: 'ER-00001' },
      'expectedReceiptId',
    ],
  ])('RCV-T00 TC2 refuses %s at its field', (_name, change, field) => {
    expect(failedPaths({ ...issueBody, ...change })).toContain(field);
  });

  it('RCV-T00 TC3 reads a scanned code with capitals and spaces as lower case', () => {
    expect(gatePassCode.parse(` ${passCode.toUpperCase()} `)).toBe(passCode);
  });

  it.each([
    ['a pass number', 'GP-00001'],
    ['a UUIDv7 with the prefix', 'gp-0199b2a0-7c31-7abc-8def-000000000001'],
    ['a bare UUID', '3f2b8c1e-5d4a-4b7c-9e1f-0a2b3c4d5e6f'],
  ])('RCV-T00 TC3 refuses %s with the code message', (_name, code) => {
    const result = gatePassCode.safeParse(code);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.message)).toEqual([
      gatePassMessages.codeInvalid,
    ]);
  });

  it('RCV-T00 TC4 accepts a sheet without a pass and one with a pass', () => {
    expect(gatePassSheetSchema.safeParse(sheetWithoutPass).success).toBe(true);
    expect(gatePassSheetSchema.safeParse({ ...sheetWithoutPass, gatePass: pass }).success).toBe(
      true,
    );
  });

  it('RCV-T00 TC4 refuses a staff issuer kind and a quantity sent as a number', () => {
    const staffPass = { ...pass, issuedBy: { ...pass.issuedBy, kind: 'staff' } };
    expect(
      gatePassSheetSchema.safeParse({ ...sheetWithoutPass, gatePass: staffPass }).success,
    ).toBe(false);
    const numberLine = { ...sheetWithoutPass.lines[0], quantity: { value: 10.5, unit: 'KGM' } };
    expect(
      gatePassSheetSchema.safeParse({ ...sheetWithoutPass, lines: [numberLine] }).success,
    ).toBe(false);
  });
});
