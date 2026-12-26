import {
  inviteSupplierUserResultSchema,
  inviteSupplierUserSchema,
  supplierCommitPackingListSchema,
  supplierPortalOrderDetailSchema,
  supplierPackingListImportSchema,
  supplierPortalHomeSchema,
} from '../src/supplier-portal';

const commandId = '0199b2a0-7c31-7abc-8def-000000000001';
const supplierId = '0199b2a0-7c31-7abc-8def-000000000002';
const roleId = '0199b2a0-7c31-7abc-8def-000000000003';
const branchA = '0199b2a0-7c31-7abc-8def-000000000004';
const branchB = '0199b2a0-7c31-7abc-8def-000000000005';
const receiptId = '0199b2a0-7c31-7abc-8def-000000000010';
const passId = '0199b2a0-7c31-7abc-8def-000000000020';
const orderId = '0199b2a0-7c31-7abc-8def-000000000030';

const invite = {
  commandId,
  partyId: supplierId,
  loginId: 'SUP-0001.asha',
  displayName: 'Asha',
  roleId,
  branchIds: [branchA, branchB],
  defaultBranchId: branchA,
  identityCheck: {
    checkedBy: 'Buyer One',
    method: 'video-call',
    checkedAt: '2026-12-12T09:00:00Z',
  },
};

const failedPaths = (input: unknown) => {
  const result = inviteSupplierUserSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};

const manyBranches = Array.from(
  { length: 21 },
  (_, index) => `0199b2a0-7c31-7abc-8def-0000000001${String(index).padStart(2, '0')}`,
);

describe('supplier portal contract', () => {
  it('SUP-C01 TC1 accepts an invitation for SUP-0001.asha with two branches', () => {
    expect(inviteSupplierUserSchema.safeParse(invite).success).toBe(true);
    const result = inviteSupplierUserResultSchema.safeParse({
      commandId,
      userId: supplierId,
      loginId: 'SUP-0001.asha',
      issued: null,
    });
    expect(result.success).toBe(true);
  });

  it.each([
    [
      'a command id that is not UUIDv7',
      { commandId: '0199b2a0-7c31-4abc-8def-000000000001' },
      'commandId',
    ],
    ['no branches', { branchIds: [] }, 'branchIds'],
    ['21 branches', { branchIds: manyBranches, defaultBranchId: manyBranches[0] }, 'branchIds'],
    ['a branch chosen twice', { branchIds: [branchA, branchA] }, 'branchIds'],
    ['a default branch not in the list', { defaultBranchId: roleId }, 'defaultBranchId'],
    ['a login with a space', { loginId: 'SUP-0001 asha' }, 'loginId'],
    [
      'an identity check dated in the future',
      { identityCheck: { ...invite.identityCheck, checkedAt: '2999-01-01T00:00:00Z' } },
      'identityCheck.checkedAt',
    ],
  ])('SUP-C01 TC2 refuses %s at the field', (_name, change, path) => {
    expect(failedPaths({ ...invite, ...change })).toContain(path);
  });

  const packingList = {
    expectedArrivalDate: '2026-12-20',
    vehicleRef: null,
    fileFormat: 'csv',
    decimalSeparator: '.',
    dateFormat: 'YYYY-MM-DD',
    mapping: { fields: {}, attributes: {} },
  };

  it('SUP-C01 TC3 drops a supplierId and refuses a commit without a commandId', () => {
    const base = supplierPackingListImportSchema.safeParse({ ...packingList, supplierId });
    if (!base.success) {
      throw new Error(JSON.stringify(base.error.issues));
    }
    expect('supplierId' in base.data).toBe(false);
    expect(supplierCommitPackingListSchema.safeParse(packingList).success).toBe(false);
    expect(supplierCommitPackingListSchema.safeParse({ ...packingList, commandId }).success).toBe(
      true,
    );
  });

  const shipment = {
    expectedReceipt: { id: receiptId, number: 'ER-00001', status: 'submitted' },
    branchId: branchA,
    supplierDocumentRef: 'INV-1',
    expectedArrivalDate: '2026-12-20',
    purchaseOrderNumbers: ['PO-00001'],
    packageCount: 4,
    vehicleRef: null,
    gatePass: { gatePassId: passId, number: 'GP-00001', issuedAt: '2026-12-13T08:00:00Z' },
  };
  const home = {
    supplier: { id: supplierId, code: 'SUP-0001', name: 'Supplier A' },
    orders: [
      {
        purchaseOrder: { id: orderId, number: 'PO-00001' },
        branchId: branchA,
        orderDate: '2026-12-01',
        lineCount: 3,
        openLineCount: 2,
        nextExpectedDate: null,
      },
    ],
    shipments: [
      shipment,
      {
        ...shipment,
        expectedReceipt: { ...shipment.expectedReceipt, number: null, status: 'draft' },
        gatePass: null,
      },
    ],
  };

  it('SUP-C01 TC4 accepts a home with two shipments and refuses an unknown status', () => {
    expect(supplierPortalHomeSchema.safeParse(home).success).toBe(true);
    const bad = {
      ...home,
      shipments: [
        { ...shipment, expectedReceipt: { ...shipment.expectedReceipt, status: 'lost' } },
      ],
    };
    expect(supplierPortalHomeSchema.safeParse(bad).success).toBe(false);
  });
});

describe('one order on the supplier portal', () => {
  const metres = (value: string) => ({ value, unit: 'MTR' });
  const line = {
    lineId: receiptId,
    lineNumber: 1,
    item: { id: passId, code: 'FAB-0001', name: 'Fabric A' },
    variant: null,
    orderedQuantity: metres('120'),
    receivedQuantity: metres('45.5'),
    openQuantity: metres('74.5'),
    expectedDate: '2026-12-28',
    status: 'open',
  };
  const secondLine = {
    ...line,
    lineId: roleId,
    lineNumber: 2,
    receivedQuantity: metres('0'),
    openQuantity: metres('120'),
    expectedDate: null,
  };
  const order = {
    purchaseOrder: { id: orderId, number: 'PO-00001' },
    branchId: branchA,
    orderDate: '2026-12-01',
    lines: [line, secondLine],
  };

  it('#1814 TC1 describes the lines', () => {
    expect(supplierPortalOrderDetailSchema.parse(order)).toEqual(order);
  });

  it('#1814 TC1 refuses a line without its open quantity', () => {
    const { openQuantity: _openQuantity, ...withoutOpen } = line;

    expect(
      supplierPortalOrderDetailSchema.safeParse({ ...order, lines: [withoutOpen] }).success,
    ).toBe(false);
  });

  it('#1814 TC2 carries no price', () => {
    const priced = {
      ...order,
      currency: 'USD',
      lines: [
        {
          ...line,
          unitPrice: { amount: '4.20', currency: 'USD', unit: 'MTR' },
          note: 'Agreed below list price',
        },
      ],
    };

    expect(supplierPortalOrderDetailSchema.parse(priced)).toEqual({ ...order, lines: [line] });
  });
});
