import { GS1_GROUP_SEPARATOR, parseGs1 } from '../domain/gs1';

const GS = GS1_GROUP_SEPARATOR;
const SYMBOLOGY = ']C1';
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
      elements: [
        { identifier: '01', value: GTIN },
        { identifier: '17', value: '261231' },
        { identifier: '10', value: 'ABC123' },
      ],
    });
  });

  it('INV-FA01 TC2 reads the raw form with group separators the same way', () => {
    const raw = `${SYMBOLOGY}01${GTIN}17261231` + `10ABC123${GS}21SN9`;
    expect(parseGs1(raw, REFERENCE_YEAR)).toEqual({
      gtin: GTIN,
      batch: 'ABC123',
      expiryDate: '2026-12-31',
      sscc: null,
      serial: 'SN9',
      elements: [
        { identifier: '01', value: GTIN },
        { identifier: '17', value: '261231' },
        { identifier: '10', value: 'ABC123' },
        { identifier: '21', value: 'SN9' },
      ],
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

  it('INV-FA01 review reads a two-digit year within 50 years of the reference year', () => {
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
    expect(parseGs1(`${GS}01${GTIN}99XYZ`, REFERENCE_YEAR)).toMatchObject({
      problem: 'unknown_identifier',
      identifier: '99',
    });
  });

  it('INV-FA01 review skips an unused identifier of known length', () => {
    expect(parseGs1(`(13)261231(01)${GTIN}`, REFERENCE_YEAR)).toMatchObject({ gtin: GTIN });
  });

  it('INV-FA01 review refuses a batch longer than 20 characters', () => {
    expect(parseGs1('(10)ABCDEFGHIJKLMNOPQRSTU', REFERENCE_YEAR)).toMatchObject({
      problem: 'bad_length',
      identifier: '10',
    });
  });

  it('INV-FA01 review returns null for an internal code that starts with digits', () => {
    expect(parseGs1('100234', REFERENCE_YEAR)).toBeNull();
    expect(parseGs1('0112345', REFERENCE_YEAR)).toBeNull();
    expect(parseGs1('2412-B7', REFERENCE_YEAR)).toBeNull();
    expect(parseGs1('01/A/03', REFERENCE_YEAR)).toBeNull();
  });

  it('INV-FA01 review reads each symbology identifier and a leading group separator as GS1', () => {
    for (const marker of [']C1', ']d2', ']Q3', ']e0', ']J1', GS]) {
      expect(parseGs1(`${marker}01${GTIN}`, REFERENCE_YEAR)).toMatchObject({ gtin: GTIN });
    }
    expect(parseGs1(`]A001${GTIN}`, REFERENCE_YEAR)).toBeNull();
  });

  it('INV-FA01 review skips a group separator after a fixed-length field or at the end', () => {
    expect(parseGs1(`${SYMBOLOGY}01${GTIN}${GS}10ABC${GS}`, REFERENCE_YEAR)).toMatchObject({
      gtin: GTIN,
      batch: 'ABC',
    });
  });

  it('INV-FA01 review skips a measure of known length, raw and bracketed', () => {
    const expected = { gtin: GTIN, batch: 'B1' };
    expect(parseGs1(`(3103)000500(01)${GTIN}(10)B1`, REFERENCE_YEAR)).toMatchObject(expected);
    expect(parseGs1(`${SYMBOLOGY}3103000500` + `01${GTIN}10B1`, REFERENCE_YEAR)).toMatchObject(
      expected,
    );
  });

  it('INV-FA01 review skips a location identifier of three digits', () => {
    const raw = `${SYMBOLOGY}4140123456789012` + `01${GTIN}`;
    expect(parseGs1(raw, REFERENCE_YEAR)).toMatchObject({ gtin: GTIN });
    expect(parseGs1(`(414)0123456789012(01)${GTIN}`, REFERENCE_YEAR)).toMatchObject({ gtin: GTIN });
  });

  it('INV-FA01 review lists every element as read, skipped ones too', () => {
    const result = parseGs1(`(3103)000500(17)261200`, REFERENCE_YEAR);
    expect(result).toMatchObject({
      expiryDate: '2026-12-31',
      elements: [
        { identifier: '3103', value: '000500' },
        { identifier: '17', value: '261200' },
      ],
    });
  });

  it('INV-FA01 review names a value of the wrong length or characters', () => {
    expect(parseGs1(`(01)${GTIN.slice(1)}`, REFERENCE_YEAR)).toMatchObject({
      problem: 'bad_length',
      identifier: '01',
    });
    expect(parseGs1('(17)26A231', REFERENCE_YEAR)).toEqual({
      problem: 'bad_characters',
      identifier: '17',
      value: '26A231',
    });
    expect(parseGs1('(10)AB CD', REFERENCE_YEAR)).toMatchObject({
      problem: 'bad_characters',
      identifier: '10',
    });
    expect(parseGs1('(10)AB#CD', REFERENCE_YEAR)).toMatchObject({ problem: 'bad_characters' });
    expect(parseGs1('(10)AB-c/d_1', REFERENCE_YEAR)).toMatchObject({ batch: 'AB-c/d_1' });
  });

  it('INV-FA01 review refuses a serial over 20 characters and an empty batch', () => {
    expect(parseGs1('(21)ABCDEFGHIJKLMNOPQRSTU', REFERENCE_YEAR)).toMatchObject({
      problem: 'bad_length',
      identifier: '21',
    });
    expect(parseGs1('(10)', REFERENCE_YEAR)).toEqual({
      problem: 'bad_length',
      identifier: '10',
      value: '',
    });
  });

  it('INV-FA01 review calls a string that is not made of bracketed fields malformed', () => {
    expect(parseGs1(`(01)${GTIN}junk(`, REFERENCE_YEAR)).toMatchObject({ problem: 'malformed' });
    expect(parseGs1(SYMBOLOGY, REFERENCE_YEAR)).toMatchObject({ problem: 'malformed' });
  });

  it('INV-FA01 review refuses a repeated identifier with another value', () => {
    expect(parseGs1('(10)A(10)B', REFERENCE_YEAR)).toEqual({
      problem: 'malformed',
      identifier: '10',
      value: 'B',
    });
    expect(parseGs1('(10)A(10)A', REFERENCE_YEAR)).toMatchObject({ batch: 'A' });
  });

  it('INV-FA01 review keeps a two-digit year 50 years ahead and moves 51 back a century', () => {
    expect(parseGs1('(17)760101', REFERENCE_YEAR)).toMatchObject({ expiryDate: '2076-01-01' });
    expect(parseGs1('(17)770101', REFERENCE_YEAR)).toMatchObject({ expiryDate: '1977-01-01' });
  });
});
