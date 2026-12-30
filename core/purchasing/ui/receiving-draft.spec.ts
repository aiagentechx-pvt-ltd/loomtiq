import { describe, expect, it } from 'vitest';
import type { GoodsReceiptDetail } from '@loomtiq/contracts';
import {
  applyDraft,
  buildDraftCommand,
  hasUnsavedChanges,
  linesFromExpected,
  progressPercent,
  startingLines,
} from './receiving-draft';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import {
  createPartReceivedSample,
  createPurchasingReceivingSample,
  receivingSampleIds,
  receivingSamplePeople,
  type PurchasingReceivingSample,
} from './purchasing-receiving-sample';
import type { DiscrepancyDraft } from './discrepancy-form';
import type { ReceivingLineState } from './receiving-line';
import { quantityDifference } from './receiving-tolerance';

describe('receiving line figures', () => {
  it('RCV-U6 TC3 gives 3.500 PCS for 96.500 counted of 100.000 expected', () => {
    expect(quantityDifference({ value: '100.000', unit: 'PCS' }, '96.500')).toEqual({
      value: '3.500',
      unit: 'PCS',
    });
  });

  it('RCV-U6 TC4 caps progress at 100 and counts a bad count as none', () => {
    expect(progressPercent('100.000', '35.000')).toBe(35);
    expect(progressPercent('100.000', '120.000')).toBe(100);
    expect(progressPercent('100.000', 'abc')).toBe(0);
    expect(progressPercent('100.000', '')).toBe(0);
  });

  it('RCV-U6 TC1 carries the purchase order number, line number and variant onto the line', () => {
    const sample = createPurchasingReceivingSample();
    const [expectedLine] = sample.expectedReceipt.lines;
    if (!expectedLine) throw new Error('The sample has no expected receipt line.');
    expectedLine.variant = { id: 'variant-1', code: 'NAVY', label: 'Navy' };
    const orders = new Map([[sample.purchaseOrder.id, sample.purchaseOrder]]);

    const [line] = linesFromExpected(sample.expectedReceipt, orders, 'location-1');

    expect(line).toMatchObject({
      purchaseOrderNumber: 'PO-0001',
      lineNumber: 1,
      variantLabel: 'Navy',
    });
  });

  it('RCV-U6 TC5 refuses a count that is not a quantity', () => {
    const sample = createPurchasingReceivingSample();
    const orders = new Map([[sample.purchaseOrder.id, sample.purchaseOrder]]);
    const lines = linesFromExpected(sample.expectedReceipt, orders, 'location-1').map((line) => ({
      ...line,
      countedValue: 'abc',
    }));

    const command = buildDraftCommand({
      lines,
      expected: sample.expectedReceipt,
      goodsReceiptId: null,
      version: null,
      commandId: '0199b2a0-7c31-7abc-8def-0a0000000001',
      invalidQuantity: 'Enter a valid counted quantity.',
      expiryBeforeManufacture: 'The expiry date is before the manufacture date.',
      note: { text: '', error: null },
      photoFileIds: [],
    });

    expect(command).toEqual({ error: 'Enter a valid counted quantity.' });
  });
});

const firstPhoto = '0199b2a0-7c31-7abc-8def-0000000000a1';
const secondPhoto = '0199b2a0-7c31-7abc-8def-0000000000a2';
const discrepancy: DiscrepancyDraft = {
  kind: 'excess',
  quantity: { value: '2.000', unit: 'PCS' },
  reasonCode: 'wrong_item',
  disposition: 'accept',
  note: null,
  photoFileIds: [],
};

/** The in-memory server, and a draft of the sample delivery with two receipt photos to save there. */
function savableDraft(discrepancies: DiscrepancyDraft[] = []) {
  const sample = createPurchasingReceivingSample();
  const orders = new Map([[sample.purchaseOrder.id, sample.purchaseOrder]]);
  const lines = linesFromExpected(sample.expectedReceipt, orders, receivingSampleIds.location);
  const command = buildDraftCommand({
    lines: lines.map((line) => ({ ...line, discrepancies })),
    expected: sample.expectedReceipt,
    goodsReceiptId: null,
    version: null,
    commandId: '0199b2a0-7c31-7abc-8def-0a0000000002',
    invalidQuantity: 'Enter a valid counted quantity.',
    expiryBeforeManufacture: 'The expiry date is before the manufacture date.',
    photoFileIds: [firstPhoto, secondPhoto],
    note: { text: '', error: null },
  });
  if ('error' in command) throw new Error(command.error);
  const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample });
  return { api, command, lines };
}

/** The draft saved through the in-memory server, and the lines as the screen holds them. */
async function savedScreen(discrepancies: DiscrepancyDraft[] = []): Promise<{
  saved: GoodsReceiptDetail;
  lines: ReceivingLineState[];
}> {
  const { api, command, lines } = savableDraft(discrepancies);
  const result = await api.saveGoodsReceiptDraft(command);
  if (!result.ok) throw new Error(result.failure.message);
  const saved = await api.goodsReceipt(result.receipt.goodsReceiptId);
  if (!saved) throw new Error('The saved draft was not found.');
  const [line] = applyDraft(lines, saved);
  if (!line) throw new Error('The sample has no line.');
  return { saved, lines: [line] };
}

function changeFirstLine(
  lines: ReceivingLineState[],
  change: Partial<ReceivingLineState>,
): ReceivingLineState[] {
  return lines.map((line, index) => (index === 0 ? { ...line, ...change } : line));
}

describe('a draft for the next part', () => {
  const linesOf = (sample: PurchasingReceivingSample, draft: GoodsReceiptDetail | null) => {
    const orders = new Map([[sample.purchaseOrder.id, sample.purchaseOrder]]);
    const opened = { expected: sample.expectedReceipt, orders, draft, openClaims: [] };
    return startingLines(opened, receivingSampleIds.location);
  };

  it('#2113 TC5 keeps the quantity an open draft was saved with', async () => {
    const { saved } = await savedScreen();

    expect(linesOf(createPartReceivedSample(), saved)).toMatchObject([{ countedValue: '100.000' }]);
  });

  it('#2295 TC4 says of a saved line what the read says, which knows the other lots too', async () => {
    const { saved, lines } = await savedScreen();
    const [savedLine] = saved.lines;
    if (!savedLine) throw new Error('The saved draft has no line.');
    savedLine.toleranceCheck.result = 'over';
    savedLine.needsApproval = true;

    expect(applyDraft(lines, saved)).toMatchObject([
      { toleranceResult: 'over', needsApproval: true },
    ]);
  });

  it('#2304 TC5 gives an order line with one lot one row, without a lot position', async () => {
    const { saved } = await savedScreen();

    expect(linesOf(createPurchasingReceivingSample(), saved)).toMatchObject([
      { lotPosition: null, lineId: saved.lines[0]?.lineId },
    ]);
  });

  it('#2113 TC5 keeps a saved line that expects nothing more', async () => {
    const { saved } = await savedScreen();
    const sample = createPartReceivedSample();
    for (const line of sample.expectedReceipt.lines) {
      line.progress = { declared: line.quantity, stillExpected: { value: '0', unit: 'PCS' } };
    }

    expect(linesOf(sample, saved)).toMatchObject([{ countedValue: '100.000' }]);
    expect(linesOf(sample, null)).toEqual([]);
  });

  it('#2113 TC11 sends the counted quantity and no declared quantity', () => {
    const command = buildDraftCommand({
      lines: changeFirstLine(linesOf(createPartReceivedSample(), null), { countedValue: '3' }),
      expected: createPartReceivedSample().expectedReceipt,
      goodsReceiptId: null,
      version: null,
      commandId: '0199b2a0-7c31-7abc-8def-0a0000000004',
      invalidQuantity: 'Enter a valid counted quantity.',
      expiryBeforeManufacture: 'The expiry date is before the manufacture date.',
      photoFileIds: [],
      note: { text: '', error: null },
    });

    if ('error' in command) throw new Error(command.error);
    expect(command.lines).toEqual([
      {
        lineId: null,
        purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
        toLocationId: receivingSampleIds.location,
        countedQuantity: { value: '3', unit: 'PCS' },
        lot: { code: 'LOT-SUP-1', attributes: [], manufactureDate: null, expiryDate: null },
        units: [],
        discrepancies: [],
        replacesClaims: [],
      },
    ]);
  });
});

describe('a draft line that the expected receipt does not name', () => {
  const extraOrderLineId = '0199b2a0-7c31-7abc-8def-0000000000b1';
  const extraLineId = '0199b2a0-7c31-7abc-8def-0000000000b2';

  /** The saved draft with a second line, of an order line that the delivery does not declare. */
  async function openedWithExtraLine() {
    const { saved } = await savedScreen();
    const [savedLine] = saved.lines;
    const { expectedReceipt: expected, purchaseOrder } = createPurchasingReceivingSample();
    const [orderLine] = purchaseOrder.lines;
    if (!savedLine || !orderLine) throw new Error('The sample has no line.');
    purchaseOrder.lines.push({ ...orderLine, lineId: extraOrderLineId, lineNumber: 2 });
    const openQuantity = { value: '40', unit: 'PCS' };
    saved.lines.push({
      ...savedLine,
      lineId: extraLineId,
      lineNumber: 2,
      purchaseOrderLineId: extraOrderLineId,
      expectedQuantity: openQuantity,
      countedQuantity: { value: '30', unit: 'PCS' },
      lot: { code: 'LOT-X', attributes: [], manufactureDate: '2026-11-01', expiryDate: null },
      toleranceCheck: { ...savedLine.toleranceCheck, openQuantity, result: 'under' },
      needsApproval: true,
    });
    const orders = new Map([[purchaseOrder.id, purchaseOrder]]);
    const lines = startingLines(
      { expected, orders, draft: saved, openClaims: [] },
      receivingSampleIds.location,
    );
    return { saved, lines, expected };
  }

  it('#2306 TC1 has its own row after the others, compared with the open quantity', async () => {
    const { lines } = await openedWithExtraLine();

    expect(lines).toMatchObject([
      { purchaseOrderLineId: receivingSampleIds.purchaseOrderLine, onExpectedReceipt: true },
      {
        purchaseOrderLineId: extraOrderLineId,
        onExpectedReceipt: false,
        lineNumber: 2,
        expectedQuantity: { value: '40', unit: 'PCS' },
        countedValue: '30',
        toleranceResult: 'under',
      },
    ]);
  });

  it('#2306 TC1 TC4 compares every line with what the read says is expected now', async () => {
    const { saved, lines } = await openedWithExtraLine();
    const nothing = { value: '0', unit: 'PCS' };
    const readAgain = {
      ...saved,
      lines: saved.lines.map((line) => ({ ...line, expectedQuantity: nothing })),
    };

    expect(applyDraft(lines, readAgain)).toMatchObject([
      { expectedQuantity: nothing },
      { expectedQuantity: nothing },
    ]);
  });

  it('#2306 TC2 is sent with its own id and lot when another line is changed', async () => {
    const { saved, lines, expected } = await openedWithExtraLine();

    const command = buildDraftCommand({
      lines: changeFirstLine(lines, { countedValue: '99' }),
      expected,
      goodsReceiptId: saved.id,
      version: saved.version,
      commandId: '0199b2a0-7c31-7abc-8def-0a0000000005',
      invalidQuantity: 'Enter a valid counted quantity.',
      expiryBeforeManufacture: 'The expiry date is before the manufacture date.',
      photoFileIds: [],
      note: { text: '', error: null },
    });

    expect(command).toMatchObject({
      lines: [
        { countedQuantity: { value: '99', unit: 'PCS' } },
        {
          lineId: extraLineId,
          purchaseOrderLineId: extraOrderLineId,
          countedQuantity: { value: '30', unit: 'PCS' },
          lot: { code: 'LOT-X', manufactureDate: '2026-11-01' },
        },
      ],
    });
  });

  it('#2306 TC2 is no unsaved change', async () => {
    const { saved, lines } = await openedWithExtraLine();
    const { photoFileIds } = saved;

    expect(hasUnsavedChanges({ lines, photoFileIds, noteText: '', saved })).toBe(false);
  });

  it('#2306 TC2 keeps the dates of its second lot when the first has none', async () => {
    const { saved, lines } = await openedWithExtraLine();
    const [declared, dated] = saved.lines;
    if (!declared || !dated) throw new Error('The draft has no second line.');
    const undated = { code: 'LOT-W', attributes: [], manufactureDate: null, expiryDate: null };
    saved.lines = [declared, { ...dated, lot: undated }, dated];

    expect(applyDraft(lines.slice(0, 1), saved)).toMatchObject([
      {},
      { lotCode: 'LOT-W', trackedByLot: true },
      { lotCode: 'LOT-X', trackedByLot: true, manufactureDate: '2026-11-01' },
    ]);
  });

  it('#2306 TC2 gets its row when a later read of the draft names it', async () => {
    const { saved, lines } = await openedWithExtraLine();

    expect(applyDraft(lines.slice(0, 1), saved)).toMatchObject([{}, { lineId: extraLineId }]);
  });
});

describe('unsaved changes on the receiving screen', () => {
  it('#1744 TC1 sees a note that differs from the stored one, but not the space around it', async () => {
    const { saved, lines } = await savedScreen();
    const noted = { ...saved, note: 'Wet cartons.' };
    const unsavedWith = (noteText: string) =>
      hasUnsavedChanges({ lines, photoFileIds: saved.photoFileIds, noteText, saved: noted });

    expect(unsavedWith(' Wet cartons. ')).toBe(false);
    expect(unsavedWith('Dry cartons.')).toBe(true);
    expect(unsavedWith('')).toBe(true);
  });

  it('#864 sees no change in lines straight from the saved draft, whatever the photo order', async () => {
    const { saved, lines } = await savedScreen();

    expect(
      hasUnsavedChanges({ noteText: '', lines, photoFileIds: [firstPhoto, secondPhoto], saved }),
    ).toBe(false);
    expect(
      hasUnsavedChanges({ noteText: '', lines, photoFileIds: [secondPhoto, firstPhoto], saved }),
    ).toBe(false);
  });

  it('#864 sees a change in the count, the lot code, the location or the disposition', async () => {
    const { saved, lines } = await savedScreen([discrepancy]);
    const photoFileIds = [firstPhoto, secondPhoto];

    expect(
      hasUnsavedChanges({
        noteText: '',
        lines: changeFirstLine(lines, { countedValue: '99.000' }),
        photoFileIds,
        saved,
      }),
    ).toBe(true);
    expect(
      hasUnsavedChanges({
        noteText: '',
        lines: changeFirstLine(lines, { lotCode: 'LOT-NEW' }),
        photoFileIds,
        saved,
      }),
    ).toBe(true);
    expect(
      hasUnsavedChanges({
        noteText: '',
        lines: changeFirstLine(lines, { toLocationId: receivingSampleIds.otherLocation }),
        photoFileIds,
        saved,
      }),
    ).toBe(true);
    expect(
      hasUnsavedChanges({
        noteText: '',
        lines: changeFirstLine(lines, {
          discrepancies: [{ ...discrepancy, disposition: 'return' }],
        }),
        photoFileIds,
        saved,
      }),
    ).toBe(true);
  });

  it('#864 sees a discrepancy added, a receipt photo added or removed, and a line never saved', async () => {
    const { saved, lines } = await savedScreen();
    const photoFileIds = [firstPhoto, secondPhoto];

    expect(
      hasUnsavedChanges({
        noteText: '',
        lines: changeFirstLine(lines, { discrepancies: [discrepancy] }),
        photoFileIds,
        saved,
      }),
    ).toBe(true);
    expect(
      hasUnsavedChanges({
        noteText: '',
        lines,
        photoFileIds: [...photoFileIds, '0199b2a0-7c31-7abc-8def-0000000000a3'],
        saved,
      }),
    ).toBe(true);
    expect(hasUnsavedChanges({ noteText: '', lines, photoFileIds: [firstPhoto], saved })).toBe(
      true,
    );
    expect(
      hasUnsavedChanges({
        noteText: '',
        lines: changeFirstLine(lines, { lineId: null }),
        photoFileIds,
        saved,
      }),
    ).toBe(true);
  });

  it('#864 sees a change when nothing has been saved yet', async () => {
    const { lines } = await savedScreen();

    expect(hasUnsavedChanges({ noteText: '', lines, photoFileIds: [], saved: null })).toBe(true);
  });
});

describe('the dates of the lot on a receiving line', () => {
  const draftOf = (lines: ReceivingLineState[]) =>
    buildDraftCommand({
      lines,
      expected: createPurchasingReceivingSample().expectedReceipt,
      goodsReceiptId: null,
      version: null,
      commandId: '0199b2a0-7c31-7abc-8def-0a0000000003',
      invalidQuantity: 'Enter a valid counted quantity.',
      expiryBeforeManufacture: 'The expiry date is before the manufacture date.',
      note: { text: '', error: null },
      photoFileIds: [],
    });
  const lotSent = (lines: ReceivingLineState[]) => {
    const command = draftOf(lines);
    if ('error' in command) throw new Error(command.error);
    return command.lines[0]?.lot;
  };
  const lot = { code: 'L-9', attributes: [], manufactureDate: '2026-12-20', expiryDate: null };

  it('#1555 TC2 a saved draft of an item tracked by lot keeps its dates when it is saved again', async () => {
    const { saved, lines } = await savedScreen();
    const dated = { ...saved, lines: saved.lines.map((line) => ({ ...line, lot })) };

    const opened = applyDraft(changeFirstLine(lines, { trackedByLot: true }), dated);

    expect(lotSent(opened)).toEqual(lot);
    expect(
      hasUnsavedChanges({
        noteText: '',
        lines: opened,
        photoFileIds: saved.photoFileIds,
        saved: dated,
      }),
    ).toBe(false);
  });

  it('#1555 TC1 an item not tracked by lot sends no dates, because its line shows none', async () => {
    const { lines } = await savedScreen();
    const typed = { lotCode: 'L-9', manufactureDate: '2026-12-20', expiryDate: '2028-12-20' };

    expect(lotSent(changeFirstLine(lines, { ...typed, trackedByLot: false }))).toMatchObject({
      manufactureDate: null,
      expiryDate: null,
    });
  });

  it('#1555 TC2 a date left blank is sent as null', async () => {
    const { lines } = await savedScreen();

    expect(lotSent(changeFirstLine(lines, { lotCode: 'L-9', trackedByLot: true }))).toMatchObject({
      manufactureDate: null,
      expiryDate: null,
    });
  });

  it('#1555 TC2 a lot that expires before it was made is not saved', async () => {
    const { lines } = await savedScreen();
    const line = { lotCode: 'L-9', trackedByLot: true, manufactureDate: '2026-12-20' };

    expect(draftOf(changeFirstLine(lines, { ...line, expiryDate: '2026-12-19' }))).toEqual({
      error: 'The expiry date is before the manufacture date.',
    });
  });

  it('#1555 TC2 a lot that expires on the day it was made is saved', async () => {
    const { lines } = await savedScreen();
    const line = { lotCode: 'L-9', trackedByLot: true, manufactureDate: '2026-12-20' };

    expect(lotSent(changeFirstLine(lines, { ...line, expiryDate: '2026-12-20' }))).toMatchObject({
      expiryDate: '2026-12-20',
    });
  });
});

describe('the note in the sample store', () => {
  it('#1744 TC1 keeps the note when a save leaves it out, and clears it with null', async () => {
    const { api, command } = savableDraft();
    let saved: GoodsReceiptDetail | null = null;
    const saveNote = async (change: { note?: string | null }) => {
      const { note: _note, ...withoutNote } = command;
      const result = await api.saveGoodsReceiptDraft({
        ...withoutNote,
        ...change,
        goodsReceiptId: saved?.id ?? null,
        expectedVersion: saved?.version ?? null,
      });
      if (!result.ok) throw new Error(result.failure.message);
      saved = await api.goodsReceipt(result.receipt.goodsReceiptId);
      return saved?.note;
    };

    expect(await saveNote({ note: 'Wet cartons.' })).toBe('Wet cartons.');
    expect(await saveNote({})).toBe('Wet cartons.');
    expect(await saveNote({ note: null })).toBeNull();
  });
});
