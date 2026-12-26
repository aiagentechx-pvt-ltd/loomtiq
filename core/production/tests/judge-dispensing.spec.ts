import { productionFloorErrors, shelfLifeErrors } from '@loomtiq/contracts';
import { judgeDispensing, judgeFinish, judgeNewLimit, lineLimits } from '../domain';

type Dispensing = Parameters<typeof judgeDispensing>[0];

const kilograms = (value: string) => ({ value, unit: 'KGM' });
const operator = 'operator';
const supervisor = 'supervisor';

const line: Dispensing['line'] = {
  lineNumber: 1,
  rounded: kilograms('37'),
  baseDecimals: 3,
  underPercent: '1',
  overPercent: '0',
  deviations: [],
  dispensed: kilograms('0'),
};

const usableStock: Dispensing['stock'] = { lotCode: 'LOT-1', status: 'available', expiresOn: null };

const dispense = (value: string, change: Partial<Dispensing> = {}) =>
  judgeDispensing({
    line,
    stock: usableStock,
    quantity: kilograms(value),
    dispensedById: operator,
    today: '2026-12-25',
    ...change,
  });

const accepted = (side: 'lower' | 'upper', value: string) => ({
  side,
  quantity: kilograms(value),
  acceptedById: supervisor,
});

describe('judging what is dispensed against an order line', () => {
  it('#1503 TC1 judges what is dispensed, whatever the drum it comes from holds', () => {
    expect(dispense('37')).toBeNull();
    expect(dispense('200')).toMatchObject({ refusal: productionFloorErrors.aboveUpperLimit });
  });

  it('#1503 TC2 judges the total of the line, not each dispensing', () => {
    expect(dispense('36.5')).toBeNull();
    const afterTheFirst = { line: { ...line, dispensed: kilograms('36.5') } };
    expect(dispense('0.5', afterTheFirst)).toBeNull();
    expect(dispense('0.6', afterTheFirst)).toEqual({
      refusal: productionFloorErrors.aboveUpperLimit,
      detail: 'line 1: 37.1 KGM against 37.000 KGM',
    });
  });

  it('#1503 TC3 does not finish a line below its lower limit, and names both figures', () => {
    expect(judgeFinish({ ...line, dispensed: kilograms('36.63') }, operator)).toBeNull();
    expect(judgeFinish({ ...line, dispensed: kilograms('36.629') }, operator)).toEqual({
      refusal: productionFloorErrors.belowLowerLimit,
      detail: 'line 1: 36.629 KGM against 36.630 KGM',
    });
  });

  it('#1503 TC4 judges against an accepted limit in place of the line’s own', () => {
    const higher = { ...line, deviations: [accepted('upper', '38')] };
    expect(dispense('38', { line: higher })).toBeNull();
    expect(dispense('38.001', { line: higher })).not.toBeNull();
    const lower = { ...line, deviations: [accepted('lower', '30')] };
    expect(judgeFinish({ ...lower, dispensed: kilograms('30') }, operator)).toBeNull();
    expect(judgeFinish({ ...lower, dispensed: kilograms('29.999') }, operator)).not.toBeNull();
    expect(dispense('37.001', { line: lower })).not.toBeNull();
  });

  it.each(['lower', 'upper'] as const)(
    '#1503 TC5 refuses whoever accepted the %s limit, even within it',
    (side) => {
      const deviating = { ...line, deviations: [accepted(side, '36')] };
      expect(dispense('1', { line: deviating, dispensedById: supervisor })).toEqual({
        refusal: productionFloorErrors.deviationAcceptedBySelf,
        detail: 'line 1',
      });
      expect(dispense('1', { line: deviating })).toBeNull();
    },
  );

  it('#1899 TC1, TC3 refuses a finish by whoever accepted the lower limit, only where that limit is used', () => {
    const lower = { ...line, deviations: [accepted('lower', '30')] };
    expect(judgeFinish({ ...lower, dispensed: kilograms('36.629') }, supervisor)).toEqual({
      refusal: productionFloorErrors.deviationAcceptedBySelf,
      detail: 'line 1: 36.629 KGM against 36.630 KGM',
    });
    expect(judgeFinish({ ...lower, dispensed: kilograms('36.63') }, supervisor)).toBeNull();
  });

  it.each(['quality_hold', 'blocked', 'damaged'] as const)(
    '#1503 TC6 refuses stock that is %s',
    (status) => {
      expect(dispense('1', { stock: { ...usableStock, status } })).toEqual({
        refusal: productionFloorErrors.stockHeld,
        detail: `LOT-1: ${status}`,
      });
    },
  );

  it('#1503 TC6 refuses stock after its last day, and takes it on that day', () => {
    const expiring = (expiresOn: string) => ({ stock: { ...usableStock, expiresOn } });
    expect(dispense('1', expiring('2026-12-25'))).toBeNull();
    expect(dispense('1', expiring('2026-12-24'))).toEqual({
      refusal: shelfLifeErrors.stockExpired,
      detail: 'LOT-1: 2026-12-24',
    });
  });

  it('#1503 TC7 leaves other lines their own limits, and the person who accepted may dispense there', () => {
    const otherLine = { ...line, lineNumber: 2 };
    expect(dispense('37', { line: otherLine, dispensedById: supervisor })).toBeNull();
    expect(dispense('38', { line: otherLine })).toMatchObject({
      refusal: productionFloorErrors.aboveUpperLimit,
    });
  });

  it('#1503 cuts a limit inwards to the decimals of the item', () => {
    const pieces = { ...line, rounded: { value: '10', unit: 'H87' }, baseDecimals: 0 };
    expect(lineLimits({ ...pieces, underPercent: '15', overPercent: '15' })).toEqual({
      lower: { value: '9', unit: 'H87' },
      upper: { value: '11', unit: 'H87' },
    });
  });

  it('#1503 judges a unit of the tenant’s own, and never rounds the total', () => {
    const own = (value: string) => ({ value, unit: 'tub' });
    const inTubs = { ...line, rounded: own('10'), baseDecimals: 1, dispensed: own('9.8') };
    expect(dispense('0', { line: inTubs, quantity: own('0.2') })).toBeNull();
    expect(dispense('0', { line: inTubs, quantity: own('0.3') })).toMatchObject({
      refusal: productionFloorErrors.aboveUpperLimit,
    });
    const inPieces = { value: '10', unit: 'H87' };
    const pieces = { ...line, rounded: inPieces, baseDecimals: 1, dispensed: inPieces };
    expect(dispense('0', { line: pieces, quantity: { value: '0.4', unit: 'H87' } })).toMatchObject({
      detail: 'line 1: 10.4 H87 against 10.0 H87',
    });
  });

  it('#1503 stops a caller that gives the quantity in another unit than the line', () => {
    expect(() => dispense('0', { quantity: { value: '1', unit: 'GRM' } })).toThrow(
      'A quantity in KGM cannot be combined with one in GRM.',
    );
  });

  it('#1503 judges no quantity on a linked line, only its stock', () => {
    const linked = { ...line, rounded: null };
    expect(dispense('500', { line: linked })).toBeNull();
    expect(judgeFinish(linked, operator)).toBeNull();
    expect(
      dispense('1', { line: linked, stock: { ...usableStock, status: 'blocked' } }),
    ).toMatchObject({ refusal: productionFloorErrors.stockHeld });
  });

  it('#1507 takes a new limit up to the other one, and none beyond it', () => {
    expect(judgeNewLimit(line, 'upper', kilograms('36.63'))).toEqual({ kind: 'accepted' });
    expect(judgeNewLimit(line, 'upper', kilograms('36.629'))).toEqual({
      kind: 'reversed',
      detail: 'line 1: 36.630 KGM above 36.629 KGM',
    });
    const higher = { ...line, deviations: [accepted('upper', '40')] };
    expect(judgeNewLimit(higher, 'lower', kilograms('40'))).toEqual({ kind: 'accepted' });
    expect(judgeNewLimit(higher, 'lower', kilograms('40.001'))).toMatchObject({ kind: 'reversed' });
  });

  it('#1507 has no use for a new limit on a line without limits', () => {
    const linked = { ...line, rounded: null };
    expect(judgeNewLimit(linked, 'upper', kilograms('1'))).toEqual({ kind: 'no_limits' });
  });
});
