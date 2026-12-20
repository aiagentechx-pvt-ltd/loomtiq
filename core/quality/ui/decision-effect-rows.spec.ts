import { describe, expect, it } from 'vitest';
import { afterDecisionRows } from './decision-effect-rows';

describe('rows after a decision', () => {
  it('INS-U9 TC5 has one real row, the stock change, and four that are not set up', () => {
    expect(
      afterDecisionRows.filter((row) => row.status === 'applies').map((row) => row.key),
    ).toEqual(['stock']);
    expect(afterDecisionRows.filter((row) => row.status === 'notSetUp')).toHaveLength(4);
  });

  it('INS-U9 TC5 lists the rows in the order of the mockup', () => {
    expect(afterDecisionRows.map((row) => row.key)).toEqual([
      'stock',
      'claim',
      'connected',
      'scorecard',
      'planning',
    ]);
  });
});
