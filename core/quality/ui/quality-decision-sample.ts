import type {
  InspectionRun,
  ReceivingFindings,
  Score,
  SamplingPlan,
  WorklistRow,
} from '@loomtiq/contracts';

const sampleReceipt = {
  module: 'purchasing',
  type: 'goods_receipt',
  id: 'GR-SAMPLE-1',
} as const;

/** A lot waiting for a decision. Neutral words only: core knows no industry. */
export const readyRequestSample: WorklistRow = {
  requestId: '0199b2a0-7c31-7abc-8def-010000000001',
  number: 'INSP-00001',
  version: 1,
  kind: 'incoming',
  source: 'goods_receipt',
  receipt: sampleReceipt,
  state: 'ready',
  priority: 'normal',
  item: { id: '0199b2a0-7c31-7abc-8def-020000000001', code: 'ITEM-100', name: 'Steel bolt M8' },
  variant: null,
  supplier: { id: '0199b2a0-7c31-7abc-8def-030000000001', code: 'SUP-001', name: 'First Supplier' },
  lot: { code: 'LOT-7', quantity: { value: '12.500', unit: 'KG' } },
  dueDate: null,
  isOverdue: false,
  concessionAsked: false,
  standard: null,
  inspector: null,
};

/** A second request of the same receipt, also waiting for a decision. */
export const siblingRequestSample: WorklistRow = {
  ...readyRequestSample,
  requestId: '0199b2a0-7c31-7abc-8def-010000000005',
  number: 'INSP-00005',
};

/** A receipt that passed, so the banner is neutral and Release stays available. */
export const passedReceiptRequestSample: WorklistRow = {
  ...readyRequestSample,
  requestId: '0199b2a0-7c31-7abc-8def-010000000007',
  number: 'INSP-00007',
  receiptResult: {
    verdict: 'pass',
    reasonCode: null,
    recordedAt: '2026-12-01T10:15:00.000Z',
    recordedBy: 'Inspector A',
  },
};

/** A receipt that failed, so release is turned off. */
export const failedReceiptRequestSample: WorklistRow = {
  ...readyRequestSample,
  requestId: '0199b2a0-7c31-7abc-8def-010000000006',
  number: 'INSP-00006',
  receiptResult: {
    verdict: 'fail',
    reasonCode: 'quality_fail',
    recordedAt: '2026-12-01T10:15:00.000Z',
    recordedBy: 'Inspector A',
  },
};

/** A request that was already decided, so the screen offers no decision. */
export const decidedRequestSample: WorklistRow = {
  ...readyRequestSample,
  requestId: '0199b2a0-7c31-7abc-8def-010000000002',
  number: 'INSP-00002',
  version: 2,
  state: 'decided',
};

/** One package of the ready lot that weighed outside tolerance at receiving. */
export const readyRequestFindingsSample: ReceivingFindings = {
  rows: [
    {
      packageCode: 'PKG-000001',
      packageLabel: 'PK-01',
      kind: 'gross_weight',
      declared: { value: '31.0', unit: 'KGM' },
      measured: { value: '30.2', unit: 'KGM' },
      difference: { value: '-0.8', unit: 'KGM' },
      differencePercent: '-2.6',
      tolerance: { overPercent: '2', underPercent: '2' },
      result: 'under',
      reason: { code: 'moisture', label: 'Moisture' },
    },
  ],
};

const SAMPLED_LOT_SIZE = 40;
const RAISED_SAMPLE_SIZE = 12;

const sampledPlan: SamplingPlan = {
  method: 'percentage',
  basis: 'units',
  selection: 'systematic',
  percentage: '10',
  minimum: 4,
  flaggedUnitsJoin: true,
  onUnitFail: { action: 'raise', raisedPercentage: '30' },
};

/** The first unit failed, so the sample was raised; the others of the sample passed. */
function sampledUnit(index: number): InspectionRun['units'][number] {
  const suffix = String(index).padStart(2, '0');
  const isInspected = index < RAISED_SAMPLE_SIZE;
  const score: Score = { verdict: index === 0 ? 'fail' : 'pass', grade: null, measures: [] };
  return {
    inspectionUnitId: `0199b2a0-7c31-7abc-8def-0a00000000${suffix}`,
    stockKeyId: `0199b2a0-7c31-7abc-8def-0c00000000${suffix}`,
    label: `Unit ${String(index + 1)}`,
    quantity: { value: '25', unit: 'KGM' },
    state: isInspected ? 'finished' : 'open',
    measurements: [],
    defects: [],
    score: isInspected ? score : null,
    scoreIsLive: false,
    missingCharacteristics: [],
    earlierResult: null,
    lotCode: null,
    sampleOrigin: isInspected ? 'plan' : null,
    removal: null,
    piecesChecked: null,
  };
}

/** A finished inspection of twelve units of a lot of forty, under a plan of ten percent that a failed unit raised. */
export const sampledRunSample: InspectionRun = {
  inspectionId: '0199b2a0-7c31-7abc-8def-0b0000000001',
  requestId: readyRequestSample.requestId,
  requestVersion: 1,
  requestState: 'awaiting_decision',
  state: 'finished',
  standard: {
    code: 'standard_a',
    version: 1,
    label: 'Standard A',
    unitLabel: 'Unit',
    minimumUnits: 1,
  },
  units: Array.from({ length: SAMPLED_LOT_SIZE }, (_, index) => sampledUnit(index)),
  lotResult: {
    verdict: 'pass',
    grade: null,
    measures: [{ code: 'defect_count', value: '2', unit: null, decimals: 0, limit: '5' }],
    unitsInspected: RAISED_SAMPLE_SIZE,
    rounds: 1,
  },
  sample: {
    method: 'percentage',
    basis: 'units',
    selection: 'systematic',
    plan: sampledPlan,
    targetSize: RAISED_SAMPLE_SIZE,
    lotSize: SAMPLED_LOT_SIZE,
    unitsInSample: RAISED_SAMPLE_SIZE,
    unitsFinished: RAISED_SAMPLE_SIZE,
    piecesChecked: 0,
    raised: true,
    skipped: false,
    lots: [{ lotCode: null, lotSize: SAMPLED_LOT_SIZE, targetSize: RAISED_SAMPLE_SIZE }],
  },
  round: 1,
  furtherUnits: null,
};
