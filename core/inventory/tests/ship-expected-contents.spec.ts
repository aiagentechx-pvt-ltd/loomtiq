import { shipHandlingUnitsCommandSchema } from '@loomtiq/contracts';
import { payloadHash } from '@loomtiq/write';
import { holdsExactly, type UnitContent } from '../domain/unit-contents';

const FIRST_KEY = '0197c3a0-0000-7000-8000-00000000000a';
const SECOND_KEY = '0197c3a0-0000-7000-8000-00000000000b';
const OTHER_KEY = '0197c3a0-0000-7000-8000-00000000000c';

const content = (stockKeyId: string, value: string, unit = 'KGM'): UnitContent => ({
  stockKeyId,
  baseQuantity: { value, unit },
});

const bodyWithoutExpectedContents = {
  commandId: '0197c3a0-0000-7000-8000-000000000002',
  businessDate: '2026-12-22',
  sourceDocument: {
    type: 'dispatch',
    id: '0197c3a0-0000-7000-8000-000000000003',
    code: 'DSP-00001',
  },
  lines: [{ handlingUnitId: '0197c3a0-0000-7000-8000-000000000001' }],
};
/** The receipt hash this body had before a line could name its expected contents. */
const STORED_RECEIPT_HASH = 'dc66682ad92d902feac0afedb734bddcf170df3de0c4337405b78482313abd81';

describe('expected contents of a shipped unit', () => {
  const held = [content(FIRST_KEY, '30.000000'), content(SECOND_KEY, '0.300000')];

  it.each([
    {
      name: 'the same keys in another order, whatever the zeros',
      expected: [content(SECOND_KEY, '0.3'), content(FIRST_KEY, '30')],
    },
    {
      name: 'ids in capitals',
      expected: [
        content(FIRST_KEY.toUpperCase(), '30.000000'),
        content(SECOND_KEY.toUpperCase(), '0.300000'),
      ],
    },
  ])('#981 TC1 match $name', ({ expected }) => {
    expect(holdsExactly(held, expected)).toBe(true);
  });

  it.each([
    {
      name: 'a quantity lower by the last decimal',
      expected: [content(FIRST_KEY, '30'), content(SECOND_KEY, '0.299999')],
    },
    {
      name: 'a higher quantity',
      expected: [content(FIRST_KEY, '31'), content(SECOND_KEY, '0.3')],
    },
    {
      name: 'a key the unit does not hold',
      expected: [...held, content(OTHER_KEY, '1')],
    },
    { name: 'one key less than the unit holds', expected: [content(FIRST_KEY, '30')] },
    {
      name: 'another key in place of one',
      expected: [content(FIRST_KEY, '30'), content(OTHER_KEY, '0.3')],
    },
    {
      name: 'one key twice in place of the other',
      expected: [content(FIRST_KEY, '30'), content(FIRST_KEY, '30')],
    },
    {
      name: 'the same number in another unit',
      expected: [content(FIRST_KEY, '30', 'GRM'), content(SECOND_KEY, '0.3')],
    },
  ])('#981 TC2 do not match $name', ({ expected }) => {
    expect(holdsExactly(held, expected)).toBe(false);
  });

  it('#981 TC4 a body without expected contents keeps the hash its stored receipt has, so it replays', () => {
    const parsed = shipHandlingUnitsCommandSchema.parse(bodyWithoutExpectedContents);

    expect(payloadHash(parsed)).toBe(STORED_RECEIPT_HASH);
  });
});
