import { documentDateFromPreamble } from '../application/packing-list-parse';

const dayFirst = { dateFormat: 'DD/MM/YYYY', decimalSeparator: '.' } as const;

describe('the document date of a packing list', () => {
  it.each([
    ['a date in the format of the file', '02/04/2027'],
    ['a date cell of the spreadsheet', new Date(Date.UTC(2027, 3, 2))],
  ])('#1247 TC2 reads %s', (_cell, cell) => {
    expect(documentDateFromPreamble([['Document date', cell]], dayFirst)).toEqual({
      kind: 'date',
      date: '2027-04-02',
    });
  });

  it.each([
    ['no header block, as in a .csv file', undefined],
    ['no date row', [['Supplier document number', '0001']]],
    ['an empty date', [['Document date']]],
    ['a blank date', [['Document date', ' ']]],
  ])('#1247 TC4 finds none with %s', (_reason, preamble) => {
    expect(documentDateFromPreamble(preamble, dayFirst)).toEqual({ kind: 'none' });
  });

  it('#1247 tells a date it cannot read from a missing one', () => {
    expect(documentDateFromPreamble([['Document date', '2027-04-02']], dayFirst)).toEqual({
      kind: 'unreadable',
      text: '2027-04-02',
    });
  });
});
