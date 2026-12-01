import type { WorklistRow } from '@loomtiq/contracts';

/** A lot waiting for a decision. Neutral words only: core knows no industry. */
export const readyRequestSample: WorklistRow = {
  requestId: '0199b2a0-7c31-7abc-8def-010000000001',
  number: 'INSP-00001',
  version: 1,
  kind: 'incoming',
  source: 'goods_receipt',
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

/** A request that was already decided, so the screen offers no decision. */
export const decidedRequestSample: WorklistRow = {
  ...readyRequestSample,
  requestId: '0199b2a0-7c31-7abc-8def-010000000002',
  number: 'INSP-00002',
  version: 2,
  state: 'decided',
};
