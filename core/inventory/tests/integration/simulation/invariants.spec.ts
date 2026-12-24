import { InventoryRefusal } from '../../../application/line-support';
import {
  assertI1,
  assertI2,
  assertI3,
  assertI5,
  assertOneStockMovedEach,
  InvariantBreach,
  throwIfDeadlockOrLockTimeout,
  type KeyRow,
  type LineRow,
  type MovementRow,
} from './invariants';

const itemA = '01990000-0000-7000-8000-0000000000a1';
const itemB = '01990000-0000-7000-8000-0000000000a2';
const keyPhysical = '01990000-0000-7000-8000-0000000000b1';
const keyVirtual = '01990000-0000-7000-8000-0000000000b2';
const keyOther = '01990000-0000-7000-8000-0000000000b3';
const movementOriginal = '01990000-0000-7000-8000-0000000000c1';
const movementReversal = '01990000-0000-7000-8000-0000000000c2';

function key(id: string, itemId: string, locationType: string): KeyRow {
  return { id, itemId, variantId: null, locationId: id, locationType };
}

function line(args: {
  readonly movementId: string;
  readonly fromStockKeyId: string;
  readonly toStockKeyId: string;
  readonly baseQuantity: string;
}): LineRow {
  return {
    movementId: args.movementId,
    fromStockKeyId: args.fromStockKeyId,
    toStockKeyId: args.toStockKeyId,
    baseQuantity: args.baseQuantity,
  };
}

describe('simulation invariant breaches', () => {
  it('INV-T33 TC6 I1 names the items when a line crosses item or variant', () => {
    const keys = [key(keyPhysical, itemA, 'storage'), key(keyOther, itemB, 'storage')];
    const lines = [
      line({
        movementId: movementOriginal,
        fromStockKeyId: keyPhysical,
        toStockKeyId: keyOther,
        baseQuantity: '2',
      }),
    ];
    expect(() => assertI1(keys, lines)).toThrow(InvariantBreach);
    expect(() => assertI1(keys, lines)).toThrow(
      expect.objectContaining({
        invariant: 'I1',
        message: expect.stringMatching(new RegExp(`${itemA}[\\s\\S]*${itemB}`)),
      }),
    );
  });

  it('INV-T33 TC6 I2 names the key when balance drifts or a virtual key has a row', () => {
    const keys = [key(keyPhysical, itemA, 'storage'), key(keyVirtual, itemA, 'supplier')];
    const lines = [
      line({
        movementId: movementOriginal,
        fromStockKeyId: keyVirtual,
        toStockKeyId: keyPhysical,
        baseQuantity: '10',
      }),
    ];
    expect(() =>
      assertI2(keys, [{ stockKeyId: keyPhysical, qtyBase: '9', reservedBase: '0' }], lines),
    ).toThrow(/I2:.*key .*b1/);
    // Physical balance matches the ledger so only the virtual-key row can breach.
    expect(() =>
      assertI2(
        keys,
        [
          { stockKeyId: keyPhysical, qtyBase: '10', reservedBase: '0' },
          { stockKeyId: keyVirtual, qtyBase: '1', reservedBase: '0' },
        ],
        lines,
      ),
    ).toThrow(/virtual key .*b2/);
  });

  it('INV-T33 TC6 I3 names the key when on-hand or reserved breaks', () => {
    expect(() => assertI3([{ stockKeyId: keyPhysical, qtyBase: '-1', reservedBase: '0' }])).toThrow(
      /I3:.*key .*b1.*on-hand/,
    );
    expect(() => assertI3([{ stockKeyId: keyPhysical, qtyBase: '2', reservedBase: '3' }])).toThrow(
      /I3:.*key .*b1.*reserved/,
    );
  });

  it('INV-T33 TC6 I5 names the reversal and key when the pair does not net', () => {
    const movements: MovementRow[] = [
      { id: movementOriginal, reversalOf: null },
      { id: movementReversal, reversalOf: movementOriginal },
    ];
    const lines = [
      line({
        movementId: movementOriginal,
        fromStockKeyId: keyPhysical,
        toStockKeyId: keyOther,
        baseQuantity: '4',
      }),
      line({
        movementId: movementReversal,
        fromStockKeyId: keyOther,
        toStockKeyId: keyPhysical,
        baseQuantity: '3',
      }),
    ];
    expect(() => assertI5(movements, lines)).toThrow(/I5:.*reversal .*c2.*key/);
  });
});

describe('#490 INT-T06 TC1 one stock_moved event for each movement', () => {
  const movements = [{ id: movementOriginal }, { id: movementReversal }];

  it('names the movement whose event is missing or doubled', () => {
    expect(() => assertOneStockMovedEach(movements, [movementOriginal])).toThrow(
      `Movement ${movementReversal} has 0 stock_moved events (expected 1)`,
    );
    expect(() =>
      assertOneStockMovedEach(movements, [movementOriginal, movementOriginal, movementReversal]),
    ).toThrow(`Movement ${movementOriginal} has 2 stock_moved events (expected 1)`);
  });

  it('accepts one event for each movement', () => {
    expect(() =>
      assertOneStockMovedEach(movements, [movementReversal, movementOriginal]),
    ).not.toThrow();
  });
});

describe('INV-T34 TC5c concurrent lock-failure report', () => {
  const firstCommandId = '01990000-0000-7000-8000-0000000000d1';
  const secondCommandId = '01990000-0000-7000-8000-0000000000d2';
  const commandIds = [firstCommandId, secondCommandId] as const;

  function twoDeep(code: string): unknown {
    return { cause: { cause: { code } } };
  }

  it('reports 40P01 and 55P03 two causes deep with both command ids and the state', () => {
    for (const state of ['40P01', '55P03'] as const) {
      expect(() => throwIfDeadlockOrLockTimeout(twoDeep(state), commandIds)).toThrow(
        new RegExp(`SQLSTATE ${state}[\\s\\S]*${firstCommandId}[\\s\\S]*${secondCommandId}`),
      );
    }
  });

  it('does not report a 23505 or an InventoryRefusal', () => {
    expect(() => throwIfDeadlockOrLockTimeout(twoDeep('23505'), commandIds)).not.toThrow();
    const refusal = new InventoryRefusal(
      'insufficient_stock',
      'lines.0.quantity',
      'insufficient stock',
      '1',
    );
    expect(() => throwIfDeadlockOrLockTimeout(refusal, commandIds)).not.toThrow();
  });
});
