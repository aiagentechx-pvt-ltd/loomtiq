import type { ProductionOrder } from '@loomtiq/contracts';
import { productionSampleIds } from './production-sample';

const sampleId = (suffix: string) => `0199c1a0-6c30-7abc-8def-${suffix.padStart(12, '0')}`;

export const productionOrderSampleIds = {
  draft: sampleId('a1'),
  released: sampleId('a2'),
  inProgress: sampleId('a3'),
} as const;

const mixItem = { id: productionSampleIds.mixItem, code: 'MIX-10', name: 'Base mix' };
const kitItem = { id: productionSampleIds.kitItem, code: 'KIT-01', name: 'Starter kit' };
const powder = { id: sampleId('b3'), code: 'POW-01', name: 'Fine powder' };
const liquid = { id: sampleId('b4'), code: 'LIQ-02', name: 'Carrier liquid' };

const planner = { id: sampleId('c1'), name: 'Planner One' };
const operator = { id: sampleId('c2'), name: 'Operator One' };
const supervisor = { id: sampleId('c3'), name: 'Supervisor One' };

const mixingPlace = { id: sampleId('d1'), code: 'MIX-A' };
const kilograms = (value: string) => ({ value, unit: 'KGM' });

type OrderLine = ProductionOrder['lines'][number];
type Posting = ProductionOrder['postings'][number];

const powderLine: OrderLine = {
  lineId: null,
  lineNo: 1,
  packedOutputNo: null,
  item: powder,
  variant: null,
  stage: 'First mix',
  extraReasonCode: null,
  linkAttributeKey: null,
  linkRule: null,
  exact: kilograms('166.66666666666667'),
  rounded: kilograms('166.667'),
  lowerLimit: kilograms('165'),
  upperLimit: kilograms('170.833'),
  deviations: [],
  dispensed: kilograms('0'),
  finished: null,
};

const liquidLine: OrderLine = {
  ...powderLine,
  lineNo: 2,
  item: liquid,
  stage: 'Second mix',
  exact: kilograms('83.33333333333333'),
  rounded: kilograms('83.333'),
  lowerLimit: kilograms('83.333'),
  upperLimit: kilograms('84.166'),
};

const mainOutput: ProductionOrder['outputs'][number] = {
  outputNo: 1,
  role: 'main',
  item: mixItem,
  variant: null,
  expected: kilograms('242.5'),
  reported: kilograms('0'),
  yield: { value: '0', unit: 'P1' },
};

const packedOutput: ProductionOrder['outputs'][number] = {
  outputNo: 2,
  role: 'packed',
  item: kitItem,
  variant: null,
  expected: { value: '40', unit: 'H87' },
  reported: { value: '0', unit: 'H87' },
  yield: { value: '0', unit: 'P1' },
};

const store = { locationId: sampleId('d8'), code: 'STORE-01', status: 'available' as const };
const floor = { locationId: mixingPlace.id, code: mixingPlace.code, status: 'available' as const };
const used = { locationId: sampleId('d9'), code: 'consumption', status: 'available' as const };

const firstDispensing: Posting = {
  movementId: sampleId('9a'),
  movementType: 'production',
  postedAt: '2026-12-22T06:00:00.000Z',
  businessDate: '2026-12-22',
  postedBy: operator,
  reasonCode: null,
  sourceDocument: null,
  reversalOf: null,
  reversedBy: null,
  lineCount: 1,
  lines: [
    {
      lineId: sampleId('91'),
      item: powder,
      variant: null,
      from: floor,
      to: used,
      baseQuantity: kilograms('161.2'),
      lot: { id: sampleId('8c'), code: 'POW-L-0031' },
      handlingUnit: null,
    },
  ],
};

const samplePostings: Posting[] = [
  firstDispensing,
  {
    ...firstDispensing,
    movementId: sampleId('9b'),
    postedAt: '2026-12-22T07:30:00.000Z',
    reversedBy: sampleId('9c'),
    lines: [
      {
        lineId: sampleId('92'),
        item: liquid,
        variant: null,
        from: store,
        to: used,
        baseQuantity: kilograms('48.5'),
        lot: { id: sampleId('8d'), code: 'LIQ-L-0012' },
        handlingUnit: { id: sampleId('8e'), code: 'DRUM-07' },
      },
    ],
  },
  {
    ...firstDispensing,
    movementId: sampleId('9c'),
    movementType: 'reversal',
    postedAt: '2026-12-22T08:00:00.000Z',
    postedBy: supervisor,
    reasonCode: 'wrong_quantity',
    reversalOf: sampleId('9b'),
    lines: [
      {
        lineId: sampleId('93'),
        item: liquid,
        variant: null,
        from: used,
        to: store,
        baseQuantity: kilograms('48.5'),
        lot: { id: sampleId('8d'), code: 'LIQ-L-0012' },
        handlingUnit: { id: sampleId('8e'), code: 'DRUM-07' },
      },
    ],
  },
];

const draftOrder: ProductionOrder = {
  orderId: productionOrderSampleIds.draft,
  number: null,
  item: mixItem,
  variant: null,
  quantity: kilograms('250'),
  status: 'draft',
  neededBy: '2027-01-15',
  version: 1,
  productionPlace: mixingPlace,
  recipeVersion: {
    recipeId: productionSampleIds.mixRecipe,
    recipeVersionId: productionSampleIds.mixPublishedVersion,
    versionNumber: 1,
  },
  materialRequest: null,
  lines: [powderLine, liquidLine],
  residue: { quantity: kilograms('-0.00033333333333'), lineNo: 1 },
  outputs: [mainOutput, packedOutput],
  packingUse: [],
  postings: [],
  history: [
    {
      by: planner,
      at: '2026-12-20T05:10:00.000Z',
      from: null,
      to: 'draft',
      reason: 'saved',
      reasonCode: null,
      movementId: null,
    },
  ],
};

const releasedOrder: ProductionOrder = {
  ...draftOrder,
  orderId: productionOrderSampleIds.released,
  number: 'PRO-0041',
  status: 'released',
  version: 2,
  materialRequest: { id: sampleId('e1'), number: 'MR-0107' },
  lines: [
    { ...powderLine, lineId: sampleId('f1') },
    { ...liquidLine, lineId: sampleId('f2') },
  ],
  history: [
    ...draftOrder.history,
    {
      by: supervisor,
      at: '2026-12-21T04:00:00.000Z',
      from: 'draft',
      to: 'released',
      reason: 'released',
      reasonCode: null,
      movementId: null,
    },
  ],
};

const inProgressOrder: ProductionOrder = {
  ...releasedOrder,
  orderId: productionOrderSampleIds.inProgress,
  number: 'PRO-0040',
  status: 'in_progress',
  version: 5,
  lines: [
    {
      ...powderLine,
      lineId: sampleId('f3'),
      lowerLimit: kilograms('160'),
      deviations: [
        {
          side: 'lower',
          reason: 'The bag held less than its label says.',
          by: supervisor,
          at: '2026-12-22T06:30:00.000Z',
        },
      ],
      dispensed: kilograms('161.2'),
      finished: { by: operator, at: '2026-12-22T07:00:00.000Z' },
    },
    {
      ...liquidLine,
      lineId: sampleId('f4'),
      deviations: [
        {
          side: 'upper',
          reason: 'The next batch needs the rest.',
          by: supervisor,
          at: '2026-12-22T09:00:00.000Z',
        },
      ],
      dispensed: kilograms('84.5'),
    },
    {
      ...powderLine,
      lineId: sampleId('f5'),
      lineNo: 3,
      stage: null,
      extraReasonCode: 'quality_correction',
      exact: kilograms('2'),
      rounded: kilograms('2'),
      lowerLimit: kilograms('0'),
      upperLimit: kilograms('2'),
      dispensed: kilograms('1'),
    },
    {
      ...powderLine,
      lineId: sampleId('f6'),
      lineNo: 4,
      packedOutputNo: packedOutput.outputNo,
      item: mixItem,
      stage: null,
      exact: kilograms('170'),
      rounded: kilograms('170'),
      lowerLimit: kilograms('170'),
      upperLimit: kilograms('170'),
    },
  ],
  outputs: [
    {
      ...mainOutput,
      reported: kilograms('240'),
      yield: { value: '98.969072', unit: 'P1' },
    },
    { ...packedOutput, reported: { value: '38', unit: 'H87' }, yield: { value: '95', unit: 'P1' } },
  ],
  packingUse: [
    {
      kind: 'compared',
      bulkLot: { id: sampleId('8a'), code: 'MIX-L-0007' },
      expected: kilograms('161.5'),
      consumed: kilograms('163'),
      loss: kilograms('1.5'),
    },
    {
      kind: 'not_comparable',
      bulkLot: { id: sampleId('8b'), code: 'MIX-L-0008' },
      consumed: kilograms('12'),
      attributeKey: 'solid_share',
    },
  ],
  postings: samplePostings,
  history: [
    ...releasedOrder.history,
    {
      by: operator,
      at: '2026-12-22T06:00:00.000Z',
      from: 'released',
      to: 'in_progress',
      reason: 'first_dispensing',
      reasonCode: null,
      movementId: sampleId('9a'),
    },
    {
      by: supervisor,
      at: '2026-12-22T08:00:00.000Z',
      from: 'in_progress',
      to: 'in_progress',
      reason: 'posting_reversed',
      reasonCode: 'wrong_quantity',
      movementId: sampleId('9b'),
    },
  ],
};

export const sampleOrders: readonly ProductionOrder[] = [
  draftOrder,
  releasedOrder,
  inProgressOrder,
];

/** What a search of the production places finds in the stories and the specs. */
export const samplePlaces: readonly ProductionOrder['productionPlace'][] = [
  mixingPlace,
  { id: sampleId('d2'), code: 'MIX-B' },
];
