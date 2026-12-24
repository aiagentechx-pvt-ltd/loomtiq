import { inventoryEventNames } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { movementEventsOf, type StoredMovementLine } from '../application/movement-events';
import type { NewMovement } from '../infra/ledger-repository';
import type { StockKeyRecord } from '../infra/stock-key-repository';

const branchId = uuidv7();
const itemId = uuidv7();
const [rackA, rackB] = [uuidv7(), uuidv7()];

const sampleMovement: NewMovement = {
  id: uuidv7(),
  branchId,
  movementType: 'reversal',
  commandId: uuidv7(),
  businessDate: '2026-12-02',
  postedAt: new Date('2026-12-02T09:00:00.000Z'),
  postedByName: 'Sample Clerk',
  sourceDocumentType: null,
  sourceDocumentId: null,
  sourceDocumentCode: null,
  reasonCode: 'correction',
  note: null,
  dispositionId: null,
  reversalOf: null,
};

function sampleKey(locationId: string, status: string): StockKeyRecord {
  return {
    id: uuidv7(),
    branchId,
    itemId,
    variantId: null,
    locationId,
    lotId: null,
    serialId: null,
    handlingUnitId: null,
    segmentId: null,
    status,
    statusReason: null,
    ownerKind: 'own',
    ownerPartyId: null,
    version: 1,
    createdAt: new Date(),
    createdBy: uuidv7(),
    updatedAt: new Date(),
    updatedBy: uuidv7(),
  };
}

function sampleLine(input: {
  lineNumber: number;
  from: StockKeyRecord;
  to: StockKeyRecord;
  unit?: string;
}): StoredMovementLine {
  const quantity = { value: '1', unit: input.unit ?? 'KGM' };
  return {
    lineId: uuidv7(),
    lineNumber: input.lineNumber,
    entry: {
      quantity,
      base: { baseQuantity: quantity, tier: 'same', factor: '1' },
      fromStockKeyId: input.from.id,
      toStockKeyId: input.to.id,
    },
  };
}

const onRackA = sampleKey(rackA, 'available');
const blockedOnRackA = sampleKey(rackA, 'blocked');
const onRackB = sampleKey(rackB, 'available');
const blockedOnRackB = sampleKey(rackB, 'blocked');
const keys = new Map(
  [onRackA, blockedOnRackA, onRackB, blockedOnRackB].map((key) => [key.id, key]),
);

describe('events of a movement', () => {
  it('#490 INT-T06 TC3 status_changed carries only the lines that change status in place', () => {
    const lines = [
      sampleLine({ lineNumber: 1, from: onRackA, to: onRackB }),
      sampleLine({ lineNumber: 2, from: onRackA, to: blockedOnRackA }),
      sampleLine({ lineNumber: 3, from: onRackA, to: blockedOnRackB }),
    ];

    const [stockMoved, statusChanged, ...others] = movementEventsOf(sampleMovement, lines, keys);

    expect(others).toEqual([]);
    expect(stockMoved).toMatchObject({
      eventName: inventoryEventNames.stockMoved,
      payload: { lines: [{ lineNumber: 1 }, { lineNumber: 2 }, { lineNumber: 3 }] },
    });
    expect(statusChanged).toMatchObject({
      eventName: inventoryEventNames.statusChanged,
      payload: { lines: [{ lineId: lines[1]?.lineId, lineNumber: 2 }] },
    });
  });

  it('#490 INT-T06 TC1 gives the variant and every dimension of both stock keys', () => {
    const variantId = uuidv7();
    const everyDimension = () => ({
      statusReason: 'awaiting_qc',
      ownerKind: 'vendor_consigned',
      ownerPartyId: uuidv7(),
      segmentId: uuidv7(),
      lotId: uuidv7(),
      serialId: uuidv7(),
      handlingUnitId: uuidv7(),
    });
    const [fromDimensions, toDimensions] = [everyDimension(), everyDimension()];
    const from = { ...sampleKey(rackA, 'quality_hold'), variantId, ...fromDimensions };
    const to = { ...sampleKey(rackB, 'blocked'), variantId, ...toDimensions };
    const line = sampleLine({ lineNumber: 1, from, to });

    const [stockMoved] = movementEventsOf(
      sampleMovement,
      [line],
      new Map([from, to].map((key) => [key.id, key])),
    );

    expect(stockMoved?.payload).toMatchObject({
      lines: [
        {
          itemId,
          variantId,
          from: {
            stockKeyId: from.id,
            locationId: rackA,
            status: 'quality_hold',
            ...fromDimensions,
          },
          to: { stockKeyId: to.id, locationId: rackB, status: 'blocked', ...toDimensions },
        },
      ],
    });
  });

  it('#490 INT-T06 TC1 refuses a movement that does not fit the event', () => {
    const line = sampleLine({ lineNumber: 1, from: onRackA, to: onRackB, unit: 'kg%' });

    expect(() => movementEventsOf(sampleMovement, [line], keys)).toThrow(
      `Movement ${sampleMovement.id} does not fit the event inventory.stock_moved.v1 at lines.0.quantity.unit, lines.0.baseQuantity.unit.`,
    );
  });

  it('#490 INT-T06 TC1 refuses a line whose stock key was not read', () => {
    const line = sampleLine({ lineNumber: 1, from: onRackA, to: onRackB });

    expect(() => movementEventsOf(sampleMovement, [line], new Map())).toThrow(onRackA.id);
  });
});
