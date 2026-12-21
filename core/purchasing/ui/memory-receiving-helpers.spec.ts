import { describe, expect, it } from 'vitest';
import type { DiscrepancyDraft } from './discrepancy-form';
import { buildDraftCommand, linesFromExpected } from './receiving-draft';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import { draftLineFromInput } from './memory-receiving-helpers';
import {
  createPurchasingReceivingSample,
  receivingSampleIds,
  receivingSamplePeople,
} from './purchasing-receiving-sample';

const SAVE_COMMAND_ID = '0199b2a0-7c31-7abc-8def-0a0000000a01';
const CONFIRM_COMMAND_ID = '0199b2a0-7c31-7abc-8def-0a0000000a02';
const BUSINESS_DATE = '2026-12-10';

function excessOf(disposition: DiscrepancyDraft['disposition']): DiscrepancyDraft {
  return {
    kind: 'excess',
    quantity: { value: '3.000', unit: 'PCS' },
    reasonCode: 'wrong_item',
    disposition,
    note: null,
    photoFileIds: [],
  };
}

/** Counts 103.000 against 100.000 expected and saves the draft through the in-memory server. */
async function saveCountOf103(discrepancies: DiscrepancyDraft[]) {
  const sample = createPurchasingReceivingSample();
  const orders = new Map([[sample.purchaseOrder.id, sample.purchaseOrder]]);
  const lines = linesFromExpected(sample.expectedReceipt, orders, receivingSampleIds.location).map(
    (line) => ({ ...line, countedValue: '103.000', discrepancies }),
  );
  const command = buildDraftCommand({
    lines,
    expected: sample.expectedReceipt,
    goodsReceiptId: null,
    version: null,
    commandId: SAVE_COMMAND_ID,
    invalidQuantity: 'Enter a valid counted quantity.',
    photoFileIds: [],
  });
  if ('error' in command) throw new Error(command.error);
  const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample });
  const saved = await api.saveGoodsReceiptDraft(command);
  if (!saved.ok) throw new Error(saved.failure.message);
  return { api, sample, receipt: saved.receipt };
}

describe('the in-memory accepted quantity', () => {
  it('#863 TC1 takes an excess marked return off the counted quantity', async () => {
    const { api, receipt } = await saveCountOf103([excessOf('return')]);

    const saved = await api.goodsReceipt(receipt.goodsReceiptId);

    expect(saved?.lines[0]?.countedQuantity.value).toBe('103.000');
    expect(saved?.lines[0]?.acceptedQuantity).toEqual({ value: '100', unit: 'PCS' });
  });

  it('#863 TC2 keeps an excess marked accept in the accepted quantity', async () => {
    const { api, receipt } = await saveCountOf103([excessOf('accept')]);

    const saved = await api.goodsReceipt(receipt.goodsReceiptId);

    expect(saved?.lines[0]?.acceptedQuantity).toEqual({ value: '103.000', unit: 'PCS' });
  });

  it('#863 TC3 takes damaged and wrong-item goods off the counted quantity', async () => {
    const sample = createPurchasingReceivingSample();
    const [expectedLine] = sample.expectedReceipt.lines;
    const [orderLine] = sample.purchaseOrder.lines;
    if (!expectedLine || !orderLine) throw new Error('The sample has no line.');
    const discrepancy = (kind: 'damaged' | 'wrong_item', value: string, id: string) => ({
      kind,
      quantity: { value, unit: 'PCS' },
      reasonCode: 'damage_in_transit',
      disposition: 'accept' as const,
      note: null,
      photoFileIds: [],
      discrepancyId: id,
    });

    const line = draftLineFromInput({
      lineInput: {
        lineId: null,
        purchaseOrderLineId: orderLine.lineId,
        toLocationId: receivingSampleIds.location,
        countedQuantity: { value: '10.000', unit: 'PCS' },
        lot: null,
        units: [],
        discrepancies: [
          discrepancy('damaged', '2.000', '0199b2a0-7c31-7abc-8def-0a0000000b01'),
          discrepancy('wrong_item', '1.500', '0199b2a0-7c31-7abc-8def-0a0000000b02'),
        ],
      },
      index: 0,
      found: { order: sample.purchaseOrder, line: orderLine },
      expected: sample.expectedReceipt,
      nextDiscrepancy: () => 1,
      nextLine: () => 1,
    });

    expect(line.acceptedQuantity).toEqual({ value: '6.5', unit: 'PCS' });
  });

  it('#863 TC4 posts the accepted quantity, not the counted one, to the purchase order', async () => {
    const { api, sample, receipt } = await saveCountOf103([excessOf('return')]);

    const confirmed = await api.confirmGoodsReceipt({
      commandId: CONFIRM_COMMAND_ID,
      businessDate: BUSINESS_DATE,
      goodsReceiptId: receipt.goodsReceiptId,
      expectedVersion: receipt.version,
    });

    expect(confirmed.ok).toBe(true);
    const order = await api.purchaseOrder(sample.purchaseOrder.id);
    expect(order?.lines[0]?.receivedQuantity.value).toBe('100.000');
  });
});
