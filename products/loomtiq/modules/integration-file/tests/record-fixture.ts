import type { OutboundRecord } from '@loomtiq/contracts';
import type { OutboundDocument } from '../application/adapter-port-draft';

export const REFERENCE = '018f0000-0000-7000-8000-00000000000a';
export const ORIGINAL_REFERENCE = '018f0000-0000-7000-8000-00000000000b';
const id = (last: number) => `018f0000-0000-7000-8000-0000000001${String(last).padStart(2, '0')}`;

export const recordHeader = {
  movementId: id(1),
  commandId: id(2),
  branch: { id: id(3), code: 'BR-A' },
  businessDate: '2026-12-24',
  occurredAt: '2026-12-24T09:00:00.000Z',
  reversalOf: null,
};
export const lineBase = {
  lineNumber: 1,
  item: { id: id(6), code: 'item_a' },
  variant: null,
  quantity: { value: '1500.000', unit: 'KGM' },
  baseQuantity: { value: '1500000', unit: 'GRM' },
  lotCode: 'LOT "7", part 1',
  owner: { kind: 'own', party: null },
};
export const locationA = { id: id(7), code: 'LOC-A' };
export const locationB = { id: id(11), code: 'LOC-B' };

export const goodsReceipt: OutboundRecord = {
  kind: 'goods_receipt',
  ...recordHeader,
  goodsReceipt: { id: id(4), number: 'GR-00001' },
  supplier: { id: id(5), code: 'SUP-A' },
  lines: [
    {
      ...lineBase,
      toLocation: locationA,
      status: 'available',
      purchaseOrder: { id: id(8), number: 'PO-1', lineId: id(9) },
    },
    {
      ...lineBase,
      lineNumber: 2,
      lotCode: null,
      toLocation: locationA,
      status: 'available',
      purchaseOrder: null,
    },
  ],
};

export const documentOf = (record: OutboundRecord = goodsReceipt): OutboundDocument => ({
  reference: REFERENCE,
  record,
  original: null,
});

/** A reversal of a document that a person marked posted under the number 4711. */
export const reversalOf = (record: OutboundRecord): OutboundDocument => ({
  ...documentOf(record),
  original: {
    reference: ORIGINAL_REFERENCE,
    externalReference: { system: 'file', documentNumber: '4711', year: '2026', lines: [] },
  },
});
