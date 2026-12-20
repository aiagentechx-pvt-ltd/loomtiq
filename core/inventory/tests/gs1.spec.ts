import { GS1_GROUP_SEPARATOR, parseGs1 } from '../domain/gs1';

const GS = GS1_GROUP_SEPARATOR;
const REFERENCE_YEAR = 2026;
const GTIN = '09506000134352';
const SSCC = '106141411234567897';

describe('parseGs1', () => {
  it('INV-FA01 TC1 splits a bracketed string into GTIN, expiry date and batch', () => {
    expect(parseGs1(`(01)${GTIN}(17)261231(10)ABC123`, REFERENCE_YEAR)).toEqual({
      gtin: GTIN,
      batch: 'ABC123',
      expiryDate: '2026-12-31',
      sscc: null,
      serial: null,
    });
  });

  it('INV-FA01 TC2 reads the raw form with group separators the same way', () => {
    const raw = `01${GTIN}17261231` + `10ABC123${GS}21SN9`;
    expect(parseGs1(raw, REFERENCE_YEAR)).toEqual({
      gtin: GTIN,
      batch: 'ABC123',
      expiryDate: '2026-12-31',
      sscc: null,
      serial: 'SN9',
    });
    expect(parseGs1(`(01)${GTIN}(17)261231(10)ABC123(21)SN9`, REFERENCE_YEAR)).toEqual(
      parseGs1(raw, REFERENCE_YEAR),
    );
  });

  it('INV-FA01 TC3 names the identifier on a bad check digit or month 13', () => {
    expect(parseGs1('(01)09506000134353', REFERENCE_YEAR)).toEqual({
      problem: 'bad_check_digit',
      identifier: '01',
      value: '09506000134353',
    });
    expect(parseGs1(`(00)${SSCC}`, REFERENCE_YEAR)).toMatchObject({ sscc: SSCC });
    expect(parseGs1('(00)106141411234567896', REFERENCE_YEAR)).toMatchObject({
      problem: 'bad_check_digit',
      identifier: '00',
    });
    expect(parseGs1('(17)261301', REFERENCE_YEAR)).toEqual({
      problem: 'bad_date',
      identifier: '17',
      value: '261301',
    });
  });

  it('INV-FA01 TC4 reads day 00 as the last day of the month', () => {
    expect(parseGs1('(17)270200', REFERENCE_YEAR)).toMatchObject({ expiryDate: '2027-02-28' });
    expect(parseGs1('(17)280200', REFERENCE_YEAR)).toMatchObject({ expiryDate: '2028-02-29' });
  });

  it('INV-FA01 TC4 reads a two-digit year within 50 years of the reference year', () => {
    expect(parseGs1('(17)991231', REFERENCE_YEAR)).toMatchObject({ expiryDate: '1999-12-31' });
    expect(parseGs1('(17)991231', 2060)).toMatchObject({ expiryDate: '2099-12-31' });
    expect(parseGs1('(17)010101', 2060)).toMatchObject({ expiryDate: '2101-01-01' });
  });

  it('INV-FA01 TC5 returns null for an internal code', () => {
    expect(parseGs1('HU-000123', REFERENCE_YEAR)).toBeNull();
  });

  it('INV-FA01 TC6 names an unknown identifier of unknown length', () => {
    expect(parseGs1('(99)XYZ', REFERENCE_YEAR)).toEqual({
      problem: 'unknown_identifier',
      identifier: '99',
      value: 'XYZ',
    });
    expect(parseGs1(`01${GTIN}99XYZ`, REFERENCE_YEAR)).toMatchObject({
      problem: 'unknown_identifier',
      identifier: '99',
    });
  });

  it('INV-FA01 TC6 skips an unused identifier of known length', () => {
    expect(parseGs1(`(13)261231(01)${GTIN}`, REFERENCE_YEAR)).toMatchObject({ gtin: GTIN });
  });

  it('INV-FA01 TC6 refuses a batch longer than 20 characters', () => {
    expect(parseGs1('(10)ABCDEFGHIJKLMNOPQRSTU', REFERENCE_YEAR)).toMatchObject({
      problem: 'bad_length',
      identifier: '10',
    });
  });
});
