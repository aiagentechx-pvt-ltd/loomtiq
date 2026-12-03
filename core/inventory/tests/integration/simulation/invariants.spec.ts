import {
  assertI1,
  assertI2,
  assertI3,
  assertI5,
  InvariantBreach,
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
    expect(() =>
      assertI3([{ stockKeyId: keyPhysical, qtyBase: '-1', reservedBase: '0' }]),
    ).toThrow(/I3:.*key .*b1.*on-hand/);
    expect(() =>
      assertI3([{ stockKeyId: keyPhysical, qtyBase: '2', reservedBase: '3' }]),
    ).toThrow(/I3:.*key .*b1.*reserved/);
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
