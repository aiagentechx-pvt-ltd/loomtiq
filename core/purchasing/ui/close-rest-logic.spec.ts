import { describe, expect, it } from 'vitest';
import { closeExpectedReceiptRestSchema, type ExpectedReceiptDetail } from '@loomtiq/contracts';
import { closeRestBody, restLinesOf, startRestClosing, type RestChoice } from './close-rest-logic';
import { createPurchasingReceivingSample } from './purchasing-receiving-sample';

const FIRST_LINE = '0199b2a0-7c31-7abc-8def-010000000011';
const SECOND_LINE = '0199b2a0-7c31-7abc-8def-010000000012';
const COMPLETE_LINE = '0199b2a0-7c31-7abc-8def-010000000013';

const pieces = (value: string) => ({ value, unit: 'PCS' });

/** A delivery with three lines that still expect 4, 2 and nothing. */
function partReceived(): ExpectedReceiptDetail {
  const { expectedReceipt } = createPurchasingReceivingSample();
  const [line] = expectedReceipt.lines;
  if (!line) {
    throw new Error('The sample has no line.');
  }
  const left = { [FIRST_LINE]: '4', [SECOND_LINE]: '2', [COMPLETE_LINE]: '0' };
  return {
    ...expectedReceipt,
    lines: Object.entries(left).map(([lineId, stillExpected]) => ({
      ...line,
      lineId,
      progress: { declared: line.quantity, stillExpected: pieces(stillExpected) },
    })),
  };
}

const claim: RestChoice = {
  decision: 'claim',
  reasonCode: 'supplier_will_not_deliver',
  note: null,
};
const accept: RestChoice = { decision: 'accept', reasonCode: 'no_longer_needed', note: 'Agreed' };

describe('closing a rest', () => {
  it('#2112 TC9 closes each line with all that it still expects, its decision and its reason', () => {
    const expected = partReceived();
    const closing = startRestClosing(expected);
    const body = closeRestBody(
      closing,
      new Map([
        [FIRST_LINE, claim],
        [SECOND_LINE, accept],
      ]),
    );

    expect(body).toEqual({
      commandId: closing.commandId,
      expectedReceiptId: expected.id,
      expectedVersion: expected.version,
      lines: [
        { expectedReceiptLineId: FIRST_LINE, quantity: pieces('4'), ...claim },
        { expectedReceiptLineId: SECOND_LINE, quantity: pieces('2'), ...accept },
      ],
    });
    expect(closeExpectedReceiptRestSchema.safeParse(body).success).toBe(true);
  });

  it('#2112 TC9 keeps the command id for one intent and gives the next intent its own', () => {
    const closing = startRestClosing(partReceived());
    const bodyWith = (choice: RestChoice) =>
      closeRestBody(
        closing,
        new Map([
          [FIRST_LINE, choice],
          [SECOND_LINE, choice],
        ]),
      );

    expect(bodyWith(claim)?.commandId).toBe(closing.commandId);
    expect(bodyWith(accept)?.commandId).toBe(closing.commandId);
    expect(startRestClosing(partReceived()).commandId).not.toBe(closing.commandId);
  });

  it('#2112 TC9 has no body while a line has no choice', () => {
    expect(
      closeRestBody(startRestClosing(partReceived()), new Map([[FIRST_LINE, claim]])),
    ).toBeNull();
  });

  it('#2112 TC9 finds no rest on a delivery read from a server that does not keep one', () => {
    expect(restLinesOf(createPurchasingReceivingSample().expectedReceipt)).toEqual([]);
  });
});
