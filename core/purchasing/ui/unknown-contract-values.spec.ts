import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { inboundStages } from '@loomtiq/contracts';
import { translate, UiKitProvider } from '@loomtiq/ui/shell';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import {
  createPurchasingReceivingSample,
  receivingSampleIds,
  receivingSamplePeople,
} from './purchasing-receiving-sample';
import { RecordedDiscrepancies } from './recorded-discrepancy-list';
import { applyDraft, buildDraftCommand, linesFromExpected } from './receiving-draft';
import { StageChip } from './stage-chip';

const LATER_STAGE = 'later_stage';
const LATER_DECISION = 'later_decision';
const sample = createPurchasingReceivingSample();
const orders = new Map([[sample.purchaseOrder.id, sample.purchaseOrder]]);
const expectedLines = linesFromExpected(
  sample.expectedReceipt,
  orders,
  receivingSampleIds.location,
);

function draftOf(lines: typeof expectedLines) {
  const command = buildDraftCommand({
    lines,
    expected: sample.expectedReceipt,
    goodsReceiptId: null,
    version: null,
    commandId: '0199b2a0-7c31-7abc-8def-0a0000000002',
    invalidQuantity: 'Enter a valid counted quantity.',
    expiryBeforeManufacture: 'The expiry date is before the manufacture date.',
    photoFileIds: [],
    note: { text: '', error: null },
  });
  if ('error' in command) throw new Error(command.error);
  return command;
}

/** The screen's lines after it read a draft whose discrepancy has a decision of a newer server. */
async function linesWithLaterDecision() {
  const discrepancy = {
    kind: 'short',
    quantity: { value: '4.000', unit: 'PCS' },
    reasonCode: 'missing',
    disposition: 'claim',
    note: null,
    photoFileIds: [],
  } as const;
  const lines = expectedLines.map((line) => ({
    ...line,
    discrepancies: [{ ...discrepancy, photoFileIds: [] }],
  }));
  const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample });
  const result = await api.saveGoodsReceiptDraft(draftOf(lines));
  if (!result.ok) throw new Error(result.failure.message);
  const saved = await api.goodsReceipt(result.receipt.goodsReceiptId);
  if (!saved) throw new Error('The saved draft was not found.');
  for (const row of saved.lines.flatMap((line) => line.discrepancies)) {
    Object.assign(row, { disposition: LATER_DECISION });
  }
  return applyDraft(expectedLines, saved);
}

describe('values of a contract list that the purchasing screens do not know yet', () => {
  it('#2083 TC1 a chip shows the key of a stage it has no look for', () => {
    const chip = createElement(StageChip, { stage: LATER_STAGE, discrepancyCount: 2 });

    expect(renderToStaticMarkup(createElement(UiKitProvider, null, chip))).toContain(
      `>${LATER_STAGE}<`,
    );
  });

  it('#2083 TC4 a line shows the key of a decision it has no word for', async () => {
    const [line] = await linesWithLaterDecision();
    if (!line) throw new Error('The sample has no line.');
    const drawn = createElement(RecordedDiscrepancies, {
      line,
      removalDisabled: false,
      onRemove: () => undefined,
    });

    expect(renderToStaticMarkup(createElement(UiKitProvider, null, drawn))).toContain(
      LATER_DECISION,
    );
  });

  it('#2083 TC5 the draft sends such a decision back unchanged', async () => {
    const command = draftOf(await linesWithLaterDecision());

    expect(command.lines[0]?.discrepancies[0]?.disposition).toBe(LATER_DECISION);
  });

  it('#2083 TC6 every stage of the Stage filter has a word', () => {
    for (const stage of inboundStages) {
      expect(translate(`purchasing.stage.${stage}`), stage).toMatch(/^[A-Z]/);
    }
    expect(translate('purchasing.stage.part_received')).toBe('Part received');
  });
});
