import { needsInspectionHold, type DiscrepancyLine } from '../domain';

function discrepancy(kind: string, disposition: string): DiscrepancyLine {
  return { kind, quantity: '1', disposition };
}

describe('inspection hold', () => {
  it.each([
    ['short', 'inspect', true],
    ['excess', 'inspect', true],
    ['damaged', 'inspect', false],
    ['wrong_item', 'inspect', false],
    ['short', 'accept', false],
    ['short', 'return', false],
    ['short', 'claim', false],
    ['excess', 'accept', false],
    ['excess', 'return', false],
    ['excess', 'claim', false],
  ])('#830 TC9 a %s discrepancy marked %s needs a hold: %s', (kind, disposition, expected) => {
    expect(needsInspectionHold([discrepancy(kind, disposition)])).toBe(expected);
  });

  it('#830 TC9 needs a hold when any one discrepancy of the line asks for it', () => {
    expect(
      needsInspectionHold([discrepancy('damaged', 'return'), discrepancy('excess', 'inspect')]),
    ).toBe(true);
  });

  it('#830 TC9 holds the whole line when an excess accepted sits beside an excess marked inspect', () => {
    expect(
      needsInspectionHold([discrepancy('excess', 'accept'), discrepancy('excess', 'inspect')]),
    ).toBe(true);
  });

  it('#830 TC9 needs no hold when the line has no discrepancy', () => {
    expect(needsInspectionHold([])).toBe(false);
  });
});
