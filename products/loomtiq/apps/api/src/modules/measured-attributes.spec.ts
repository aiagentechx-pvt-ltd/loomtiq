import { Logger } from '@nestjs/common';
import {
  attributeDefinitionsPackSchema,
  handlingUnitTypesPackSchema,
  type StockKeyTracking,
} from '@loomtiq/inventory';
import { placeValues } from './measured-attributes';

const decimalAttribute = (code: string, unitCode: string, appliesTo: string[]) => ({
  code,
  messageKey: `pack.${code}`,
  appliesTo,
  valueType: 'decimal',
  unitCode,
  sources: ['measured'],
});

const definitions = {
  attributes: attributeDefinitionsPackSchema.parse({
    attributes: [
      decimalAttribute('attr_length', 'CMT', ['lot', 'handling_unit']),
      decimalAttribute('attr_heat', 'CEL', ['lot']),
      decimalAttribute('attr_mass', 'MGM', ['lot']),
    ],
  }).attributes,
  handlingUnitTypes: handlingUnitTypesPackSchema.parse({
    types: [
      { key: 'type_any', messageKey: 'pack.any', maxContentKeys: 1 },
      { key: 'type_limited', messageKey: 'pack.limited', maxContentKeys: 1, attributes: [] },
    ],
  }).types,
};

const LOT = { kind: 'lot', id: 'lot-1' };
const UNIT = { kind: 'handling_unit', id: 'unit-1' };
const lotOnly: StockKeyTracking = {
  lotId: LOT.id,
  handlingUnitId: null,
  handlingUnitTypeKey: null,
};
const lotInUnit = (handlingUnitTypeKey: string): StockKeyTracking => ({
  lotId: LOT.id,
  handlingUnitId: UNIT.id,
  handlingUnitTypeKey,
});

const LENGTH = { attributeCode: 'attr_length', value: '12.5', unit: 'MTR' };
const LENGTH_STORED = {
  code: 'attr_length',
  value: '1250.000000',
  unit: 'CMT',
  source: 'measured',
};

function placed(tracking: StockKeyTracking, ...values: (typeof LENGTH)[]) {
  return placeValues(
    { commandId: 'command-1', stockKeyId: 'key-1', values },
    tracking,
    definitions,
  );
}

describe('placeValues', () => {
  it('#1422 TC5 gives the handling unit a value it takes, in the unit of the definition', () => {
    expect(placed(lotInUnit('type_any'), LENGTH)).toEqual([
      { target: UNIT, attributes: [LENGTH_STORED] },
    ]);
  });

  it('#1422 TC6 gives the lot the value when the key has no unit', () => {
    expect(placed(lotOnly, LENGTH)).toEqual([{ target: LOT, attributes: [LENGTH_STORED] }]);
  });

  it('#1422 TC7 gives the lot a value the type of the unit does not list', () => {
    expect(placed(lotInUnit('type_limited'), LENGTH)).toEqual([
      { target: LOT, attributes: [LENGTH_STORED] },
    ]);
  });

  it('#1422 TC7 leaves out a value for a key with neither a lot nor a unit', () => {
    const neither = { lotId: null, handlingUnitId: null, handlingUnitTypeKey: null };

    expect(placed(neither, LENGTH)).toEqual([]);
  });

  it('#1422 takes a value in a unit without a factor when the definition has the same unit', () => {
    const [atLot] = placed(lotOnly, { attributeCode: 'attr_heat', value: '21.5', unit: 'CEL' });

    expect(atLot?.attributes).toEqual([
      { code: 'attr_heat', value: '21.500000', unit: 'CEL', source: 'measured' },
    ]);
  });

  it('#1422 rounds half up to the decimals of the unit of the definition', () => {
    // 0.000075 × 2.54 = 0.0001905
    const [atLot] = placed(lotOnly, { ...LENGTH, value: '0.000075', unit: 'INH' });

    expect(atLot?.attributes).toEqual([{ ...LENGTH_STORED, value: '0.000191' }]);
  });

  it('#1422 leaves out, with a warning, a value too large for the unit of the definition', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const heavy = { attributeCode: 'attr_mass', value: '99999999999999', unit: 'TNE' };

    expect(placed(lotOnly, heavy, LENGTH)).toEqual([{ target: LOT, attributes: [LENGTH_STORED] }]);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('attr_mass of stock key key-1'));
    warn.mockRestore();
  });
});
