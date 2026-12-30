import 'reflect-metadata';
import { REQUIRED_PERMISSION, permissionKey } from '@loomtiq/auth';
import { permissions } from '../domain/permissions';
import { supplierPortalRouteKeys } from '../domain/supplier-portal-keys';
import { MeasuresController } from '../api/measures.controller';
import { PurchaseOrderController } from '../api/purchase-order.controller';
import { PurchasingController } from '../api/purchasing.controller';
import { ReceivingDepthController } from '../api/receiving-depth.controller';
import { SupplierClaimController } from '../api/supplier-claim.controller';
import { SupplierPortalController } from '../api/supplier-portal.controller';

function requiredKey(method: string): unknown {
  const handler = (PurchasingController.prototype as unknown as Record<string, unknown>)[method];
  return Reflect.getMetadata(REQUIRED_PERMISSION, handler as object);
}

function receivingDepthKey(method: string): unknown {
  const handler = (ReceivingDepthController.prototype as unknown as Record<string, unknown>)[
    method
  ];
  return Reflect.getMetadata(REQUIRED_PERMISSION, handler as object);
}

describe('purchasing routes check their own action', () => {
  it.each([
    ['inboundBoard', 'purchasing.expected-receipt.view'],
    ['inboundSummary', 'purchasing.expected-receipt.view'],
    ['packageTypes', 'purchasing.expected-receipt.view'],
    ['waitingStatus', 'purchasing.expected-receipt.view'],
    ['purchaseOrders', 'purchasing.purchase-order.view'],
    ['purchaseOrderImportTemplate', 'purchasing.purchase-order.save'],
    ['purchaseOrderImportPreview', 'purchasing.purchase-order.save'],
    ['purchaseOrderImportCommit', 'purchasing.purchase-order.save'],
    ['purchaseOrder', 'purchasing.purchase-order.view'],
    ['openOrderSuppliers', 'purchasing.expected-receipt.save'],
    ['openOrderLines', 'purchasing.expected-receipt.save'],
    ['packingListTemplate', 'purchasing.expected-receipt.save'],
    ['packingListPreview', 'purchasing.expected-receipt.save'],
    ['packingListCommit', 'purchasing.expected-receipt.save'],
    ['expectedReceipt', 'purchasing.expected-receipt.view'],
    ['packageLabels', 'purchasing.expected-receipt.view'],
    ['goodsReceipt', 'purchasing.goods-receipt.view'],
    ['goodsReceiptPhoto', 'purchasing.goods-receipt.view'],
    ['saveExpectedReceipt', 'purchasing.expected-receipt.save'],
    ['submitExpectedReceipt', 'purchasing.expected-receipt.edit'],
    ['voidExpectedReceipt', 'purchasing.expected-receipt.cancel'],
    ['saveDraft', 'purchasing.goods-receipt.save'],
    ['confirm', 'purchasing.goods-receipt.save'],
    ['discard', 'purchasing.goods-receipt.cancel'],
    ['recordUnloading', 'purchasing.goods-receipt.save'],
    ['saveSupplierWaitingTerms', 'purchasing.supplier-terms.save'],
  ])(
    'PUR-T05 TC6, #11 TC10 and PUR-T08a TC9 and #65 and #69 TC3 and #110 and #118 TC8 and PUR-T08c TC6 and #121 TC10 and #287 TC2 and #37 TC3 and #71 TC3 and #45 TC9 and #288 TC2 and #289 TC1 %s requires %s, a registered key',
    (method, key) => {
      expect(requiredKey(method)).toBe(key);
      expect(permissions.map(permissionKey)).toContain(key);
    },
  );
});

describe('receiving depth routes check their own action', () => {
  it.each([
    ['issueGatePass', 'purchasing.gate-pass.save'],
    ['gatePassLookup', 'purchasing.expected-receipt.view'],
    ['gatePassSheet', 'purchasing.expected-receipt.view'],
    ['recordPackageWeight', 'purchasing.goods-receipt.save'],
    ['flagPackageIssue', 'purchasing.goods-receipt.save'],
    ['recordReceivedUnit', 'purchasing.goods-receipt.save'],
    ['closePallet', 'purchasing.goods-receipt.save'],
    ['receivedPackages', 'purchasing.goods-receipt.view'],
    ['receivedUnits', 'purchasing.goods-receipt.view'],
    ['packageWeightReasons', 'purchasing.goods-receipt.view'],
    ['packageIssueReasons', 'purchasing.goods-receipt.view'],
    ['restClosureReasons', 'purchasing.goods-receipt.save'],
    ['closeExpectedReceiptRest', 'purchasing.goods-receipt.save'],
  ])(
    'RCV-T10 TC1 and PUR-FA05 TC3 and #1746 TC1 and #1750 TC1 and #2098 TC6 and #2103 TC1 %s requires %s, a registered key',
    (method, key) => {
      expect(receivingDepthKey(method)).toBe(key);
      expect(permissions.map(permissionKey)).toContain(key);
    },
  );

  it('#2098 TC6 a user without purchasing.goods-receipt.save is refused the rest closure reasons', () => {
    expect(receivingDepthKey('restClosureReasons')).toBe('purchasing.goods-receipt.save');
  });

  it('#2098 TC7 a supplier user is refused the rest closure reasons, because the key is not a portal key', () => {
    expect(receivingDepthKey('restClosureReasons')).toBe('purchasing.goods-receipt.save');
    expect(supplierPortalRouteKeys).not.toContain('purchasing.goods-receipt.save');
  });

  it('#2103 TC5 closing a rest has no supplier portal key, so the guard refuses a supplier user', () => {
    expect(supplierPortalRouteKeys).not.toContain(receivingDepthKey('closeExpectedReceiptRest'));
  });
});

describe('purchase order command routes check their own action', () => {
  it.each([
    ['savePurchaseOrder', 'purchasing.purchase-order.save'],
    ['confirmPurchaseOrder', 'purchasing.purchase-order.approve'],
  ] as const)('#27 TC4 %s requires %s, a registered key', (method, key) => {
    const handler = PurchaseOrderController.prototype[method];
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });
});

describe('claim routes check their own action', () => {
  it.each([
    ['claims', 'purchasing.goods-receipt.view'],
    ['claim', 'purchasing.goods-receipt.view'],
    ['settle', 'purchasing.goods-receipt.approve'],
    ['withdraw', 'purchasing.goods-receipt.approve'],
  ] as const)('#2415 TC5 %s requires %s, a key no supplier user holds', (method, key) => {
    const handler = SupplierClaimController.prototype[method];
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
    expect(supplierPortalRouteKeys).not.toContain(key);
  });
});

describe('measure routes check the view key of the board', () => {
  it.each([
    ['#1275 TC8', 'receivingMeasures'],
    ['#1276 TC5', 'arrivalPackages'],
  ] as const)(
    '%s %s requires purchasing.expected-receipt.view, a registered key',
    (_case, method) => {
      const handler = MeasuresController.prototype[method];
      const key = 'purchasing.expected-receipt.view';
      expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler)).toBe(key);
      expect(permissions.map(permissionKey)).toContain(key);
    },
  );
});

describe('supplier portal routes check a portal key', () => {
  it.each([
    ['home', 'purchasing.supplier-portal.view'],
    ['packingListTemplate', 'purchasing.supplier-portal.view'],
    ['gatePassSheet', 'purchasing.supplier-portal.view'],
    ['packingListPreview', 'purchasing.supplier-portal.save'],
    ['packingListCommit', 'purchasing.supplier-portal.save'],
    ['gatePassIssue', 'purchasing.supplier-portal.save'],
  ])('SUP-U04 TC3 %s requires %s, a registered key', (method, key) => {
    const handler = (SupplierPortalController.prototype as unknown as Record<string, unknown>)[
      method
    ];
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler as object)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });
});

describe('document history routes check the view key of their document', () => {
  it.each([
    ['purchaseOrderHistory', 'purchasing.purchase-order.view'],
    ['expectedReceiptHistory', 'purchasing.expected-receipt.view'],
    ['goodsReceiptHistory', 'purchasing.goods-receipt.view'],
  ])('INS-T07 TC5 %s requires only %s, a registered key', (method, key) => {
    expect(requiredKey(method)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });
});
