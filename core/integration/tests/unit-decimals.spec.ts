import { randomUUID } from 'node:crypto';
import fc from 'fast-check';
import type { OutboundRecord, Quantity } from '@loomtiq/contracts';
import { checkRecordDecimals } from '../domain/unit-decimals';

function codedRef(code: string) {
  return { id: randomUUID(), code };
}

/** A transfer with one line per quantity, each entered in its base unit unless a pair is given. */
function transferOf(quantities: { quantity: Quantity; baseQuantity?: Quantity }[]): OutboundRecord {
  return {
    kind: 'transfer',
    movementId: randomUUID(),
    commandId: randomUUID(),
    branch: codedRef('BR-01'),
    businessDate: '2026-12-21',
    occurredAt: '2026-12-21T09:58:00.000Z',
    reversalOf: null,
    lines: quantities.map(({ quantity, baseQuantity = quantity }, index) => ({
      lineNumber: index + 1,
      item: codedRef('item_a'),
      variant: null,
      quantity,
      baseQuantity,
      lotCode: null,
      owner: { kind: 'own', party: null },
      fromLocation: codedRef('DOCK-01'),
      toLocation: codedRef('RACK-01'),
      status: 'available',
    })),
  };
}

const decimalsOfUnit = new Map([
  ['KGM', 2],
  ['H87', 0],
]);

describe('unit decimals of a record', () => {
  it('#492 TC4 names the line and quantity that do not fit, and a unit without a mapping', () => {
    const tooFine = { value: '1.235', unit: 'KGM' };
    const unmapped = { value: '4', unit: 'MTR' };
    const record = transferOf([
      { quantity: { value: '1.23', unit: 'KGM' } },
      { quantity: tooFine },
      { quantity: unmapped },
    ]);
    expect(checkRecordDecimals(record, decimalsOfUnit)).toEqual([
      { lineNumber: 2, quantity: tooFine, allowedDecimals: 2 },
      { lineNumber: 3, quantity: unmapped, allowedDecimals: null },
    ]);
  });

  it('#492 TC4 does not count zeros at the end', () => {
    const record = transferOf([
      { quantity: { value: '1.230', unit: 'KGM' } },
      { quantity: { value: '5.000000', unit: 'H87' } },
    ]);
    expect(checkRecordDecimals(record, decimalsOfUnit)).toEqual([]);
  });

  it('#492 TC4 checks the base quantity too, once when it is the entered one', () => {
    const base = { value: '0.5', unit: 'H87' };
    const record = transferOf([
      { quantity: { value: '6', unit: 'KGM' }, baseQuantity: base },
      { quantity: base, baseQuantity: { value: '0.500000', unit: 'H87' } },
    ]);
    expect(checkRecordDecimals(record, decimalsOfUnit)).toEqual([
      { lineNumber: 1, quantity: base, allowedDecimals: 0 },
      { lineNumber: 2, quantity: base, allowedDecimals: 0 },
    ]);
  });

  it('#492 TC4 agrees with counting the digits after the point', () => {
    const digits = fc.array(fc.integer({ min: 0, max: 9 }), { maxLength: 6 });
    fc.assert(
      fc.property(fc.nat(), digits, fc.integer({ min: 0, max: 6 }), (whole, decimals, allowed) => {
        const value = decimals.length === 0 ? `${whole}` : `${whole}.${decimals.join('')}`;
        const significant = decimals.join('').replace(/0+$/, '').length;
        const problems = checkRecordDecimals(
          transferOf([{ quantity: { value, unit: 'KGM' } }]),
          new Map([['KGM', allowed]]),
        );
        expect(problems.length).toBe(significant > allowed ? 1 : 0);
      }),
    );
  });
});
