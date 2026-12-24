/**
 * Apparel-flavoured sample rows for the demo seed only (HOST-2). The company is invented and
 * its name says so. Places are in Bangladesh. Money is BDT.
 */

import { supplierRoleKeys } from '@loomtiq/purchasing';

export const demoOrganisation = {
  code: 'LOOM-DEMO',
  name: 'Loomtiq Demo Mills',
} as const;

export const demoCompany = {
  code: 'DHK-01',
  name: 'Demo Knitwear',
  registeredName: 'Demo Knitwear Limited',
  registrationNo: 'C-12345',
  taxNo: 'BIN-998877',
  registeredAddress: 'Plot 12, Demo Industrial Park, Savar, Dhaka',
} as const;

export const demoBranch = {
  code: 'SAVAR-1',
  name: 'Savar plant',
  address: 'Gate 2, Demo Industrial Park, Savar, Dhaka',
  latitude: 23.85,
  longitude: 90.25,
  timeZone: 'Asia/Dhaka',
  registeredName: demoCompany.registeredName,
  registrationNo: demoCompany.registrationNo,
  taxNo: demoCompany.taxNo,
  registeredAddress: demoCompany.registeredAddress,
  exportCode: 'BD-EXP-01',
  customsCode: null,
} as const;

export const demoLocations = [
  { code: 'RCV-01', name: 'Receiving dock', locationType: 'receiving' as const },
  { code: 'QUA-01', name: 'Quarantine bay', locationType: 'quality' as const },
  { code: 'INS-01', name: 'Inspection area', locationType: 'quality' as const },
  { code: 'STO-A1', name: 'Store A1', locationType: 'storage' as const },
  { code: 'STO-B1', name: 'Store B1', locationType: 'storage' as const },
  { code: 'PRD-01', name: 'Cutting floor', locationType: 'production' as const },
  { code: 'FG-01', name: 'Finished goods store', locationType: 'storage' as const },
  { code: 'FG-02', name: 'Finished goods overflow', locationType: 'storage' as const },
] as const;

/**
 * The zone and capacity of the demo places. The zone keys are the apparel pack's `place-zones`.
 * Capacity counts handling units a place holds before a put-away suggestion looks elsewhere.
 */
export const demoPlaceRules = [
  { locationCode: 'STO-A1', zoneKey: 'general', capacityUnits: 40 },
  { locationCode: 'STO-B1', zoneKey: 'general', capacityUnits: 20 },
  { locationCode: 'QUA-01', zoneKey: 'quarantine', capacityUnits: 10 },
] as const;

/** Unit codes looked up after `loadStandardUnits`. */
export const demoItems = [
  {
    code: 'FAB-WOV-01',
    name: 'Cotton woven fabric',
    unitCode: 'MTR',
    baseDecimals: 2,
    inspectionRequired: true,
  },
  {
    // Kept in rolls. FAB-WOV-01 can't be: it has opening stock outside any unit.
    code: 'FAB-TWL-01',
    name: 'Cotton twill fabric',
    unitCode: 'MTR',
    baseDecimals: 2,
    inspectionRequired: true,
  },
  {
    code: 'THR-POLY-01',
    name: 'Polyester sewing thread',
    // Standard piece code (HOST-2 sample said PCS).
    unitCode: 'H87',
    baseDecimals: 0,
    inspectionRequired: true,
  },
  {
    code: 'BTN-SHELL-01',
    name: 'Shell button 14L',
    unitCode: 'H87',
    baseDecimals: 0,
    inspectionRequired: false,
  },
  {
    code: 'ZIP-NYL-01',
    name: 'Nylon zip 20 cm',
    unitCode: 'H87',
    baseDecimals: 0,
    inspectionRequired: false,
  },
  {
    code: 'LBL-CARE-01',
    name: 'Care label',
    unitCode: 'H87',
    baseDecimals: 0,
    inspectionRequired: false,
  },
  {
    code: 'BAG-POLY-01',
    name: 'Poly bag 30 x 40 cm',
    unitCode: 'H87',
    baseDecimals: 0,
    inspectionRequired: false,
  },
  {
    code: 'TEE-CREW-01',
    name: 'Crew-neck T-shirt',
    unitCode: 'H87',
    baseDecimals: 0,
    inspectionRequired: false,
  },
] as const;

/** Kept in handling units from the start: tracking is set before any of them has stock. */
export const demoItemsKeptInUnits = ['BAG-POLY-01', 'TEE-CREW-01', 'FAB-TWL-01'] as const;

/**
 * Finished T-shirts in cartons at the finished-goods store, and part of one carton unpacked as
 * loose pieces, so one dispatch can take whole cartons and loose stock.
 */
export const demoFinishedGoods = {
  itemCode: 'TEE-CREW-01',
  variants: [
    { code: 'M', label: 'Medium' },
    { code: 'L', label: 'Large' },
  ],
  locationCode: 'FG-01',
  cartons: [
    { code: 'CTN-0001', variantCode: 'M', value: '24' },
    { code: 'CTN-0002', variantCode: 'M', value: '24' },
    { code: 'CTN-0003', variantCode: 'L', value: '24' },
  ],
  loose: { cartonCode: 'CTN-0003', value: '12' },
} as const;

export const demoSuppliers = [
  { code: 'SUP-BG-01', name: 'Chittagong Trim Supply', role: 'supplier' as const },
  { code: 'SUP-BG-02', name: 'Demo Fabric Supply', role: 'supplier' as const },
  { code: 'SUP-BG-03', name: 'Demo Packaging Supply', role: 'supplier' as const },
] as const;

export const demoCurrency = 'BDT';

/**
 * Short free time, so a presenter sees a charge about six minutes after gate-in. The supplier
 * is the one on the first two expected receipts.
 */
export const demoWaitingTerms = {
  supplierCode: 'SUP-BG-01',
  freeMinutes: 5,
  ratePerHour: { amount: '600.00', currency: demoCurrency },
} as const;

/** The packages the supplier declares on the poly bag delivery: the bags are kept in cartons. */
export const demoPolyBagCartons = {
  typeKey: 'carton',
  labels: ['BAG-CTN-1', 'BAG-CTN-2'],
  value: '500',
  attributes: [],
} as const;

/** What every demo roll holds. The pack's roll type asks the supplier for the length. */
const demoRoll = {
  typeKey: 'roll',
  value: '91',
  attributes: [{ code: 'actual_length', value: '91', unit: 'MTR', source: 'supplier' }],
} as const;

/**
 * Four purchase orders, each covered by an expected receipt that names its vehicle. Line units
 * match each item's base unit. Days are counted from today at the branch, so the demo never looks
 * late. New orders go at the end: specs reach the receipts by position.
 */
export const demoPurchaseOrders = [
  {
    supplierCode: 'SUP-BG-01',
    orderDaysBeforeToday: 4,
    arrivalDaysFromToday: 0,
    vehicleRef: 'DHAKA-METRO-TA-1101',
    note: 'Trim for Savar cutting',
    lines: [
      { itemCode: 'FAB-WOV-01', value: '100', unitPrice: '450.00' },
      { itemCode: 'BTN-SHELL-01', value: '500', unitPrice: '2.50' },
      { itemCode: 'ZIP-NYL-01', value: '200', unitPrice: '15.00' },
    ],
  },
  {
    supplierCode: 'SUP-BG-01',
    orderDaysBeforeToday: 3,
    arrivalDaysFromToday: 1,
    vehicleRef: 'DHAKA-METRO-TA-1102',
    note: 'Thread and labels',
    lines: [
      { itemCode: 'THR-POLY-01', value: '50', unitPrice: '80.00' },
      { itemCode: 'LBL-CARE-01', value: '1000', unitPrice: '0.40' },
    ],
  },
  {
    supplierCode: 'SUP-BG-03',
    orderDaysBeforeToday: 2,
    arrivalDaysFromToday: 0,
    vehicleRef: 'DHAKA-METRO-TA-1103',
    note: 'Poly bags for packing',
    lines: [
      {
        itemCode: 'BAG-POLY-01',
        value: '1000',
        unitPrice: '1.20',
        packages: demoPolyBagCartons,
      },
    ],
  },
  {
    supplierCode: 'SUP-BG-01',
    orderDaysBeforeToday: 2,
    arrivalDaysFromToday: 0,
    vehicleRef: 'DHAKA-METRO-TA-1104',
    note: 'Twill in rolls, to receive in the field app',
    lines: [
      {
        itemCode: 'FAB-TWL-01',
        value: '273',
        unitPrice: '520.00',
        packages: { ...demoRoll, labels: ['TWL-ROLL-1', 'TWL-ROLL-2', 'TWL-ROLL-3'] },
      },
    ],
  },
] as const;

/**
 * Rolls the seed receives itself, because the web app does not record rolls on a receipt. They
 * wait at the inspection area as one request, so the web app alone can show their inspection.
 */
export const demoReceivedRollOrder = {
  supplierCode: 'SUP-BG-01',
  orderDaysBeforeToday: 3,
  arrivalDaysFromToday: 0,
  vehicleRef: 'DHAKA-METRO-TA-1105',
  note: 'Twill in rolls, received and waiting for inspection',
  lines: [
    {
      itemCode: 'FAB-TWL-01',
      value: '273',
      unitPrice: '520.00',
      packages: { ...demoRoll, labels: ['TWL-ROLL-4', 'TWL-ROLL-5', 'TWL-ROLL-6'] },
    },
  ],
  /** The pallet code is outside the seeded pallet series, whose first numbers stay free. */
  receivedInto: { locationCode: 'INS-01', pallet: { code: 'TWL-PALLET-1', typeKey: 'pallet' } },
} as const;

/** Confirmed and still open: no expected receipt names these lines. */
export const demoOpenPurchaseOrder = {
  supplierCode: 'SUP-BG-02',
  orderDaysBeforeToday: 2,
  arrivalDaysFromToday: 2,
  note: 'Fabric and trim, not yet announced',
  lines: [
    { itemCode: 'FAB-WOV-01', value: '60', unitPrice: '455.00' },
    { itemCode: 'BTN-SHELL-01', value: '300', unitPrice: '2.60' },
    { itemCode: 'LBL-CARE-01', value: '500', unitPrice: '0.42' },
  ],
} as const;

export const NUMBER_SERIES = [
  { documentType: 'purchase_order', template: 'PO-{seq:5}' },
  { documentType: 'expected_receipt', template: 'ER-{seq:5}' },
  { documentType: 'goods_receipt', template: 'GRN-{seq:5}' },
  { documentType: 'inspection_request', template: 'INSP-{seq:5}' },
  { documentType: 'declared_package', template: 'PKG-{seq:6}' },
  { documentType: 'material_request', template: 'MR-{seq:5}' },
  { documentType: 'stock_count', template: 'CNT-{seq:5}' },
  { documentType: 'gate_pass', template: 'GP-{seq:5}' },
  { documentType: 'dispatch', template: 'DSP-{seq:5}' },
  { documentType: 'pallet', template: 'PAL-{seq:6}' },
] as const;

/** Stock already in the store, so the first request can be allocated before any inbound. */
export const demoOpeningStock = {
  locationCode: 'STO-A1',
  lines: [
    { itemCode: 'FAB-WOV-01', value: '120' },
    { itemCode: 'BTN-SHELL-01', value: '600' },
    { itemCode: 'ZIP-NYL-01', value: '100' },
  ],
} as const;

/** A second store for stock-count demos; no material request names these labels. */
export const demoOpeningStockB1 = {
  locationCode: 'STO-B1',
  lines: [{ itemCode: 'LBL-CARE-01', value: '400' }],
} as const;

/**
 * Two open requests for the cutting floor. The zips are short until an inbound, and the thread
 * has no stock until the expected receipt arrives, so the board shows it waiting on inspection.
 * Days are counted from today at the branch.
 */
export const demoMaterialRequests = [
  {
    forDocument: { type: 'cut_order', code: 'CO-1001' },
    neededDaysFromToday: 1,
    toLocationCode: 'PRD-01',
    lines: [
      { itemCode: 'FAB-WOV-01', value: '80' },
      { itemCode: 'BTN-SHELL-01', value: '400' },
    ],
  },
  {
    forDocument: { type: 'cut_order', code: 'CO-1002' },
    neededDaysFromToday: 3,
    toLocationCode: 'PRD-01',
    lines: [
      { itemCode: 'ZIP-NYL-01', value: '300' },
      { itemCode: 'THR-POLY-01', value: '30' },
    ],
  },
] as const;

export const RESET_MESSAGE =
  'This tenant already has items. Run the demo reset order (pnpm demo:reset), sign in once, then seed again.';

const clerkPermissionKeys = [
  'purchasing.expected-receipt.view',
  'purchasing.purchase-order.view',
  'purchasing.goods-receipt.save',
  'purchasing.goods-receipt.view',
  'inventory.receipt.save',
  // Measure a roll or carton at receipt, and put received stock in a carton or on a pallet.
  'inventory.attribute.save',
  'inventory.pack.save',
  'inventory.stock.view',
  'inventory.ledger.view',
  'quality.request.view',
  // Confirming a receipt opens its inspection request as a nested command, under the clerk's own rights.
  'quality.request.save',
];

/** The five working roles of the receiving flow: only the keys each step needs. */
export const demoRoles = [
  { code: 'receiving-clerk', name: 'Receiving clerk', permissionKeys: clerkPermissionKeys },
  {
    code: 'quality-inspector',
    name: 'Quality inspector',
    permissionKeys: [
      ...clerkPermissionKeys,
      'quality.disposition.save',
      'quality.inspection.view',
      'quality.inspection.save',
      // The limits hold for the whole tenant: only an inspector assigned as Corporate gets the screen.
      'quality.standard-limit.view',
      'quality.standard-limit.edit',
      'inventory.status-change.save',
    ],
  },
  {
    code: 'storekeeper',
    name: 'Storekeeper',
    permissionKeys: [
      'inventory.stock.view',
      'inventory.ledger.view',
      'inventory.put-away.save',
      'inventory.material-request.view',
      'inventory.issue-production.save',
      'quality.request.view',
      'quality.inspection-move.save',
      'inventory.transfer.save',
      'inventory.stock-count.view',
      'inventory.stock-count.edit',
      'inventory.pack.save',
      'inventory.unpack.save',
      'inventory.handling-unit.save',
      'inventory.attribute.save',
      'labelling.printer.view',
      'labelling.print.save',
      'inventory.place-rule.view',
    ],
  },
  {
    code: 'production-planner',
    name: 'Production planner',
    permissionKeys: [
      'inventory.material-request.save',
      'inventory.material-request.view',
      'inventory.stock.view',
    ],
  },
  {
    code: 'store-in-charge',
    name: 'Store in-charge',
    permissionKeys: [
      'inventory.material-request.view',
      'inventory.allocation.save',
      'inventory.allocation.cancel',
      'inventory.stock.view',
      'inventory.ledger.view',
      'inventory.stock-count.save',
      'inventory.stock-count.approve',
      'inventory.stock-count.cancel',
      'inventory.stock-count.view',
      // The store supervisor reprints with a reason; a reprint needs no print key.
      'labelling.printer.view',
      'labelling.reprint.save',
      'inventory.place-rule.save',
      'inventory.place-rule.view',
    ],
  },
  {
    code: 'gate-guard',
    name: 'Gate guard',
    // The expected-receipt view feeds the arrival lookup and the waiting figures on the gate page.
    // Gate-out ships the dispatch's stock as a nested command, under the guard's own rights.
    permissionKeys: [
      'gate.visit.view',
      'gate.visit.save',
      'gate.visit.edit',
      'purchasing.expected-receipt.view',
      'shipping.gate-out.save',
      'shipping.dispatch.view',
      'inventory.ship.save',
    ],
  },
  {
    code: 'finishing-supervisor',
    name: 'Finishing supervisor',
    permissionKeys: [
      'inventory.production.save',
      'inventory.stock.view',
      'inventory.ledger.view',
      'inventory.pack.save',
    ],
  },
  {
    code: 'dispatch-clerk',
    name: 'Dispatch clerk',
    permissionKeys: ['shipping.dispatch.view', 'shipping.dispatch.save', 'inventory.stock.view'],
  },
  {
    code: 'buyer',
    name: 'Buyer',
    // Save also covers the order-import upload and its preview. Until the supplier portal exists
    // the buyer uploads the packing list and issues the gate pass. Committing a packing
    // list also submits the expected receipt, which needs the edit key.
    permissionKeys: [
      'purchasing.purchase-order.view',
      'purchasing.purchase-order.save',
      'purchasing.purchase-order.approve',
      'purchasing.expected-receipt.view',
      'purchasing.expected-receipt.save',
      'purchasing.expected-receipt.edit',
      'purchasing.gate-pass.save',
      // A buyer invites the people at its suppliers (ADR-0031 D3).
      'access.supplier-users.save',
    ],
  },
  {
    code: 'supplier-dispatch',
    name: 'Supplier dispatch',
    // A supplier user sends packing lists and issues gate passes, and holds nothing else (ADR-0031 D3).
    permissionKeys: supplierRoleKeys,
  },
] as const;
