import { dispatchErrors } from '@loomtiq/contracts';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import {
  assertListedKeysLeft,
  assertUnitsUnchanged,
  rethrowUnitRefusal,
} from '../application/dispatch-gate-out';
import type { HandlingUnitFacts } from '../application/ports';
import { ShippingRefusal } from '../application/refusal';

const NUMBER = 'DSP-00001';

const lineOf = (
  stockKeyId: string,
  quantityValue: string,
  namedUnitId: string | null = 'unit_1',
) => ({
  stockKeyId,
  quantityValue,
  quantityUnit: 'H87',
  namedUnitId,
  namedUnitCode: namedUnitId === null ? null : `code of ${namedUnitId}`,
});

function unitHolding(id: string, onHandByKey: Record<string, string>): [string, HandlingUnitFacts] {
  const contents = Object.entries(onHandByKey).map(([stockKeyId, onHand]) => ({
    stockKeyId,
    status: 'available',
    onHand,
    reserved: '0',
  }));
  const place = { id: 'place_1', code: 'FG-01' };
  return [
    id,
    { id, code: id, typeKey: 'unit_type_a', branchId: 'branch_1', parentId: null, place, contents },
  ];
}

function errorFrom(attempt: () => void): unknown {
  try {
    attempt();
  } catch (error) {
    return error;
  }
  return null;
}

function expectUnitChanged(attempt: () => void, detail: string): void {
  const refusal = errorFrom(attempt);
  if (!(refusal instanceof ShippingRefusal)) {
    throw new Error(`expected a shipping refusal, got ${String(refusal)}`);
  }
  expect(refusal.toBody()).toMatchObject({
    code: dispatchErrors.dispatchUnitChanged.code,
    fields: [{ field: 'dispatchId', message: expect.stringContaining(detail) }],
  });
}

const plainRefusal = (field: string) =>
  new WriteError(WriteErrorCode.invalid, 'The request is not valid.', {
    fields: [{ field, message: 'An empty unit has no place. (unit_1)' }],
  });

describe('units of a dispatch at gate-out', () => {
  const lines = [
    lineOf('key_loose', '5.000000', null),
    lineOf('key_1', '30.000000'),
    lineOf('key_2', '0.300000'),
    lineOf('key_3', '7.000000', 'unit_2'),
  ];
  const secondUnit = unitHolding('unit_2', { key_3: '7' });

  it('FGD-T07 TC4 lets units through that hold the same keys and quantities, whatever the zeros', () => {
    const facts = new Map([unitHolding('unit_1', { key_2: '0.3', key_1: '30' }), secondUnit]);

    expect(() => assertUnitsUnchanged(NUMBER, lines, facts)).not.toThrow();
  });

  it.each<{ change: string; held: Record<string, string> }>([
    {
      change: 'a quantity went down by the last decimal',
      held: { key_1: '30', key_2: '0.299999' },
    },
    { change: 'a quantity went up', held: { key_1: '31', key_2: '0.3' } },
    { change: 'a key was added', held: { key_1: '30', key_2: '0.3', key_9: '1' } },
    { change: 'a key is gone', held: { key_1: '30' } },
    { change: 'one key took the place of another', held: { key_1: '30', key_9: '0.3' } },
    { change: 'it is empty', held: {} },
  ])('FGD-T07 TC4 refuses a unit when $change', ({ held }) => {
    const facts = new Map([unitHolding('unit_1', held), secondUnit]);

    expectUnitChanged(
      () => assertUnitsUnchanged(NUMBER, lines, facts),
      'DSP-00001: unit code of unit_1',
    );
  });

  it('FGD-T07 TC4 checks every named unit and refuses one that is not there any more', () => {
    const facts = new Map([unitHolding('unit_1', { key_1: '30', key_2: '0.3' })]);

    expectUnitChanged(
      () => assertUnitsUnchanged(NUMBER, lines, facts),
      'DSP-00001: unit code of unit_2',
    );
  });

  const shippedOf = (stockKeyIds: string[]) =>
    stockKeyIds.map((fromStockKeyId) => ({
      handlingUnitId: 'unit_1',
      lineId: 'line_1',
      fromStockKeyId,
      toStockKeyId: 'key_customer',
    }));

  it('FGD-T07 TC4 accepts a posting that took out exactly the listed unit keys', () => {
    const shipped = shippedOf(['key_3', 'key_2', 'key_1']);

    expect(() => assertListedKeysLeft(NUMBER, lines, shipped)).not.toThrow();
  });

  it.each([
    { change: 'one key more', keys: ['key_1', 'key_2', 'key_3', 'key_9'] },
    { change: 'one key less', keys: ['key_1', 'key_2'] },
    { change: 'another key', keys: ['key_1', 'key_2', 'key_9'] },
  ])('FGD-T07 TC4 refuses a posting that took out $change', ({ keys }) => {
    expectUnitChanged(() => assertListedKeysLeft(NUMBER, lines, shippedOf(keys)), NUMBER);
  });
});

describe('a refusal of the owner of stock at gate-out', () => {
  it.each(['lines.0.handlingUnitId', 'lines.12.handlingUnitId', 'lines'])(
    'FGD-T07 TC4 becomes dispatch_unit_changed when it is a plain one at %s',
    (field) => {
      expectUnitChanged(
        () => rethrowUnitRefusal(NUMBER, plainRefusal(field)),
        'DSP-00001: An empty unit has no place. (unit_1)',
      );
    },
  );

  it.each([
    { name: 'about the stock in a unit', error: plainRefusal('lines.0.stockKeyId') },
    { name: 'about the business date', error: plainRefusal('businessDate') },
    {
      name: 'the host has already translated',
      error: new ShippingRefusal(dispatchErrors.dispatchStockGone, 'lines', NUMBER),
    },
    { name: 'that is not a refusal', error: new Error('connection lost') },
  ])('FGD-T07 TC5 stays the same error $name', ({ error }) => {
    expect(errorFrom(() => rethrowUnitRefusal(NUMBER, error))).toBe(error);
  });
});
