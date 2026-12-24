import type { OutboundRecord } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';

/** A transfer of 12.5 H87 on one line, unless the test names another quantity. */
export function transferRecord(value = '12.500000'): OutboundRecord {
  const codedRef = (code: string) => ({ id: uuidv7(), code });
  return {
    kind: 'transfer',
    movementId: uuidv7(),
    commandId: uuidv7(),
    branch: codedRef('BR-01'),
    businessDate: '2026-12-21',
    occurredAt: '2026-12-21T09:58:00.000Z',
    reversalOf: null,
    lines: [
      {
        lineNumber: 1,
        item: codedRef('item_a'),
        variant: null,
        quantity: { value, unit: 'H87' },
        baseQuantity: { value, unit: 'H87' },
        lotCode: null,
        owner: { kind: 'own', party: null },
        fromLocation: codedRef('RACK-01'),
        toLocation: codedRef('RACK-02'),
        status: 'available',
      },
    ],
  };
}
