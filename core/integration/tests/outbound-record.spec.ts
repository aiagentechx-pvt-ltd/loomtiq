import { randomUUID } from 'node:crypto';
import type { StockMovedEvent } from '@loomtiq/contracts';
import type { GoodsReceiptOfEvent } from '../domain/goods-receipt-lines';
import { buildOutboundRecord } from '../domain/outbound-record';
import { OutboundRecordProblem } from '../domain/outbound-record-problem';
import {
  branch,
  item,
  lot,
  owner,
  rack,
  dock,
  outside,
  masters,
  endAt,
  lineOf,
  eventOf,
  receiptLineOf,
  receiptOf,
  type EventLine,
  type ReceiptLine,
} from './event-fixture';

const orderLinkOf = ({ purchaseOrder, purchaseOrderLineId }: ReceiptLine) => ({
  ...purchaseOrder,
  lineId: purchaseOrderLineId,
});

describe('goods receipt record', () => {
  const build = (event: StockMovedEvent, goodsReceipt: GoodsReceiptOfEvent | null) =>
    buildOutboundRecord({ event, flowKey: 'goods_receipt', masters, goodsReceipt });

  it('#492 TC2 names the order line, and leaves out a receipt line that accepted nothing', () => {
    const event = eventOf('receipt', [lineOf({ from: endAt(outside) })]);
    const refused = receiptLineOf({
      lineNumber: 1,
      acceptedQuantity: { value: '0.000000', unit: 'H87' },
    });
    const accepted = receiptLineOf({ lineNumber: 2 });
    const goodsReceipt = receiptOf(event, [refused, accepted]);

    expect(build(event, goodsReceipt)).toEqual({
      kind: 'goods_receipt',
      movementId: event.movementId,
      commandId: event.commandId,
      branch,
      businessDate: '2026-12-21',
      occurredAt: '2026-12-21T09:58:00.000Z',
      reversalOf: null,
      goodsReceipt: { id: goodsReceipt.id, number: 'GRN-00001' },
      supplier: goodsReceipt.supplier,
      lines: [
        {
          lineNumber: 1,
          item,
          variant: null,
          quantity: { value: '5', unit: 'H87' },
          baseQuantity: { value: '5', unit: 'H87' },
          lotCode: null,
          owner: { kind: 'own', party: null },
          toLocation: rack,
          status: 'available',
          purchaseOrder: orderLinkOf(accepted),
        },
      ],
    });
  });

  it('#492 TC2 gives each scanned unit the order line of its receipt line', () => {
    const quantityOf = (value: string) => ({ value, unit: 'H87' });
    const event = eventOf('receipt', [
      lineOf({ lineNumber: 1, quantity: quantityOf('2') }),
      lineOf({ lineNumber: 2, quantity: quantityOf('3') }),
      lineOf({ lineNumber: 3, quantity: quantityOf('7') }),
    ]);
    const inUnits = receiptLineOf({ unitCount: 2 });
    const loose = receiptLineOf({ lineNumber: 2, acceptedQuantity: quantityOf('7.000000') });

    expect(build(event, receiptOf(event, [inUnits, loose]))).toMatchObject({
      lines: [
        { lineNumber: 1, purchaseOrder: orderLinkOf(inUnits) },
        { lineNumber: 2, purchaseOrder: orderLinkOf(inUnits) },
        { lineNumber: 3, purchaseOrder: orderLinkOf(loose) },
      ],
    });
  });

  it('#492 TC2 refuses a receipt that names no goods receipt', () => {
    const event = eventOf('receipt', [lineOf()]);
    expect(() => build(event, null)).toThrow(
      new OutboundRecordProblem('The receipt names no goods receipt.'),
    );
  });

  it('#492 refuses a reversed receipt, whose original was never sent', () => {
    const event = { ...eventOf('reversal', [lineOf()]), reversalOf: randomUUID() };
    expect(() => build(event, null)).toThrow('The receipt names no goods receipt.');
  });

  it('#492 refuses a goods receipt that another movement posted', () => {
    const event = eventOf('receipt', [lineOf()]);
    const receipt = { ...receiptOf(event, [receiptLineOf()]), movementId: randomUUID() };
    expect(() => build(event, receipt)).toThrow(/GRN-00001 was posted by movement/);
  });

  it.each([
    ['another quantity', { quantity: { value: '4', unit: 'H87' } }],
    ['another unit', { quantity: { value: '5', unit: 'KGM' } }],
    ['another item', { itemId: randomUUID() }],
    ['another location', { to: endAt(dock) }],
  ])('#492 refuses a receipt line posted with %s', (_difference, posted) => {
    const event = eventOf('receipt', [lineOf(posted)]);
    expect(() => build(event, receiptOf(event, [receiptLineOf()]))).toThrow(
      /Line 1 of goods receipt GRN-00001 accepted 5\.000000 H87/,
    );
  });

  it('#492 refuses a movement line that is not on the goods receipt', () => {
    const event = eventOf('receipt', [lineOf(), lineOf({ lineNumber: 2 })]);
    expect(() => build(event, receiptOf(event, [receiptLineOf()]))).toThrow(
      'Line 2 of the movement is not on goods receipt GRN-00001.',
    );
  });
});

describe('records of the other flows', () => {
  it('#492 TC3 writes stock from the virtual location as a gain and stock to it as a loss', () => {
    const event = {
      ...eventOf('adjustment', [
        lineOf({ from: endAt(outside), to: endAt(rack) }),
        lineOf({ lineNumber: 2, from: endAt(rack), to: endAt(outside) }),
      ]),
      reasonCode: 'count_difference',
    };
    expect(
      buildOutboundRecord({ event, flowKey: 'adjustment', masters, goodsReceipt: null }),
    ).toMatchObject({
      reasonCode: 'count_difference',
      lines: [
        { direction: 'gain', location: rack },
        { direction: 'loss', location: rack },
      ],
    });
  });

  it('#492 refuses an adjustment between two locations that are both real', () => {
    const event = eventOf('adjustment', [lineOf()]);
    expect(() =>
      buildOutboundRecord({ event, flowKey: 'adjustment', masters, goodsReceipt: null }),
    ).toThrow(/Line 1 is an adjustment from DOCK-01 to RACK-01/);
  });

  it('#492 TC3 keeps both statuses of a status change at its location', () => {
    const event = eventOf('status_change', [
      lineOf({ from: endAt(rack, { status: 'quality_hold' }), to: endAt(rack) }),
    ]);
    expect(
      buildOutboundRecord({ event, flowKey: 'status_change', masters, goodsReceipt: null }),
    ).toMatchObject({
      lines: [{ location: rack, fromStatus: 'quality_hold', toStatus: 'available' }],
    });
  });

  it('#492 writes the job an issue answers, and both locations', () => {
    const sourceDocument = { type: 'job', id: null, code: 'JOB-1' };
    const event = { ...eventOf('issue_production', [lineOf()]), sourceDocument };
    expect(
      buildOutboundRecord({ event, flowKey: 'production_issue', masters, goodsReceipt: null }),
    ).toMatchObject({ sourceDocument, lines: [{ fromLocation: dock, toLocation: rack }] });
  });

  it('#492 writes a reversed transfer as posted, and names what it reverses', () => {
    const reversalOf = randomUUID();
    const reversedLine = lineOf({ from: endAt(rack), to: endAt(dock) });
    const event = { ...eventOf('reversal', [reversedLine]), reversalOf };
    expect(
      buildOutboundRecord({ event, flowKey: 'transfer', masters, goodsReceipt: null }),
    ).toMatchObject({ reversalOf, lines: [{ fromLocation: rack, toLocation: dock }] });
  });

  it('#492 names the lot, and the party that owns the stock', () => {
    const held = { lotId: lot.id, ownerKind: 'consigned', ownerPartyId: owner.id };
    const event = eventOf('transfer', [lineOf({ from: endAt(dock, held), to: endAt(rack, held) })]);
    expect(
      buildOutboundRecord({ event, flowKey: 'transfer', masters, goodsReceipt: null }),
    ).toMatchObject({ lines: [{ lotCode: 'LOT-1', owner: { kind: 'consigned', party: owner } }] });
  });

  const unknownId = randomUUID();
  it.each<[string, Partial<EventLine>]>([
    ['Item', { itemId: unknownId }],
    ['Variant', { variantId: unknownId }],
    ['Location', { from: endAt({ id: unknownId }) }],
    ['Lot', { to: endAt(rack, { lotId: unknownId }) }],
    ['Party', { to: endAt(rack, { ownerPartyId: unknownId }) }],
  ])('#492 names the id of a missing code: %s', (master, unknown) => {
    const event = eventOf('transfer', [lineOf(unknown)]);
    expect(() =>
      buildOutboundRecord({ event, flowKey: 'transfer', masters, goodsReceipt: null }),
    ).toThrow(new OutboundRecordProblem(`${master} ${unknownId} has no code.`));
  });
});
