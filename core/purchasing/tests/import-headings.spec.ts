import { headingInFile } from '../application/import-headings';

describe('headings of an import file', () => {
  it.each(['Unit Price', 'UNIT PRICE', ' unit  price '])(
    '#1326 TC1 finds the unit price under the heading "%s"',
    (heading) => {
      expect(headingInFile(['Quantity', heading], 'Unit price')).toBe(heading);
    },
  );

  it('#1326 TC1 finds nothing for a misspelt heading', () => {
    expect(headingInFile(['Quantity', 'Unit prise'], 'Unit price')).toBeUndefined();
  });

  it('#1326 TC4 refuses a file with two headings for one field and names both', () => {
    expect(() => headingInFile(['Unit price', 'Unit Price'], 'Unit price')).toThrow(
      expect.objectContaining({
        code: 'WRITE-001',
        fields: [
          {
            field: 'file',
            message:
              'The file has more than one column for "Unit price": "Unit price", "Unit Price". Keep one.',
          },
        ],
      }),
    );
  });
});
