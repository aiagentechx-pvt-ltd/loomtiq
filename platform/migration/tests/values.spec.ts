import { parseDateCell, parseDecimalCell, type ImportFileSpec, type TargetField } from '../src';

const spec = (dateFormat: ImportFileSpec['dateFormat'], extra: Partial<ImportFileSpec> = {}): ImportFileSpec => ({
  dateFormat,
  decimalSeparator: '.',
  ...extra,
});
const date = (v: string, s: ImportFileSpec) => parseDateCell(v, s);

describe('dates', () => {
  it('reads the declared format only', () => {
    expect(date('2025-04-01', spec('YYYY-MM-DD'))).toEqual({ ok: true, value: '2025-04-01' });
    expect(date('31/01/2024', spec('DD/MM/YYYY'))).toEqual({ ok: true, value: '2024-01-31' });
    expect(date('1/4/2025', spec('DD/MM/YYYY'))).toEqual({ ok: true, value: '2025-04-01' });
    expect(date('01/31/2024', spec('MM/DD/YYYY'))).toEqual({ ok: true, value: '2024-01-31' });
    expect(date('20250401', spec('YYYYMMDD'))).toEqual({ ok: true, value: '2025-04-01' });
  });

  it('rejects instead of swapping day and month', () => {
    expect(date('13/01/2024', spec('MM/DD/YYYY')).ok).toBe(false);
    expect(date('31/02/2024', spec('DD/MM/YYYY')).ok).toBe(false);
    expect(date('2024-02-30', spec('YYYY-MM-DD')).ok).toBe(false);
    expect(date('01/04/2025', spec('YYYY-MM-DD')).ok).toBe(false);
    expect(date('', spec('YYYY-MM-DD')).ok).toBe(false);
  });

  it('handles two-digit years only with a declared pivot', () => {
    const noPivot = date('15/06/24', spec('DD/MM/YY'));
    expect(noPivot.ok).toBe(false);
    expect(date('15/06/24', spec('DD/MM/YY', { twoDigitYearPivot: 50 }))).toEqual({ ok: true, value: '2024-06-15' });
    expect(date('15/06/75', spec('DD/MM/YY', { twoDigitYearPivot: 50 }))).toEqual({ ok: true, value: '1975-06-15' });
    expect(date('15/06/2024', spec('DD/MM/YY', { twoDigitYearPivot: 50 })).ok).toBe(false);
  });

  it('converts spreadsheet serial dates when declared and refuses them otherwise', () => {
    expect(date('45748', spec('serial'))).toEqual({ ok: true, value: '2025-04-01' });
    expect(parseDateCell(45748, spec('serial'))).toEqual({ ok: true, value: '2025-04-01' });
    expect(date('1', spec('serial'))).toEqual({ ok: true, value: '1900-01-01' });
    expect(date('61', spec('serial'))).toEqual({ ok: true, value: '1900-03-01' });
    expect(date('60', spec('serial')).ok).toBe(false); // the 1900 leap day that never existed
    expect(date('45748.5', spec('serial')).ok).toBe(false);
    const r = date('45748', spec('DD/MM/YYYY'));
    expect(r.ok === false && r.message).toMatch(/serial/);
  });

  it('accepts native dates at midnight only', () => {
    expect(parseDateCell(new Date(Date.UTC(2025, 3, 1)), spec('serial'))).toEqual({ ok: true, value: '2025-04-01' });
    expect(parseDateCell(new Date(Date.UTC(2025, 3, 1, 9)), spec('serial')).ok).toBe(false);
  });

  it('#1305 TC2 reads a native date from 1900-01-01 on, and refuses the day before', () => {
    expect(parseDateCell(new Date(Date.UTC(1900, 0, 1)), spec('serial'))).toEqual({ ok: true, value: '1900-01-01' });
    expect(parseDateCell(new Date(Date.UTC(1899, 11, 31)), spec('serial')).ok).toBe(false);
  });
});

const price: TargetField = { name: 'unitPrice', type: 'decimal', scale: 2 };
const dec = (v: string | number, field: TargetField = price, sep: '.' | ',' = '.') =>
  parseDecimalCell(v, { dateFormat: 'serial', decimalSeparator: sep }, field);

describe('decimals', () => {
  it('uses the declared separator', () => {
    expect(dec('185.5')).toEqual({ ok: true, value: '185.50' });
    expect(dec('185,5', price, ',')).toEqual({ ok: true, value: '185.50' });
    expect(dec('1.250,5', price, ',')).toEqual({ ok: true, value: '1250.50' });
    expect(dec('1,250.00')).toEqual({ ok: true, value: '1250.00' });
    expect(dec('12,34,567.50')).toEqual({ ok: true, value: '1234567.50' });
    expect(dec('-0.5')).toEqual({ ok: true, value: '-0.50' });
    expect(dec(12.5)).toEqual({ ok: true, value: '12.50' });
  });

  it('rejects ambiguous and malformed numbers', () => {
    expect(dec('1,5').ok).toBe(false); // comma is not the declared separator and is not grouping
    expect(dec('1.5.5').ok).toBe(false);
    expect(dec('abc').ok).toBe(false);
    expect(dec('').ok).toBe(false);
    expect(dec('1e5').ok).toBe(false);
  });

  it('rejects extra decimals instead of rounding, but allows trailing zeros', () => {
    const r = dec('185.505');
    expect(r.ok === false && r.message).toMatch(/at most 2/);
    expect(dec('185.500')).toEqual({ ok: true, value: '185.50' });
    expect(dec('0.1234567', { name: 'q', type: 'decimal', scale: 6 }).ok).toBe(false);
  });

  it('rejects values that overflow the precision', () => {
    expect(dec('1234567890123456789.00').ok).toBe(false);
  });
});
