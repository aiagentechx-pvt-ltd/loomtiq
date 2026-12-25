import { saveRecipeVersionCommandSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { WriteError } from '@loomtiq/write';
import type { ItemRecord } from '../application/ports';
import { assertFitsBasis, contentOf } from '../application/recipe-content';

const itemIn = (baseUnit: string): ItemRecord => ({
  id: uuidv7(),
  code: baseUnit,
  name: `Kept in ${baseUnit}`,
  active: true,
  baseUnit,
  baseDecimals: 3,
});

const weighed = itemIn('KGM');
const measured = itemIn('LTR');
const items = new Map([weighed, measured].map((item) => [item.id, item]));
const tolerance = { underPercent: '0', overPercent: '0' };
const output = { role: 'main', itemId: weighed.id, expected: { kind: 'share', percent: '100' } };
const envelope = {
  commandId: uuidv7(),
  recipe: { kind: 'new', outputItemId: weighed.id },
  outputs: [output],
};

/** What the filter answers when this request is checked against the rules of its basis. */
function refusalOf(change: object) {
  const input = saveRecipeVersionCommandSchema.parse({ ...envelope, ...change });
  try {
    assertFitsBasis(contentOf(input), items);
  } catch (error) {
    if (error instanceof WriteError) {
      return error.toBody();
    }
    throw error;
  }
  return null;
}

const inLitres = { value: '1', unit: 'LTR' };
const byQuantity = { basis: 'by_quantity', baseBatch: { value: '10', unit: 'KGM' } };

describe('the content of a recipe version against its basis', () => {
  it('#1495 TC5 names the line whose item is kept in another kind of unit than the batch', () => {
    const lines = [
      { itemId: weighed.id, percentage: '50', tolerance },
      { itemId: measured.id, percentage: '50', tolerance },
    ];
    expect(refusalOf({ basis: 'by_percentage', batchUnit: 'KGM', lines })).toMatchObject({
      code: 'recipe_line_unit_mismatch',
      fields: [{ field: 'lines.1.itemId', message: expect.stringContaining('KGM, LTR') }],
    });
  });

  it('#1495 TC5 names every line and output that breaks a rule', () => {
    const lines = [
      { itemId: weighed.id, quantity: inLitres, tolerance },
      { itemId: measured.id, quantity: inLitres, tolerance },
    ];
    const inPieces = { kind: 'quantity', quantity: { value: '1', unit: 'H87' } };
    const outputs = [{ ...output, expected: inPieces }];
    expect(refusalOf({ ...byQuantity, lines, outputs })).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'lines.0' }, { field: 'outputs.0' }],
    });
  });

  it('#1495 TC5 refuses a base batch in a unit that nothing converts', () => {
    const baseBatch = { value: '10', unit: 'ZZZ' };
    const lines = [{ itemId: weighed.id, quantity: { value: '1', unit: 'KGM' }, tolerance }];
    const inKilograms = { kind: 'quantity', quantity: { value: '9', unit: 'KGM' } };
    const outputs = [{ ...output, expected: inKilograms }];
    expect(refusalOf({ basis: 'by_quantity', baseBatch, lines, outputs })).toMatchObject({
      fields: [{ field: 'baseBatch.unit', message: expect.stringContaining('ZZZ') }],
    });
  });

  it('#1495 TC5 refuses a linked line in a unit that nothing converts', () => {
    const linked = { linkAttributeKey: 'density', linkRule: 'multiply' };
    const quantity = { value: '1', unit: 'ZZZ' };
    const lines = [{ itemId: weighed.id, quantity, tolerance, ...linked }];
    expect(refusalOf({ ...byQuantity, lines })).toMatchObject({
      fields: [{ field: 'lines.0.quantity.unit', message: expect.stringContaining('ZZZ') }],
    });
  });

  it('#1495 TC5 refuses an output that is repeated in capitals', () => {
    const lines = [{ itemId: weighed.id, quantity: { value: '1', unit: 'KGM' }, tolerance }];
    const again = { ...output, role: 'co_product', itemId: weighed.id.toUpperCase() };
    expect(refusalOf({ ...byQuantity, lines, outputs: [output, again] })).toMatchObject({
      fields: [{ field: 'outputs' }],
    });
  });

  it('#1495 TC5 takes a line whose unit a lot attribute links', () => {
    const linked = { linkAttributeKey: 'density', linkRule: 'multiply' };
    const lines = [{ itemId: weighed.id, quantity: inLitres, tolerance, ...linked }];
    expect(refusalOf({ ...byQuantity, lines })).toBeNull();
  });
});
