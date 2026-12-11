import { describe, expect, it } from 'vitest';
import { packageCountTotal, packageCountsText } from './package-counts';

function asEntry(count: number, typeKey: string): string {
  return `${count} ${typeKey}`;
}

describe('package counts text', () => {
  it('PUR-T01d TC7 formats one entry as count and type key', () => {
    expect(packageCountsText([{ typeKey: 'unit_a', count: 2 }], asEntry)).toBe('2 unit_a');
  });

  it('PUR-T01d TC7 joins two entries with a comma in order', () => {
    expect(
      packageCountsText(
        [
          { typeKey: 'unit_a', count: 2 },
          { typeKey: 'unit_b', count: 1 },
        ],
        asEntry,
      ),
    ).toBe('2 unit_a, 1 unit_b');
  });

  it('PUR-T01d TC7 shows a dash for an empty list', () => {
    expect(packageCountsText([], asEntry)).toBe('—');
  });

  it('sums every type for the receipt package total', () => {
    expect(packageCountTotal([])).toBe(0);
    expect(packageCountTotal([{ typeKey: 'unit_a', count: 2 }])).toBe(2);
    expect(
      packageCountTotal([
        { typeKey: 'unit_a', count: 1 },
        { typeKey: 'unit_b', count: 3 },
      ]),
    ).toBe(4);
  });
});
