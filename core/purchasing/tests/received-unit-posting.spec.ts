import { inventoryCommandLimits, receivedUnitErrors } from '@loomtiq/contracts';
import type { AcceptedLine } from '../application/accepted-lines';
import { receiveLinesOf, type ReceivedUnitToPost } from '../application/received-unit-posting';

const PLACE_A = 'place-a';
const PLACE_B = 'place-b';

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
    attributes: [{ code: 'grade', value: 'A', source: 'supplier' }],
  };
  return unit;
}

function movedTo(entry: AcceptedLine, place: string): AcceptedLine {
  return { ...entry, line: { ...entry.line, toLocationId: place } };
}

function onPallet(unit: ReceivedUnitToPost, code: string): ReceivedUnitToPost {
  return { ...unit, pallet: { ...unit.pallet, code } };
}

const items = new Map([
  ['ol-1', 'item-1'],
  ['ol-2', 'item-2'],
]);

describe('received unit posting', () => {
  it('PUR-FA06 TC3 refuses units that total less than the accepted quantity, naming the line and both figures', () => {
    const lines = [lineOf(1, 'ol-1', '10')];
    const units = [unitOf('P-1', 'ol-1', '4.000000'), unitOf('P-2', 'ol-1', '5')];

    expect(() => receiveLinesOf({ lines, items, units })).toThrowError(
      expect.objectContaining({
        refusalCode: receivedUnitErrors.receivedUnitsDoNotAddUp.code,
        fields: [{ field: 'lines.0.quantity', message: expect.stringContaining('scanned 9') }],
      }),
    );
    expect(() => receiveLinesOf({ lines, items, units })).toThrowError(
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

    expect(() => receiveLinesOf({ lines, items, units })).toThrowError(
      expect.objectContaining({
        fields: [{ field: 'lines.0.quantity', message: expect.stringContaining('scanned 11') }],
      }),
    );
  });

  it('PUR-FA06 TC5 refuses a unit whose order line is on no goods receipt line, naming its label', () => {
    const lines = [lineOf(1, 'ol-1', '10')];
    const units = [unitOf('P-1', 'ol-2', '10')];

    expect(() => receiveLinesOf({ lines, items, units })).toThrowError(
      expect.objectContaining({
        refusalCode: receivedUnitErrors.receivedUnitWithoutLine.code,
        fields: [{ field: 'units', message: expect.stringContaining('label-P-1') }],
      }),
    );
  });

  it('PUR-FA06 TC5 refuses a unit whose order line is on two goods receipt lines', () => {
    const lines = [lineOf(1, 'ol-1', '5'), lineOf(2, 'ol-1', '5')];
    const units = [unitOf('P-1', 'ol-1', '5')];

    expect(() => receiveLinesOf({ lines, items, units })).toThrowError(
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

    expect(() => receiveLinesOf({ lines, items, units })).toThrowError(
      expect.objectContaining({
        refusalCode: receivedUnitErrors.palletAtTwoPlaces.code,
        fields: [{ field: 'units', message: expect.stringContaining('PAL-9') }],
      }),
    );
  });

  it('PUR-FA06 TC1 gives one receive line per unit with its pallet and attributes, and remembers where each came from', () => {
    const lines = [lineOf(1, 'ol-1', '10'), lineOf(2, 'ol-2', '3')];
    const units = [unitOf('P-1', 'ol-1', '4'), unitOf('P-2', 'ol-1', '6.000000')];

    const posting = receiveLinesOf({ lines, items, units });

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
      units: [unitOf('P-1', 'ol-1', '4')],
    });

    expect(posting.lines).toHaveLength(1);
    expect(posting.lines[0]).toMatchObject({ holdForInspection: true });
  });

  it('PUR-FA06 TC10 refuses a unit counted in another unit than its line, naming the package', () => {
    const lines = [lineOf(1, 'ol-1', '10')];
    const units = [{ ...unitOf('P-1', 'ol-1', '10'), quantityUnit: 'KG' }];

    expect(() => receiveLinesOf({ lines, items, units })).toThrowError(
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

    expect(() => receiveLinesOf({ lines, items, units })).toThrowError(
      expect.objectContaining({
        refusalCode: receivedUnitErrors.receivedUnitsLimitReached.code,
        fields: [
          { field: 'units', message: expect.stringContaining(`${limit + 1} receive lines`) },
        ],
      }),
    );
  });
});
