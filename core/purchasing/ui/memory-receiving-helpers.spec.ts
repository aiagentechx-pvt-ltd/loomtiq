import { describe, expect, it } from 'vitest';
import { discrepancyDispositions, discrepancyKinds } from '@loomtiq/contracts';
import type { DiscrepancyDraft } from './discrepancy-form';
import { buildDraftCommand, linesFromExpected } from './receiving-draft';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import { draftLineFromInput } from './memory-receiving-helpers';
import { claimableShortageValue } from './recorded-discrepancies';
import {
  createPurchasingReceivingSample,
  receivingSampleIds,
  receivingSamplePeople,
} from './purchasing-receiving-sample';

const SAVE_COMMAND_ID = '0199b2a0-7c31-7abc-8def-0a0000000a01';
const CONFIRM_COMMAND_ID = '0199b2a0-7c31-7abc-8def-0a0000000a02';
const OTHER_SAVE_COMMAND_ID = '0199b2a0-7c31-7abc-8def-0a0000000a03';
const OTHER_CONFIRM_COMMAND_ID = '0199b2a0-7c31-7abc-8def-0a0000000a04';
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

/** Counts this much against 100.000 expected and saves the draft through the in-memory server. */
async function saveCountOf(countedValue: string, discrepancies: DiscrepancyDraft[]) {
  const sample = createPurchasingReceivingSample();
  const orders = new Map([[sample.purchaseOrder.id, sample.purchaseOrder]]);
  const lines = linesFromExpected(sample.expectedReceipt, orders, receivingSampleIds.location).map(
    (line) => ({ ...line, countedValue, discrepancies }),
  );
  const command = buildDraftCommand({
    lines,
    expected: sample.expectedReceipt,
    goodsReceiptId: null,
    version: null,
    commandId: SAVE_COMMAND_ID,
    invalidQuantity: 'Enter a valid counted quantity.',
    expiryBeforeManufacture: 'The expiry date is before the manufacture date.',
    photoFileIds: [],
    note: { text: '', error: null },
  });
  if ('error' in command) throw new Error(command.error);
  const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample });
  const saved = await api.saveGoodsReceiptDraft(command);
  if (!saved.ok) throw new Error(saved.failure.message);
  return { api, sample, command, receipt: saved.receipt };
}

/** The command that confirms this saved draft. */
function confirmOf(saved: { goodsReceiptId: string; version: number }, commandId: string) {
  return {
    commandId,
    businessDate: BUSINESS_DATE,
    goodsReceiptId: saved.goodsReceiptId,
    expectedVersion: saved.version,
  };
}

type DiscrepancyKind = (typeof discrepancyKinds)[number];
type Disposition = (typeof discrepancyDispositions)[number];
type Row = [kind: DiscrepancyKind, value: string, disposition: Disposition];

/** The accepted quantity the in-memory server works out for one counted line. */
function acceptedOf(counted: string, rows: Row[]): string {
  const sample = createPurchasingReceivingSample();
  const [orderLine] = sample.purchaseOrder.lines;
  if (!orderLine) throw new Error('The sample has no line.');
  const lineInput = {
    lineId: null,
    purchaseOrderLineId: orderLine.lineId,
    toLocationId: receivingSampleIds.location,
    countedQuantity: { value: counted, unit: 'PCS' },
    lot: null,
    units: [],
    discrepancies: rows.map(([kind, value, disposition], index) => ({
      kind,
      quantity: { value, unit: 'PCS' },
      reasonCode: 'damage_in_transit',
      disposition,
      note: null,
      photoFileIds: [],
      discrepancyId: `0199b2a0-7c31-7abc-8def-0a0000000b${String(index).padStart(2, '0')}`,
    })),
  };
  const line = draftLineFromInput({
    lineInput,
    draftLines: [lineInput],
    index: 0,
    found: { order: sample.purchaseOrder, line: orderLine },
    expected: sample.expectedReceipt,
    nextDiscrepancy: () => 1,
    nextLine: () => 1,
  });
  return line.acceptedQuantity.value;
}

describe('the in-memory accepted quantity', () => {
  it('#863 TC1 takes an excess marked return off the counted quantity', async () => {
    const { api, receipt } = await saveCountOf('103.000', [excessOf('return')]);

    const saved = await api.goodsReceipt(receipt.goodsReceiptId);

    expect(saved?.lines[0]?.countedQuantity.value).toBe('103.000');
    expect(saved?.lines[0]?.acceptedQuantity).toEqual({ value: '100', unit: 'PCS' });
  });

  it('#863 TC2 keeps an excess marked accept in the accepted quantity', async () => {
    const { api, receipt } = await saveCountOf('103.000', [excessOf('accept')]);

    const saved = await api.goodsReceipt(receipt.goodsReceiptId);

    expect(saved?.lines[0]?.acceptedQuantity).toEqual({ value: '103', unit: 'PCS' });
  });

  it('#863 TC3 takes damaged and wrong-item goods off the counted quantity', () => {
    expect(
      acceptedOf('10.000', [
        ['damaged', '2.000', 'accept'],
        ['wrong_item', '1.500', 'accept'],
      ]),
    ).toBe('6.5');
  });

  // The same rows and figures as the server's rule in tests/receipt-rules.spec.ts, so the twin cannot drift.
  it.each<{ name: string; counted: string; rows: Row[]; accepted: string }>([
    { name: 'damaged', counted: '10', rows: [['damaged', '2', 'accept']], accepted: '8' },
    { name: 'wrong item', counted: '10', rows: [['wrong_item', '1.5', 'accept']], accepted: '8.5' },
    { name: 'excess returned', counted: '10', rows: [['excess', '3', 'return']], accepted: '7' },
    { name: 'excess claimed', counted: '10', rows: [['excess', '3', 'claim']], accepted: '7' },
    {
      name: 'short claimed',
      counted: '96.500',
      rows: [['short', '3.500', 'claim']],
      accepted: '96.5',
    },
    {
      name: 'short returned',
      counted: '96.500',
      rows: [['short', '3.500', 'return']],
      accepted: '96.5',
    },
    {
      name: 'short claimed and damaged returned',
      counted: '96.500',
      rows: [
        ['short', '3.500', 'claim'],
        ['damaged', '2', 'return'],
      ],
      accepted: '94.5',
    },
    {
      name: 'short accepted and excess inspected',
      counted: '10',
      rows: [
        ['short', '2', 'accept'],
        ['excess', '1', 'inspect'],
      ],
      accepted: '10',
    },
    {
      name: 'never below zero',
      counted: '1',
      rows: [
        ['damaged', '2', 'accept'],
        ['damaged', '2', 'accept'],
      ],
      accepted: '0',
    },
  ])('#863 extra agrees with the server rule: $name', ({ counted, rows, accepted }) => {
    expect(acceptedOf(counted, rows)).toBe(accepted);
  });

  it('#863 TC4 posts the accepted quantity, not the counted one, to the purchase order', async () => {
    const { api, sample, receipt } = await saveCountOf('103.000', [excessOf('return')]);

    const confirmed = await api.confirmGoodsReceipt(confirmOf(receipt, CONFIRM_COMMAND_ID));

    expect(confirmed.ok).toBe(true);
    const order = await api.purchaseOrder(sample.purchaseOrder.id);
    expect(order?.lines[0]?.receivedQuantity.value).toBe('100.000');
  });

  it.each([
    { record: 'an accepted excess of 3', disposition: 'accept' as const },
    { record: 'a returned excess of 3', disposition: 'return' as const },
  ])('#2347 TC1 TC4 refuses 120 for 100 with $record', async ({ disposition }) => {
    const { api, receipt } = await saveCountOf('120.000', [excessOf(disposition)]);

    const refused = await api.confirmGoodsReceipt(confirmOf(receipt, CONFIRM_COMMAND_ID));

    expect(refused).toMatchObject({
      ok: false,
      failure: { message: expect.stringContaining('for all that is too much: 17 PCS more') },
    });
  });

  it.each([
    { counted: '102.000', possible: '2' },
    { counted: '100.000', possible: '0' },
  ])(
    '#2371 TC4 refuses an excess of 3 when $counted came for 100',
    async ({ counted, possible }) => {
      const { api, receipt } = await saveCountOf(counted, [excessOf('return')]);

      const refused = await api.confirmGoodsReceipt(confirmOf(receipt, CONFIRM_COMMAND_ID));

      expect(refused).toMatchObject({
        ok: false,
        failure: {
          message: `More is on record as excess than there is above what is due, without the damaged and wrong goods: 3 PCS recorded, at most ${possible} PCS possible. Correct the count, or remove the entry: goods sent back for another reason are damaged or wrong.`,
        },
      });
    },
  );

  it('#2386 TC4 confirms 102 for 100 with 2 sent back as excess', async () => {
    const excess = { ...excessOf('return'), quantity: { value: '2', unit: 'PCS' } };
    const { api, receipt } = await saveCountOf('102.000', [excess]);

    expect((await api.confirmGoodsReceipt(confirmOf(receipt, CONFIRM_COMMAND_ID))).ok).toBe(true);
  });

  it('#2386 TC1 TC3 refuses goods that are damaged and on record as excess too', async () => {
    const damaged: DiscrepancyDraft = { ...excessOf('return'), kind: 'damaged' };
    const { api, receipt } = await saveCountOf('103.000', [excessOf('return'), damaged]);

    const refused = await api.confirmGoodsReceipt(confirmOf(receipt, CONFIRM_COMMAND_ID));

    expect(refused).toMatchObject({
      ok: false,
      failure: { message: expect.stringContaining('3 PCS recorded, at most 0 PCS possible') },
    });
  });

  it.each([
    { quantity: '5', answer: 'confirms', isConfirmed: true },
    { quantity: '5.001', answer: 'refuses', isConfirmed: false },
  ])(
    '#2386 TC3 $answer $quantity damaged of 100 for a clerk alone',
    async ({ quantity, isConfirmed }) => {
      const damaged: DiscrepancyDraft = {
        ...excessOf('return'),
        kind: 'damaged',
        quantity: { value: quantity, unit: 'PCS' },
      };
      const { api, receipt } = await saveCountOf('100.000', [damaged]);

      const saved = await api.goodsReceipt(receipt.goodsReceiptId);
      const answer = await api.confirmGoodsReceipt(confirmOf(receipt, CONFIRM_COMMAND_ID));

      expect(saved?.needsApproval).toBe(!isConfirmed);
      expect(answer.ok).toBe(isConfirmed);
    },
  );

  it('#2360 TC1 refuses a lot that claims more goods over its entries than it counted', async () => {
    const damaged: DiscrepancyDraft = { ...excessOf('claim'), kind: 'damaged' };
    const wrong: DiscrepancyDraft = { ...excessOf('claim'), kind: 'wrong_item' };
    const { api, receipt } = await saveCountOf('5.000', [damaged, wrong]);

    const refused = await api.confirmGoodsReceipt(confirmOf(receipt, CONFIRM_COMMAND_ID));

    expect(refused).toMatchObject({
      ok: false,
      failure: { message: expect.stringContaining('6 PCS claimed, 5 PCS counted') },
    });
  });

  it('#2359 TC2 refuses to claim damaged goods once more as short', async () => {
    const damaged: DiscrepancyDraft = { ...excessOf('claim'), kind: 'damaged' };
    const short: DiscrepancyDraft = { ...excessOf('claim'), kind: 'short' };
    const { api, receipt } = await saveCountOf('100.000', [damaged, short]);

    const refused = await api.confirmGoodsReceipt(confirmOf(receipt, CONFIRM_COMMAND_ID));

    expect(refused).toMatchObject({
      ok: false,
      failure: { message: expect.stringContaining('3 PCS claimed, at most 0 PCS possible') },
    });
  });

  it('#2348 TC1 #2355 TC5 refuses a claim for goods that are not missing and says how to go on', async () => {
    const claim: DiscrepancyDraft = { ...excessOf('claim'), kind: 'short' };
    const { api, receipt } = await saveCountOf('100.000', [claim]);

    const refused = await api.confirmGoodsReceipt(confirmOf(receipt, CONFIRM_COMMAND_ID));

    expect(refused).toMatchObject({
      ok: false,
      failure: {
        message: expect.stringMatching(
          /than is missing now: 3 PCS claimed, at most 0 PCS possible.*then claim only what is still missing/,
        ),
      },
    });
  });

  // The same figures as the server's rule in tests/receipt-rules.spec.ts.
  it.each<{ counted: string; rows: Row[]; claimable: string }>([
    { counted: '86', rows: [['excess', '3', 'return']], claimable: '0' },
    { counted: '89', rows: [['excess', '6', 'claim']], claimable: '0' },
    { counted: '86', rows: [['damaged', '6', 'claim']], claimable: '0' },
    { counted: '86', rows: [['wrong_item', '6', 'return']], claimable: '6' },
    {
      counted: '100',
      rows: [
        ['excess', '14', 'claim'],
        ['damaged', '10', 'return'],
      ],
      claimable: '0',
    },
    {
      counted: '89',
      rows: [
        ['excess', '3', 'return'],
        ['damaged', '3', 'return'],
      ],
      claimable: '0',
    },
    { counted: '3', rows: [['damaged', '5', 'return']], claimable: '86' },
  ])(
    '#2364 TC1 TC2 lets $claimable of 86 be claimed as short when $counted came with $rows',
    ({ counted, rows, claimable }) => {
      const discrepancies = rows.map(([kind, value, disposition]) => ({
        kind,
        quantity: { value, unit: 'PCS' },
        disposition,
      }));

      expect(claimableShortageValue('86', { countedValue: counted, discrepancies })).toBe(
        claimable,
      );
    },
  );

  it('#2364 TC5 judges a draft against what is open once another goods receipt was confirmed', async () => {
    const short: DiscrepancyDraft = { ...excessOf('claim'), kind: 'short' };
    const { api, command, receipt } = await saveCountOf('97.000', [short]);
    // The other receipt takes 3 of the 100 open, so the 97 counted here are all that is due.
    const acceptedShortage = {
      ...short,
      quantity: { value: '97.000', unit: 'PCS' },
      disposition: 'accept' as const,
    };
    const other = await api.saveGoodsReceiptDraft({
      ...command,
      commandId: OTHER_SAVE_COMMAND_ID,
      expectedReceiptId: null,
      lines: command.lines.map((line) => ({
        ...line,
        countedQuantity: { value: '3.000', unit: 'PCS' },
        discrepancies: [acceptedShortage],
      })),
    });
    if (!other.ok) throw new Error(other.failure.message);

    const confirmed = await api
      .withActor(receivingSamplePeople.approver.id, true)
      .confirmGoodsReceipt(confirmOf(other.receipt, OTHER_CONFIRM_COMMAND_ID));
    const refused = await api.confirmGoodsReceipt(confirmOf(receipt, CONFIRM_COMMAND_ID));

    expect(confirmed.ok).toBe(true);
    expect(refused).toMatchObject({
      ok: false,
      failure: { message: expect.stringContaining('3 PCS claimed, at most 0 PCS possible') },
    });
  });
});
