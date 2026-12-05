/**
 * Apparel-flavoured sample rows for the demo seed only (HOST-2). The company is invented and
 * its name says so. Places are in Bangladesh. Money is BDT.
 */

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
  { code: 'STO-A1', name: 'Store A1', locationType: 'storage' as const },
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
] as const;

export const demoSupplier = {
  code: 'SUP-BG-01',
  name: 'Chittagong Trim Supply',
  role: 'supplier' as const,
} as const;

export const demoOrderDate = '2026-12-01';
export const demoArrivalDate = '2026-12-05';
export const demoCurrency = 'BDT';

/** Two purchase orders; line units match each item's base unit. */
export const demoPurchaseOrders = [
  {
    note: 'Trim for Savar cutting',
    lines: [
      { itemCode: 'FAB-WOV-01', value: '100', unitPrice: '450.00' },
      { itemCode: 'BTN-SHELL-01', value: '500', unitPrice: '2.50' },
      { itemCode: 'ZIP-NYL-01', value: '200', unitPrice: '15.00' },
    ],
  },
  {
    note: 'Thread and labels',
    lines: [
      { itemCode: 'THR-POLY-01', value: '50', unitPrice: '80.00' },
      { itemCode: 'LBL-CARE-01', value: '1000', unitPrice: '0.40' },
    ],
  },
] as const;

export const NUMBER_SERIES = [
  { documentType: 'purchase_order', template: 'PO-{seq:5}' },
  { documentType: 'expected_receipt', template: 'ER-{seq:5}' },
  { documentType: 'goods_receipt', template: 'GRN-{seq:5}' },
  { documentType: 'inspection_request', template: 'INSP-{seq:5}' },
] as const;

export const RESET_MESSAGE =
  'This tenant already has items. Run the demo reset order (pnpm demo:reset), sign in once, then seed again.';
