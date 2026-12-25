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
  outputs: [
    {
      outputNo: 1,
      role: 'main',
      item: mixItem,
      variant: null,
      expected: kilograms('242.5'),
      reported: kilograms('0'),
      yield: null,
    },
    {
      outputNo: 2,
      role: 'packed',
      item: kitItem,
      variant: null,
      expected: { value: '40', unit: 'H87' },
      reported: { value: '0', unit: 'H87' },
      yield: null,
    },
  ],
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
    { ...liquidLine, lineId: sampleId('f4'), dispensed: kilograms('40') },
  ],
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
