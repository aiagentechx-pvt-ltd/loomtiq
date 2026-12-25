import type { z } from 'zod';
import {
  acceptDeviationCommandSchema,
  addExtraLineCommandSchema,
  dispenseCommandSchema,
  finishLineCommandSchema,
  productionOrderMessages,
  reportOutputCommandSchema,
  returnLeftoverCommandSchema,
  reverseOrderPostingCommandSchema,
} from '../src';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const secondId = '0199b2a0-7c31-7abc-8def-000000000011';
const kilograms = (value: unknown) => ({ value, unit: 'KGM' });
const pieces = (value: string) => ({ value, unit: 'H87' });

const posting = { commandId: id, businessDate: '2026-12-25' };
const dispensing = {
  ...posting,
  orderLineId: id,
  stockKeyId: secondId,
  quantity: kilograms('36.5'),
};
const deviation = {
  commandId: id,
  orderLineId: id,
  limit: { side: 'upper', quantity: kilograms('38.2') },
  reason: 'The lot is weaker than usual',
};
const extraLine = {
  commandId: id,
  orderId: id,
  itemId: secondId,
  quantity: kilograms('2'),
  reasonCode: 'reason_a',
};
const madeLine = {
  kind: 'made',
  itemId: id,
  quantity: kilograms('500'),
  toLocationId: id,
  lotCode: 'B-1',
};
const packedLine = {
  kind: 'packed',
  itemId: secondId,
  bulk: { stockKeyId: id, quantity: kilograms('1004') },
  materials: [{ orderLineId: id, stockKeyId: secondId, quantity: pieces('800') }],
  pieces: [{ toLocationId: id, quantity: pieces('800') }],
};
const reportOf = (...lines: object[]) => ({ ...posting, orderId: id, lines });
const leftover = {
  ...posting,
  orderId: id,
  orderLineId: id,
  from: { kind: 'stock', stockKeyId: id },
  quantity: kilograms('163'),
  toLocationId: secondId,
};
const reversal = { ...posting, orderId: id, movementId: secondId, reasonCode: 'entered_twice' };

/** The paths a command is refused at; empty when it is accepted. */
function refusedPaths(schema: z.ZodType, command: object): string[] {
  const result = schema.safeParse(command);
  return (result.error?.issues ?? []).map((issue) => issue.path.join('.'));
}

describe('every floor command', () => {
  it.each<[string, z.ZodType, object]>([
    ['dispense', dispenseCommandSchema, dispensing],
    ['accept a deviation', acceptDeviationCommandSchema, deviation],
    ['finish a line', finishLineCommandSchema, { commandId: id, orderLineId: id }],
    ['add an extra line', addExtraLineCommandSchema, extraLine],
    ['report output', reportOutputCommandSchema, reportOf(madeLine)],
    ['return leftovers', returnLeftoverCommandSchema, leftover],
    ['reverse a posting', reverseOrderPostingCommandSchema, reversal],
  ])('#1488 needs a command id to %s', (_name, schema, command) => {
    expect(refusedPaths(schema, command)).toEqual([]);
    expect(refusedPaths(schema, { ...command, commandId: undefined })).toEqual(['commandId']);
  });
});

describe('dispense against an order line', () => {
  it('#1488 TC1 refuses a dispensing without the stock of a lot', () => {
    expect(refusedPaths(dispenseCommandSchema, { ...dispensing, stockKeyId: undefined })).toEqual([
      'stockKeyId',
    ]);
  });

  it.each([
    ['without a unit', { value: '36.5' }, 'quantity.unit'],
    ['as a JavaScript number', kilograms(36.5), 'quantity.value'],
    ['of zero', kilograms('0.0'), 'quantity.value'],
  ])('#1488 TC2 refuses a quantity %s', (_name, quantity, path) => {
    expect(refusedPaths(dispenseCommandSchema, { ...dispensing, quantity })).toEqual([path]);
  });
});

describe('change the lines of an order on the floor', () => {
  it.each([[undefined], [''], ['  ']])('#1488 TC3 refuses a deviation with reason %j', (reason) => {
    expect(refusedPaths(acceptDeviationCommandSchema, { ...deviation, reason })).toEqual([
      'reason',
    ]);
  });

  it('#1488 lets a deviation bring the lower limit to zero, but not the upper one', () => {
    const limitOfZero = (side: string) => ({
      ...deviation,
      limit: { side, quantity: kilograms('0') },
    });
    expect(refusedPaths(acceptDeviationCommandSchema, limitOfZero('lower'))).toEqual([]);
    expect(refusedPaths(acceptDeviationCommandSchema, limitOfZero('upper'))).toEqual([
      'limit.quantity.value',
    ]);
  });

  it('#1488 TC4 refuses an extra line without a reason code', () => {
    expect(
      refusedPaths(addExtraLineCommandSchema, { ...extraLine, reasonCode: undefined }),
    ).toEqual(['reasonCode']);
  });
});

describe('report the output of an order', () => {
  it('#1488 TC5 takes made and packed lines in one report', () => {
    expect(refusedPaths(reportOutputCommandSchema, reportOf(madeLine, packedLine))).toEqual([]);
  });

  it('#1488 TC5 refuses a report with no lines', () => {
    expect(refusedPaths(reportOutputCommandSchema, reportOf())).toEqual(['lines']);
  });

  it.each([madeLine, packedLine])(
    '#1488 TC5 refuses a manufacture date on a $kind line',
    (line) => {
      const dated = { ...line, manufactureDate: '2026-12-25' };
      expect(refusedPaths(reportOutputCommandSchema, reportOf(dated))).toEqual(['lines.0']);
    },
  );

  it.each([
    ['no bulk lot', { bulk: undefined }, 'lines.0.bulk'],
    ['a lot of its own', { lotCode: 'P-1' }, 'lines.0'],
    ['nothing about its materials', { materials: undefined }, 'lines.0.materials'],
    ['no place for its pieces', { pieces: [] }, 'lines.0.pieces'],
  ])('#1488 TC5 refuses a packed line that names %s', (_name, change, path) => {
    const report = reportOf({ ...packedLine, ...change });
    expect(refusedPaths(reportOutputCommandSchema, report)).toEqual([path]);
  });

  it('#1488 weighs the bulk once for pieces on several handling units', () => {
    const onUnit = (code: string) => ({
      toLocationId: id,
      handlingUnit: { code, typeKey: 'type_carton' },
      quantity: pieces('400'),
    });
    const report = reportOf({ ...packedLine, pieces: [onUnit('CTN-1'), onUnit('CTN-2')] });
    expect(refusedPaths(reportOutputCommandSchema, report)).toEqual([]);
  });

  it('#1488 counts the bulk, the materials and the pieces of packed lines towards the 500 stock lines', () => {
    const packedLines = (count: number) => Array.from({ length: count }, () => packedLine);
    const postsFiveHundred = reportOf(...packedLines(166), madeLine, madeLine);
    expect(refusedPaths(reportOutputCommandSchema, postsFiveHundred)).toEqual([]);
    expect(refusedPaths(reportOutputCommandSchema, reportOf(...packedLines(167)))).toEqual([
      'lines',
    ]);
    const [piece] = packedLine.pieces;
    const onManyPlaces = { ...packedLine, pieces: Array.from({ length: 499 }, () => piece) };
    expect(refusedPaths(reportOutputCommandSchema, reportOf(onManyPlaces))).toEqual(['lines']);
  });

  it('#1488 refuses more than 500 materials at the list of materials', () => {
    const [material] = packedLine.materials;
    const materials = Array.from({ length: 501 }, () => material);
    expect(
      refusedPaths(reportOutputCommandSchema, reportOf({ ...packedLine, materials })),
    ).toContain('lines.0.materials');
  });

  it('#1488 refuses packed pieces that are not whole', () => {
    const report = reportOf({
      ...packedLine,
      pieces: [{ toLocationId: id, quantity: pieces('800.5') }],
    });
    const [issue] = reportOutputCommandSchema.safeParse(report).error?.issues ?? [];
    expect(issue?.message).toBe(productionOrderMessages.wholePieces);
  });
});

describe('correct what was posted on an order', () => {
  it.each([[undefined], ['because'], ['']])(
    '#1488 TC6 refuses a reversal with the reason %j',
    (reasonCode) => {
      expect(refusedPaths(reverseOrderPostingCommandSchema, { ...reversal, reasonCode })).toEqual([
        'reasonCode',
      ]);
    },
  );

  it('#1488 keeps what the person wrote about a reversal as its note', () => {
    const noted = { ...reversal, note: 'The scale was read twice' };
    expect(reverseOrderPostingCommandSchema.parse(noted).note).toBe('The scale was read twice');
  });

  it.each([
    ['no order line', { orderLineId: undefined }, 'orderLineId'],
    ['a quantity without its unit', { quantity: { value: '163' } }, 'quantity.unit'],
  ])('#1488 TC7 refuses leftovers returned with %s', (_name, change, path) => {
    expect(refusedPaths(returnLeftoverCommandSchema, { ...leftover, ...change })).toEqual([path]);
  });

  it('#1488 returns loose stock or a handling unit', () => {
    const unit = { ...leftover, from: { kind: 'handling_unit', handlingUnitId: id } };
    expect(refusedPaths(returnLeftoverCommandSchema, unit)).toEqual([]);
    expect(refusedPaths(returnLeftoverCommandSchema, { ...leftover, from: undefined })).toEqual([
      'from',
    ]);
  });
});
