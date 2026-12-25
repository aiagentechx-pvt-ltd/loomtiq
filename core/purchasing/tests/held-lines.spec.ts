import type { LotInput, ReceiveResult } from '@loomtiq/contracts';
import type { AcceptedLine } from '../application/accepted-lines';
import { heldLinesOf } from '../application/held-lines';
import type { ReceiveLinesToPost, ReceivedUnitToPost } from '../application/received-unit-posting';

type ResultLine = ReceiveResult['lines'][number];

function lineOf(number: number): AcceptedLine {
  return {
    line: {
      id: `line-${number}`,
      lineNumber: number,
      purchaseOrderLineId: `ol-${number}`,
      expectedValue: '10',
      openValue: '10',
      countedValue: '10',
      acceptedValue: '10',
      unit: 'EA',
      toLocationId: 'place-a',
      lotCode: null,
      lotManufactureDate: null,
      lotExpiryDate: null,
    },
    discrepancies: [],
    accepted: '10',
    holdForInspection: false,
  };
}

function unitOf(code: string): ReceivedUnitToPost {
  return {
    code,
    label: `label-${code}`,
    typeKey: 'box',
    quantityValue: '1',
    quantityUnit: 'EA',
    purchaseOrderLineId: 'ol-1',
    pallet: { code: 'PAL-1', typeKey: 'pallet' },
    lotCode: null,
    attributes: [],
  };
}

function resultOf(stockKeyId: string, held: boolean): ResultLine {
  return {
    lineId: `movement-${stockKeyId}`,
    itemId: `item-of-${stockKeyId}`,
    variantId: null,
    toStockKeyId: stockKeyId,
    status: held ? 'quality_hold' : 'available',
    statusReason: held ? 'awaiting_qc' : null,
  };
}

function lotOf(code: string): LotInput {
  return {
    code,
    originPartyId: null,
    originLotCode: null,
    manufactureDate: null,
    expiryDate: null,
    retestDate: null,
    attributes: [],
  };
}

/** One origin per sent quantity: a unit code for a unit, null for a line without units. */
function postOf(
  sent: readonly {
    line: AcceptedLine;
    unit: string | null;
    quantity: string;
    lotCode?: string;
  }[],
): ReceiveLinesToPost {
  return {
    lines: sent.map(({ quantity, lotCode }) => ({
      itemId: 'item',
      ...(lotCode === undefined ? {} : { lot: lotOf(lotCode) }),
      variantId: null,
      quantity: { value: quantity, unit: 'EA' },
      toLocationId: 'place-a',
    })),
    origins: sent.map(({ line, unit }) => ({ line, unit: unit === null ? null : unitOf(unit) })),
  };
}

describe('held lines', () => {
  const first = lineOf(1);
  const second = lineOf(2);

  it('QUA-U6 TC8 groups the held units of a line into one entry with their quantities added exactly', () => {
    const toPost = postOf([
      { line: first, unit: 'U-1', quantity: '0.1' },
      { line: first, unit: 'U-2', quantity: '0.2' },
      { line: first, unit: 'U-3', quantity: '2.5' },
    ]);
    const held = heldLinesOf(
      [resultOf('k1', true), resultOf('k2', true), resultOf('k3', true)],
      toPost,
    );

    expect(held).toHaveLength(1);
    expect(held[0]).toMatchObject({ line: first, stockKeyId: null, quantityValue: '2.8' });
    expect(held[0]?.stockKeys).toEqual([
      { stockKeyId: 'k1', handlingUnitCode: 'U-1', quantity: { value: '0.1', unit: 'EA' } },
      { stockKeyId: 'k2', handlingUnitCode: 'U-2', quantity: { value: '0.2', unit: 'EA' } },
      { stockKeyId: 'k3', handlingUnitCode: 'U-3', quantity: { value: '2.5', unit: 'EA' } },
    ]);
  });

  it('#1643 TC1 gives each held unit the lot it was sent with', () => {
    const toPost = postOf([
      { line: first, unit: 'U-1', quantity: '1', lotCode: 'LOT-A' },
      { line: first, unit: 'U-2', quantity: '2', lotCode: 'LOT-B' },
    ]);
    const held = heldLinesOf([resultOf('k1', true), resultOf('k2', true)], toPost);

    expect(held[0]?.stockKeys.map((key) => key.lotCode)).toEqual(['LOT-A', 'LOT-B']);
  });

  it('QUA-U6 TC8 lists lines in order of first appearance when their units are mixed', () => {
    const toPost = postOf([
      { line: second, unit: 'U-4', quantity: '4' },
      { line: first, unit: 'U-1', quantity: '1' },
      { line: second, unit: 'U-5', quantity: '5' },
    ]);
    const held = heldLinesOf(
      [resultOf('k4', true), resultOf('k1', true), resultOf('k5', true)],
      toPost,
    );

    expect(held.map((entry) => entry.line)).toEqual([second, first]);
    expect(held[0]?.stockKeys.map((key) => key.handlingUnitCode)).toEqual(['U-4', 'U-5']);
    expect(held[0]?.quantityValue).toBe('9');
  });

  it('QUA-U6 TC8 puts the keys of a line in stock key id order, not the order they were sent', () => {
    const toPost = postOf([
      { line: first, unit: 'U-1', quantity: '1' },
      { line: first, unit: 'U-2', quantity: '2' },
    ]);
    const held = heldLinesOf([resultOf('b-key', true), resultOf('a-key', true)], toPost);

    expect(held[0]?.stockKeys.map((key) => key.stockKeyId)).toEqual(['a-key', 'b-key']);
  });

  it('QUA-U6 TC8 covers only the held units when some units of a line are available', () => {
    const toPost = postOf([
      { line: first, unit: 'U-1', quantity: '3' },
      { line: first, unit: 'U-2', quantity: '7' },
    ]);
    const held = heldLinesOf([resultOf('k1', false), resultOf('k2', true)], toPost);

    expect(held[0]?.stockKeys).toEqual([
      { stockKeyId: 'k2', handlingUnitCode: 'U-2', quantity: { value: '7', unit: 'EA' } },
    ]);
    expect(held[0]?.quantityValue).toBe('7');
  });

  it('QUA-U6 TC8 keeps a held line without units on its own stock key with the accepted quantity', () => {
    const toPost = postOf([
      { line: first, unit: null, quantity: '10' },
      { line: second, unit: 'U-9', quantity: '10' },
    ]);
    const held = heldLinesOf([resultOf('k1', true), resultOf('k9', false)], toPost);

    expect(held).toEqual([
      {
        line: first,
        itemId: 'item-of-k1',
        stockKeyId: 'k1',
        stockKeys: [],
        quantityValue: '10',
      },
    ]);
  });

  it('QUA-U6 TC8 skips results with no origin and lines nothing holds', () => {
    const toPost = postOf([{ line: first, unit: 'U-1', quantity: '1' }]);

    expect(heldLinesOf([resultOf('k1', false), resultOf('k2', true)], toPost)).toEqual([]);
    expect(heldLinesOf([], toPost)).toEqual([]);
  });
});
