import { inventoryCommandLimits, receivedUnitErrors, trackingErrors } from '@loomtiq/contracts';
import type { AcceptedLine } from '../application/accepted-lines';
import { receiveLinesOf, type ReceivedUnitToPost } from '../application/received-unit-posting';

const PLACE_A = 'place-a';
const PLACE_B = 'place-b';
/** What a receipt says of a lot: its code, and nothing it does not know. */
const LOT_A = {
  code: 'LOT-A',
  originPartyId: null,
  originLotCode: null,
  manufactureDate: null,
  expiryDate: null,
  retestDate: null,
  attributes: [],
};

function lineOf(number: number, orderLineId: string, accepted: string) {
  const entry: AcceptedLine = {
    line: {
      id: `line-${number}`,
      lineNumber: number,
      purchaseOrderLineId: orderLineId,
      expectedValue: accepted,
      openValue: accepted,
      countedValue: accepted,
      acceptedValue: accepted,
      unit: 'EA',
      toLocationId: PLACE_A,
      lotCode: null,
      lotManufactureDate: null,
      lotExpiryDate: null,
    },
    discrepancies: [],
    accepted,
    holdForInspection: false,
  };
  return entry;
}

function unitOf(code: string, orderLineId: string, quantityValue: string) {
  const unit: ReceivedUnitToPost = {
    code,
    label: `label-${code}`,
    typeKey: 'box',
    quantityValue,
    quantityUnit: 'EA',
    purchaseOrderLineId: orderLineId,
    pallet: { code: 'PAL-1', typeKey: 'pallet' },
    lotCode: null,
    attributes: [{ code: 'grade', value: 'A', source: 'supplier' }],
  };
  return unit;
}

function movedTo(entry: AcceptedLine, place: string): AcceptedLine {
  return { ...entry, line: { ...entry.line, toLocationId: place } };
}

function withLot(entry: AcceptedLine, lotCode: string): AcceptedLine {
  return { ...entry, line: { ...entry.line, lotCode } };
}

function withDatedLot(entry: AcceptedLine): AcceptedLine {
  const line = {
    ...entry.line,
    lotCode: 'LOT-A',
    lotManufactureDate: '2026-12-20',
    lotExpiryDate: '2028-12-20',
  };
  return { ...entry, line };
}

function onPallet(unit: ReceivedUnitToPost, code: string): ReceivedUnitToPost {
  return { ...unit, pallet: { ...unit.pallet, code } };
}

const items = new Map([
  ['ol-1', 'item-1'],
  ['ol-2', 'item-2'],
]);

const trackedByLot = new Map([
  ['item-1', false],
  ['item-2', false],
]);
const itemOneByLot = new Map([...trackedByLot, ['item-1', true]]);

describe('received unit posting', () => {
  it('PUR-FA06 TC3 refuses units that total less than the accepted quantity, naming the line and both figures', () => {
    const lines = [lineOf(1, 'ol-1', '10')];
    const units = [unitOf('P-1', 'ol-1', '4.000000'), unitOf('P-2', 'ol-1', '5')];

    expect(() => receiveLinesOf({ lines, items, trackedByLot, units })).toThrowError(
      expect.objectContaining({
        refusalCode: receivedUnitErrors.receivedUnitsDoNotAddUp.code,
        fields: [{ field: 'lines.0.quantity', message: expect.stringContaining('scanned 9') }],
      }),
    );
    expect(() => receiveLinesOf({ lines, items, trackedByLot, units })).toThrowError(
      expect.objectContaining({
        fields: [
          { field: 'lines.0.quantity', message: expect.stringMatching(/line 1.*accepted 10/) },
        ],
      }),
    );
  });

  it('PUR-FA06 TC3 refuses units that total more than the accepted quantity', () => {
    const lines = [lineOf(1, 'ol-1', '10')];
    const units = [unitOf('P-1', 'ol-1', '6'), unitOf('P-2', 'ol-1', '5')];

    expect(() => receiveLinesOf({ lines, items, trackedByLot, units })).toThrowError(
      expect.objectContaining({
        fields: [{ field: 'lines.0.quantity', message: expect.stringContaining('scanned 11') }],
      }),
    );
  });

  it('PUR-FA06 TC5 refuses a unit whose order line is on no goods receipt line, naming its label', () => {
    const lines = [lineOf(1, 'ol-1', '10')];
    const units = [unitOf('P-1', 'ol-2', '10')];

    expect(() => receiveLinesOf({ lines, items, trackedByLot, units })).toThrowError(
      expect.objectContaining({
        refusalCode: receivedUnitErrors.receivedUnitWithoutLine.code,
        fields: [{ field: 'units', message: expect.stringContaining('label-P-1') }],
      }),
    );
  });

  it('PUR-FA06 TC5 refuses a unit whose order line is on two goods receipt lines', () => {
    const lines = [lineOf(1, 'ol-1', '5'), lineOf(2, 'ol-1', '5')];
    const units = [unitOf('P-1', 'ol-1', '5')];

    expect(() => receiveLinesOf({ lines, items, trackedByLot, units })).toThrowError(
      expect.objectContaining({
        refusalCode: receivedUnitErrors.receivedUnitLineAmbiguous.code,
        fields: [{ field: 'units', message: expect.stringContaining('lines 1, 2') }],
      }),
    );
  });

  it('PUR-FA06 TC6 refuses one pallet whose units go to lines with two places, naming the pallet', () => {
    const lines = [lineOf(1, 'ol-1', '5'), movedTo(lineOf(2, 'ol-2', '5'), PLACE_B)];
    const units = [
      onPallet(unitOf('P-1', 'ol-1', '5'), 'PAL-9'),
      onPallet(unitOf('P-2', 'ol-2', '5'), 'PAL-9'),
    ];

    expect(() => receiveLinesOf({ lines, items, trackedByLot, units })).toThrowError(
      expect.objectContaining({
        refusalCode: receivedUnitErrors.palletAtTwoPlaces.code,
        fields: [{ field: 'units', message: expect.stringContaining('PAL-9') }],
      }),
    );
  });

  it('PUR-FA06 TC1 gives one receive line per unit with its pallet and attributes, and remembers where each came from', () => {
    const lines = [lineOf(1, 'ol-1', '10'), lineOf(2, 'ol-2', '3')];
    const units = [unitOf('P-1', 'ol-1', '4'), unitOf('P-2', 'ol-1', '6.000000')];

    const posting = receiveLinesOf({ lines, items, trackedByLot, units });

    expect(posting.lines).toEqual([
      expect.objectContaining({
        itemId: 'item-1',
        quantity: { value: '4', unit: 'EA' },
        toLocationId: PLACE_A,
        handlingUnit: {
          code: 'P-1',
          typeKey: 'box',
          parent: { code: 'PAL-1', typeKey: 'pallet' },
          attributes: [{ code: 'grade', value: 'A', source: 'supplier' }],
        },
      }),
      expect.objectContaining({ quantity: { value: '6', unit: 'EA' } }),
      {
        itemId: 'item-2',
        variantId: null,
        quantity: { value: '3', unit: 'EA' },
        toLocationId: PLACE_A,
      },
    ]);
    expect(
      posting.origins.map(({ line, unit }) => [line.line.lineNumber, unit?.code ?? null]),
    ).toEqual([
      [1, 'P-1'],
      [1, 'P-2'],
      [2, null],
    ]);
  });

  it('PUR-FA06 TC2 copies the hold of a line to its unit lines and skips a line that accepted nothing', () => {
    const held = { ...lineOf(1, 'ol-1', '4'), holdForInspection: true };
    const nothing = lineOf(2, 'ol-2', '0');

    const posting = receiveLinesOf({
      lines: [held, nothing],
      items,
      trackedByLot,
      units: [unitOf('P-1', 'ol-1', '4')],
    });

    expect(posting.lines).toHaveLength(1);
    expect(posting.lines[0]).toMatchObject({ holdForInspection: true });
  });

  it('PUR-FA06 TC10 refuses a unit counted in another unit than its line, naming the package', () => {
    const lines = [lineOf(1, 'ol-1', '10')];
    const units = [{ ...unitOf('P-1', 'ol-1', '10'), quantityUnit: 'KG' }];

    expect(() => receiveLinesOf({ lines, items, trackedByLot, units })).toThrowError(
      expect.objectContaining({
        fields: [{ field: 'units', message: expect.stringMatching(/label-P-1.*KG.*line 1.*EA/) }],
      }),
    );
  });

  it('PUR-FA06 TC11 refuses more receive lines than one receive command takes, before anything is posted', () => {
    const limit = inventoryCommandLimits.linesMax;
    const lines = [lineOf(1, 'ol-1', String(limit + 1)), lineOf(2, 'ol-2', '1')];
    const units = Array.from({ length: limit }, (_, index) =>
      unitOf(`P-${index}`, 'ol-1', index === 0 ? '2' : '1'),
    );

    expect(() => receiveLinesOf({ lines, items, trackedByLot, units })).toThrowError(
      expect.objectContaining({
        refusalCode: receivedUnitErrors.receivedUnitsLimitReached.code,
        fields: [
          { field: 'units', message: expect.stringContaining(`${limit + 1} receive lines`) },
        ],
      }),
    );
  });

  it('#1407 TC1 puts the lot of the line on the receive line of an item tracked by lot', () => {
    const { lines } = receiveLinesOf({
      lines: [withLot(lineOf(1, 'ol-1', '10'), 'LOT-A')],
      items,
      trackedByLot: itemOneByLot,
      units: [],
    });

    expect(lines).toEqual([expect.objectContaining({ itemId: 'item-1', lot: LOT_A })]);
  });

  it('#1407 TC2 sends no lot for an item not tracked by lot, whether or not its line has one', () => {
    const { lines } = receiveLinesOf({
      lines: [withLot(lineOf(1, 'ol-1', '10'), 'LOT-A'), lineOf(2, 'ol-2', '3')],
      items,
      trackedByLot,
      units: [unitOf('P-1', 'ol-1', '10')],
    });

    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line).not.toHaveProperty('lot');
    }
  });

  it('#1407 TC3 refuses a line with no lot of an item tracked by lot, naming the line and not the receive line', () => {
    const unitsOfFirstLine = [unitOf('P-1', 'ol-2', '1'), unitOf('P-2', 'ol-2', '2')];

    expect(() =>
      receiveLinesOf({
        lines: [lineOf(1, 'ol-2', '3'), lineOf(2, 'ol-1', '10')],
        items,
        trackedByLot: itemOneByLot,
        units: unitsOfFirstLine,
      }),
    ).toThrowError(
      expect.objectContaining({
        refusalCode: trackingErrors.lotRequired.code,
        fields: [{ field: 'lines.1.lot', message: expect.stringContaining('line 2') }],
      }),
    );
  });

  it('#1407 TC3 asks for no lot on a line that accepted nothing', () => {
    const { lines } = receiveLinesOf({
      lines: [lineOf(1, 'ol-1', '0')],
      items,
      trackedByLot: itemOneByLot,
      units: [],
    });

    expect(lines).toEqual([]);
  });

  it('#1407 TC4 puts the lot of the line on every unit of an item tracked by lot', () => {
    const { lines } = receiveLinesOf({
      lines: [withLot(lineOf(1, 'ol-1', '10'), 'LOT-A')],
      items,
      trackedByLot: itemOneByLot,
      units: [unitOf('P-1', 'ol-1', '4'), unitOf('P-2', 'ol-1', '6')],
    });

    expect(lines.map(({ handlingUnit, lot }) => [handlingUnit?.code, lot])).toEqual([
      ['P-1', LOT_A],
      ['P-2', LOT_A],
    ]);
  });

  it('#1416 TC1 puts the lot of its package on a unit of an item tracked by lot, before the lot of the line', () => {
    const { lines } = receiveLinesOf({
      lines: [withLot(lineOf(1, 'ol-1', '10'), 'LOT-A')],
      items,
      trackedByLot: itemOneByLot,
      units: [
        { ...unitOf('P-1', 'ol-1', '4'), lotCode: 'L-7' },
        { ...unitOf('P-2', 'ol-1', '6'), lotCode: 'L-9' },
      ],
    });

    expect(lines.map(({ lot }) => lot?.code)).toEqual(['L-7', 'L-9']);
  });

  it('#1416 TC3 puts the lot of the line on a unit whose package has none', () => {
    const { lines } = receiveLinesOf({
      lines: [withLot(lineOf(1, 'ol-1', '10'), 'L-8')],
      items,
      trackedByLot: itemOneByLot,
      units: [unitOf('P-1', 'ol-1', '4'), { ...unitOf('P-2', 'ol-1', '6'), lotCode: 'L-7' }],
    });

    expect(lines.map(({ lot }) => lot?.code)).toEqual(['L-8', 'L-7']);
  });

  it('#1554 TC6 gives a unit the dates of the line when it has the lot of the line, and no dates when its package names another lot', () => {
    const { lines } = receiveLinesOf({
      lines: [withDatedLot(lineOf(1, 'ol-1', '10'))],
      items,
      trackedByLot: itemOneByLot,
      units: [
        { ...unitOf('P-1', 'ol-1', '3'), lotCode: 'LOT-A' },
        { ...unitOf('P-2', 'ol-1', '3'), lotCode: 'L-7' },
        unitOf('P-3', 'ol-1', '4'),
      ],
    });

    expect(lines.map(({ lot }) => [lot?.code, lot?.manufactureDate, lot?.expiryDate])).toEqual([
      ['LOT-A', '2026-12-20', '2028-12-20'],
      ['L-7', null, null],
      ['LOT-A', '2026-12-20', '2028-12-20'],
    ]);
  });

  it('#1554 TC6 gives every line of one lot the dates that any of the lines states', () => {
    const dated = withDatedLot(lineOf(3, 'ol-3', '5'));
    const { lines } = receiveLinesOf({
      lines: [
        withLot(lineOf(1, 'ol-1', '10'), 'L-8'),
        withLot(lineOf(2, 'ol-4', '2'), 'LOT-A'),
        dated,
      ],
      items: new Map([...items, ['ol-3', 'item-1'], ['ol-4', 'item-1']]),
      trackedByLot: itemOneByLot,
      units: [{ ...unitOf('P-1', 'ol-1', '10'), lotCode: 'LOT-A' }],
    });

    expect(lines.map(({ lot }) => lot?.expiryDate)).toEqual([
      '2028-12-20',
      '2028-12-20',
      '2028-12-20',
    ]);
  });

  it('#1554 TC4 confirms the short life of every unit of the lines a person accepted, and of no other line', () => {
    const { lines } = receiveLinesOf({
      lines: [withDatedLot(lineOf(1, 'ol-1', '10')), withDatedLot(lineOf(2, 'ol-3', '5'))],
      items: new Map([...items, ['ol-3', 'item-1']]),
      trackedByLot: itemOneByLot,
      units: [unitOf('P-1', 'ol-1', '4'), unitOf('P-2', 'ol-1', '6')],
      shortLifeConfirmedLineIds: new Set(['line-1']),
    });

    expect(lines.map(({ shortLifeConfirmed }) => shortLifeConfirmed)).toEqual([
      true,
      true,
      undefined,
    ]);
  });
});
