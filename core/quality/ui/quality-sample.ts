import {
  inspectionKinds,
  inspectionRequestStates,
  type InspectionPlace,
  type WorklistRow,
} from '@loomtiq/contracts';

const SAMPLE_REQUEST_COUNT = 55;
/** The one sample request made of handling units; the first awaiting-decision sample request stays without units. */
const UNIT_REQUEST_INDEX = 11;
const UNIT_REQUEST_UNIT_COUNT = 40;

const idKind = { request: 1, item: 2, supplier: 3, standard: 4, person: 5, place: 6 } as const;

function sampleId(kind: number, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(kind).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

const items = [
  { code: 'ITEM-100', name: 'Steel bolt M8', unit: 'PCS' },
  { code: 'ITEM-200', name: 'Cleaning solvent', unit: 'LTR' },
  { code: 'ITEM-300', name: 'Cardboard carton', unit: 'KGM' },
] as const;

const suppliers = [
  { code: 'SUP-001', name: 'First Supplier' },
  { code: 'SUP-002', name: 'Second Supplier' },
  { code: 'SUP-003', name: 'Third Supplier' },
] as const;

const inspector = { id: sampleId(idKind.person, 1), name: 'Sample Inspector' } as const;

/** The places a lot may move to. The first holds most sample lots. */
export const inspectionPlacesSample: readonly InspectionPlace[] = [
  { locationId: sampleId(idKind.place, 1), code: 'INS-01', name: 'Inspection area' },
  { locationId: sampleId(idKind.place, 2), code: 'INS-02', name: 'Retest bench' },
];

function requestNumber(index: number): string {
  return `IR-${String(index).padStart(4, '0')}`;
}

function worklistRow(index: number): WorklistRow {
  const itemIndex = index % items.length;
  const item = items[itemIndex] ?? items[0];
  const supplierIndex = index % suppliers.length;
  const supplier = suppliers[supplierIndex] ?? suppliers[0];
  const state = inspectionRequestStates[index % inspectionRequestStates.length] ?? 'requested';
  const isStarted = state === 'in_progress' || state === 'awaiting_decision' || state === 'decided';
  return {
    requestId: sampleId(idKind.request, index),
    number: requestNumber(index),
    version: 1,
    kind: inspectionKinds[index % inspectionKinds.length] ?? 'incoming',
    source: 'manual',
    state,
    priority: index % 6 === 0 ? 'urgent' : 'normal',
    item: { id: sampleId(idKind.item, itemIndex), code: item.code, name: item.name },
    variant: null,
    supplier:
      index % 9 === 8 ? null : { id: sampleId(idKind.supplier, supplierIndex), ...supplier },
    lot: { code: `LOT-${index}`, quantity: { value: `${10 + index}.500`, unit: item.unit } },
    dueDate: `2026-12-${String(1 + (index % 28)).padStart(2, '0')}`,
    isOverdue: index % 8 === 5,
    concessionAsked: index % 11 === 4,
    standard:
      state === 'needs_standard'
        ? null
        : { id: sampleId(idKind.standard, itemIndex), name: `${item.name} standard`, version: 2 },
    inspector: isStarted && index % 9 !== 8 ? inspector : null,
    place: index % 7 === 0 ? null : (inspectionPlacesSample[0] ?? null),
    ...(index === UNIT_REQUEST_INDEX ? { unitCount: UNIT_REQUEST_UNIT_COUNT } : {}),
  };
}

/** The data behind `MemoryQualityReadApi`. Neutral words only: core knows no industry. */
export const qualitySample: readonly WorklistRow[] = Array.from(
  { length: SAMPLE_REQUEST_COUNT },
  (_, index) => worklistRow(index + 1),
);
