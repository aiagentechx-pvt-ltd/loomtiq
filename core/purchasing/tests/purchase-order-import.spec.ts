import { z } from 'zod';
import { purchaseOrderSourceCommandId } from '../index';

describe('purchase order import command id', () => {
  const source = { systemKey: 'oms', externalId: '4500001' };

  it('#286 TC5 is stable and UUIDv7-shaped for one source document', () => {
    const first = purchaseOrderSourceCommandId(source);
    expect(z.uuidv7().safeParse(first).success).toBe(true);
    expect(purchaseOrderSourceCommandId({ ...source })).toBe(first);
  });

  it('#286 TC5 differs by system key and by number', () => {
    const ids = [
      purchaseOrderSourceCommandId(source),
      purchaseOrderSourceCommandId({ ...source, systemKey: 'erp' }),
      purchaseOrderSourceCommandId({ ...source, externalId: '4500002' }),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });
});
