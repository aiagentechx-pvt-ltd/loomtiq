import { lotNames } from './lot-names';
import { readyRequestSample } from './quality-decision-sample';

const { lot } = readyRequestSample;

function lotsNamed(...codes: string[]) {
  return codes.map((code) => ({
    code,
    quantity: { value: '1', unit: 'KG' },
    handlingUnitCodes: [`UNIT-${code}`],
  }));
}

describe('lot names of a request', () => {
  it('#1643 TC2 names the one lot of the request', () => {
    expect(lotNames({ lot })).toBe('LOT-7');
  });

  it('#1643 TC6 names every lot in place of the reference to the receipt', () => {
    expect(lotNames({ lot, lots: lotsNamed('A', 'B', 'C') })).toBe('A, B, C');
  });

  it('#1643 TC6 names three lots and says how many more there are', () => {
    expect(lotNames({ lot, lots: lotsNamed('A', 'B', 'C', 'D', 'E') })).toBe('A, B, C +2');
  });
});
