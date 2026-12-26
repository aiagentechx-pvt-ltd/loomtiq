/**
 * Paint-plant sample rows for the paints demo seed only (#1528). The company, its products and all
 * figures are invented.
 */
import type { SeedItem, SeedLocation, SeedPlaceRule } from './seed-masters';

const KILOGRAM = 'KGM';
const LITRE = 'LTR';
export const PIECE = 'H87';

const registration = {
  registeredName: 'Huewell Demo Coatings Limited',
  registrationNo: 'C-54321',
  taxNo: 'BIN-112233',
  registeredAddress: 'Plot 7, Demo Chemical Park, Savar, Dhaka',
} as const;

export const paintsOrganisation = { code: 'HUE-DEMO', name: 'Huewell Demo Coatings' } as const;

export const paintsCompany = { code: 'HUE-01', name: 'Huewell Demo', ...registration } as const;

export const paintsBranch = {
  code: 'HUE-PLANT-1',
  name: 'Demo paint plant',
  address: 'Gate 1, Demo Chemical Park, Savar, Dhaka',
  latitude: 23.85,
  longitude: 90.25,
  timeZone: 'Asia/Dhaka',
  ...registration,
  exportCode: null,
  customsCode: null,
} as const;

export const paintsLocations = [
  { code: 'RCV-01', name: 'Receiving dock', locationType: 'receiving' },
  { code: 'QUA-01', name: 'Batch tanks on hold', locationType: 'quality' },
  { code: 'STO-GEN', name: 'General store', locationType: 'storage' },
  { code: 'STO-FLM', name: 'Flammable store', locationType: 'storage' },
  { code: 'PRD-01', name: 'Mixing hall', locationType: 'production' },
  { code: 'FG-01', name: 'Finished goods store', locationType: 'storage' },
] as const satisfies readonly SeedLocation[];

export const paintsPlaceRules = [
  { locationCode: 'STO-GEN', zoneKey: 'general', capacityUnits: 40 },
  // The paints pack has no zone for flammable goods yet.
  { locationCode: 'STO-FLM', zoneKey: 'general', capacityUnits: 10 },
  { locationCode: 'FG-01', zoneKey: 'general', capacityUnits: 60 },
  { locationCode: 'QUA-01', zoneKey: 'quarantine', capacityUnits: 10 },
] as const satisfies readonly SeedPlaceRule[];

const material = (code: string, name: string): SeedItem => ({
  code,
  name,
  unitCode: KILOGRAM,
  baseDecimals: 2,
  inspectionRequired: false,
});

const counted = (code: string, name: string): SeedItem => ({
  code,
  name,
  unitCode: PIECE,
  baseDecimals: 0,
  inspectionRequired: false,
});

export const BULK_ITEM = 'BLK-EMU-WHITE';
export const FINISHED_ITEM = 'FG-EMU';
export const CAN_LABEL = 'PKG-LABEL';

export const paintsItems: readonly SeedItem[] = [
  material('RM-EMULSION', 'Acrylic emulsion'),
  material('RM-TITANIUM', 'Titanium dioxide'),
  material('RM-CALCIUM', 'Calcium carbonate'),
  material('RM-WATER', 'Process water'),
  material('RM-COALESCENT', 'Coalescing solvent'),
  material('RM-THICKENER', 'Thickener'),
  material('RM-DISPERSANT', 'Dispersing agent'),
  material('RM-TINT-BLUE', 'Blue tinting paste'),
  material('RM-DEFOAMER', 'Defoamer'),
  material('RM-BIOCIDE', 'In-can preservative'),
  { ...material(BULK_ITEM, 'Interior emulsion white, in bulk'), inspectionRequired: true },
  counted('PKG-CAN-1L', 'Can 1 l with lid'),
  counted('PKG-CAN-4L', 'Can 4 l with lid'),
  counted('PKG-PAIL-10L', 'Pail 10 l with lid'),
  counted('PKG-PAIL-20L', 'Pail 20 l with lid'),
  counted(CAN_LABEL, 'Can label'),
  counted(FINISHED_ITEM, 'Interior emulsion'),
];

const SHELF_LIFE = { amount: 24, unit: 'month' } as const;

/** The raw materials bought by lot. The water comes from the mains, and packages have no lot. */
export const paintsLotMaterials = paintsItems
  .map(({ code }) => code)
  .filter((code) => code.startsWith('RM-') && code !== 'RM-WATER');

/** The bulk and the cans keep 24 months from the day they were made. A can leaves with 6 or more. */
export const paintsShelfLives = [
  { itemCode: BULK_ITEM, shelfLife: SHELF_LIFE, dispatchMinimumLife: null },
  {
    itemCode: FINISHED_ITEM,
    shelfLife: SHELF_LIFE,
    dispatchMinimumLife: { amount: 6, unit: 'month' },
  },
] as const;

/** The finished item by colour and pack size, with the litres of a pack and what it is filled in. */
export const paintsPackSizes = [
  { variantCode: 'WHITE-1L', label: 'White, 1 l', litres: '1', packageCode: 'PKG-CAN-1L' },
  { variantCode: 'WHITE-4L', label: 'White, 4 l', litres: '4', packageCode: 'PKG-CAN-4L' },
  { variantCode: 'WHITE-10L', label: 'White, 10 l', litres: '10', packageCode: 'PKG-PAIL-10L' },
  { variantCode: 'WHITE-20L', label: 'White, 20 l', litres: '20', packageCode: 'PKG-PAIL-20L' },
] as const;

/** The bulk recipe by weight. The water takes what rounding leaves. */
export const paintsBatchRecipe = {
  batchUnit: KILOGRAM,
  lines: [
    { itemCode: 'RM-WATER', percentage: '20', stage: 'Premix' },
    { itemCode: 'RM-DISPERSANT', percentage: '1', stage: 'Premix' },
    { itemCode: 'RM-DEFOAMER', percentage: '0.5', stage: 'Premix' },
    { itemCode: 'RM-TITANIUM', percentage: '22', stage: 'Grind' },
    { itemCode: 'RM-CALCIUM', percentage: '14', stage: 'Grind' },
    { itemCode: 'RM-EMULSION', percentage: '38', stage: 'Let-down' },
    { itemCode: 'RM-COALESCENT', percentage: '2', stage: 'Let-down' },
    { itemCode: 'RM-THICKENER', percentage: '1.5', stage: 'Let-down' },
    { itemCode: 'RM-TINT-BLUE', percentage: '0.6', stage: 'Let-down' },
    { itemCode: 'RM-BIOCIDE', percentage: '0.4', stage: 'Let-down' },
  ],
  balanceItemCode: 'RM-WATER',
  tolerance: { underPercent: '1', overPercent: '1' },
} as const;

/** Filling is by volume: the measured density of the batch lot turns the litres into kilograms. */
export const paintsFilling = {
  volumeUnit: LITRE,
  linkAttributeKey: 'density',
  linkRule: 'multiply',
} as const;

/** Enough for two batches of 1,000 kg and what an adjustment takes. */
export const paintsOpeningMaterials = {
  locationCode: 'STO-GEN',
  lines: [
    { itemCode: 'RM-EMULSION', value: '1000', lotCode: 'EMU-LOT-1' },
    // One batch needs 220 kg, so its dispensing takes from two lots.
    { itemCode: 'RM-TITANIUM', value: '200', lotCode: 'TIO-LOT-1' },
    { itemCode: 'RM-TITANIUM', value: '400', lotCode: 'TIO-LOT-2' },
    { itemCode: 'RM-CALCIUM', value: '400', lotCode: 'CAL-LOT-1' },
    { itemCode: 'RM-WATER', value: '600' },
    { itemCode: 'RM-THICKENER', value: '50', lotCode: 'THI-LOT-1' },
    { itemCode: 'RM-DISPERSANT', value: '30', lotCode: 'DIS-LOT-1' },
    { itemCode: 'RM-TINT-BLUE', value: '20', lotCode: 'TIN-LOT-1' },
    { itemCode: 'RM-DEFOAMER', value: '15', lotCode: 'DEF-LOT-1' },
    { itemCode: 'RM-BIOCIDE', value: '15', lotCode: 'BIO-LOT-1' },
    { itemCode: 'PKG-CAN-1L', value: '500' },
    { itemCode: 'PKG-CAN-4L', value: '200' },
    { itemCode: 'PKG-PAIL-10L', value: '100' },
    { itemCode: 'PKG-PAIL-20L', value: '100' },
    { itemCode: CAN_LABEL, value: '1000' },
  ],
} as const;

export const paintsOpeningSolvent = {
  locationCode: 'STO-FLM',
  lines: [{ itemCode: 'RM-COALESCENT', value: '60', lotCode: 'COA-LOT-1' }],
} as const;

/**
 * Cans of older batches, whose lots end after 24 months: two fresh ones, one with less life left
 * than a dispatch needs, and one past its last day.
 */
export const paintsOpeningCans = {
  locationCode: 'FG-01',
  variantCode: 'WHITE-1L',
  lots: [
    { lotCode: 'BATCH-0004', value: '40', madeDaysAgo: 60 },
    { lotCode: 'BATCH-0003', value: '30', madeDaysAgo: 365 },
    { lotCode: 'BATCH-0002', value: '20', madeDaysAgo: 610 },
    { lotCode: 'BATCH-0001', value: '10', madeDaysAgo: 760 },
  ],
} as const;
