import { refuseOversizedDecimals } from '../application/packing-list-parse';

const labels = new Map([
  ['quantity', 'Quantity'],
  ['grossWeight', 'Gross weight'],
]);
const checked = (values: Record<string, string>) => {
  const [row] = refuseOversizedDecimals(
    [{ rowNumber: 4, values, issues: [] }],
    new Set(labels.keys()),
    (field) => labels.get(field) ?? field,
  );
  return row;
};

const FOURTEEN_DIGITS = '12345678901234';
const FIFTEEN_DIGITS = '123456789012345';

describe('decimals of an imported file', () => {
  it.each(['quantity', 'grossWeight'])(
    '#755 TC5 refuses a %s with 15 digits before the point as an issue of its row',
    (field) => {
      const row = checked({ item: 'A-1', [field]: FIFTEEN_DIGITS });
      expect(row?.values).toEqual({ item: 'A-1' });
      expect(row?.issues).toEqual([
        {
          rowNumber: 4,
          field,
          code: 'invalid',
          message: `Row 4: ${String(labels.get(field))} has more than 14 digits before the decimal point.`,
        },
      ]);
    },
  );

  it.each([
    FOURTEEN_DIGITS,
    `${FOURTEEN_DIGITS}.123456`,
    `-${FOURTEEN_DIGITS}`,
    `000${FOURTEEN_DIGITS}`,
  ])('#755 TC5 keeps %s, which fits', (quantity) => {
    const row = checked({ quantity });
    expect(row?.values).toEqual({ quantity });
    expect(row?.issues).toEqual([]);
  });
});
