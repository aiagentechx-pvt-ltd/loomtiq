import {
  closeExpectedReceiptRestSchema,
  closeRestErrors,
  purchasingCommandErrors,
  type CloseExpectedReceiptRestInput,
  type ExpectedReceiptDetail,
  type GoodsReceiptDetail,
  type InboundBoardRow,
  type RestClosureReasons,
} from '@loomtiq/contracts';
import { addDecimal, compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import { restLinesOf, type RestLine } from './close-rest-logic';
import { MemoryExpectedReceipts, type Refusal } from './memory-expected-receipts';
import { fail, openDraftIdOf, progressAfterPart } from './memory-receiving-helpers';
import type { CloseRestWriteResult } from './purchasing-read-api';
import { toleranceResult } from './receiving-tolerance';
import { damagedOrWrongValue } from './recorded-discrepancies';

type ClosedLine = CloseExpectedReceiptRestInput['lines'][number];

interface BoundRests {
  boardRows: InboundBoardRow[];
  reasons: RestClosureReasons['rows'];
  canApprove: boolean;
  /** The business date a part of the sample is confirmed on. */
  businessDate: string;
}

function isAllOf(rest: RestLine, line: ClosedLine): boolean {
  return (
    line.expectedReceiptLineId === rest.line.lineId &&
    line.quantity.unit === rest.stillExpected.unit &&
    compareDecimal(line.quantity.value, rest.stillExpected.value) === 0
  );
}

/** What the board says of a rest: the declared packages of each line that still expects something. */
function restFieldsOf(expected: ExpectedReceiptDetail, since: string) {
  const rests = restLinesOf(expected);
  return {
    stillExpectedLineCount: rests.length,
    stillExpectedPackageCount: rests.reduce((total, { line }) => total + line.units.length, 0),
    stillExpectedSince: rests.length > 0 ? since : null,
  };
}

/**
 * What is still expected of a delivery received in parts, kept across the parts of the memory
 * purchasing API, and closing it. The board row follows a confirm and a closing, not a draft. The
 * rule that bars the people of a part from closing its rest is not applied here.
 */
export class MemoryDeliveryRests extends MemoryExpectedReceipts {
  private rests: BoundRests | null = null;

  protected bindRests(rests: BoundRests): void {
    this.rests = rests;
  }

  restClosureReasons(): Promise<RestClosureReasons> {
    return Promise.resolve({ rows: structuredClone(this.rests?.reasons ?? []) });
  }

  async closeExpectedReceiptRest(
    command: CloseExpectedReceiptRestInput,
  ): Promise<CloseRestWriteResult> {
    const closed = this.applyOnce(
      'close-rest',
      { command, schema: closeExpectedReceiptRestSchema },
      (input) =>
        this.moveReceipt(
          input,
          (expected) => this.closingRefusal(input, expected) ?? nothingLeft(expected),
        ),
    );
    if (!closed.ok) {
      return closed;
    }
    const expected = this.receipts.expectedReceipts.get(command.expectedReceiptId);
    if (!expected) {
      throw new Error(`The closed expected receipt ${command.expectedReceiptId} is not stored.`);
    }
    this.updateBoardRow(expected, {});
    return { ok: true, result: { ...closed.result, status: 'received' } };
  }

  /** Why no draft can be saved against this expected receipt, or null. */
  protected draftRefusal(expectedReceiptId: string | null): Refusal | null {
    if (expectedReceiptId === null) {
      return null;
    }
    const expected = this.receipts.expectedReceipts.get(expectedReceiptId);
    if (!expected) {
      return fail({ code: 'WRITE-002', message: 'The record was not found.' });
    }
    if (expected.status === 'voided') {
      return fail(purchasingCommandErrors.expectedReceiptVoided);
    }
    return expected.status === 'received'
      ? fail(purchasingCommandErrors.nothingStillExpected)
      : null;
  }

  /** Takes a confirmed goods receipt off what its expected receipt still expects. */
  protected receivePart(part: GoodsReceiptDetail): void {
    const expected = this.receipts.expectedReceipts.get(part.expectedReceiptId ?? '');
    if (!expected) {
      return;
    }
    const lines = expected.lines.map((line) => ({
      ...line,
      progress: progressAfterPart(line, part),
    }));
    const received: ExpectedReceiptDetail = {
      ...expected,
      lines,
      ...(restLinesOf({ lines }).length === 0 && {
        status: 'received',
        version: expected.version + 1,
      }),
    };
    this.receipts.expectedReceipts.set(received.id, received);
    this.updateBoardRow(received, {
      goodsReceiptId: part.id,
      goodsReceiptNumber: part.number,
      confirmedAt: part.confirmedAt,
      discrepancyCount: part.lines.reduce((total, line) => total + line.discrepancies.length, 0),
    });
  }

  private updateBoardRow(expected: ExpectedReceiptDetail, part: Partial<InboundBoardRow>): void {
    if (!this.rests) {
      throw new Error('bindRests was not called before a delivery changed.');
    }
    const { boardRows, businessDate } = this.rests;
    const row = boardRows.find((candidate) => candidate.expectedReceiptId === expected.id);
    if (!row) {
      return;
    }
    Object.assign(row, part, restFieldsOf(expected, row.stillExpectedSince ?? businessDate), {
      stage: expected.status === 'received' ? 'confirmed' : 'part_received',
      isLate: false,
    });
  }

  private closingRefusal(
    input: CloseExpectedReceiptRestInput,
    expected: ExpectedReceiptDetail,
  ): Refusal | null {
    if (openDraftIdOf(this.receipts.goodsReceipts.values(), expected.id)) {
      return fail(purchasingCommandErrors.expectedReceiptInUse, 'expectedReceiptId');
    }
    const rests = restLinesOf(expected);
    if (rests.length === 0 || !this.hasPart(expected)) {
      return fail(purchasingCommandErrors.nothingStillExpected, 'expectedReceiptId');
    }
    const isWhole =
      input.lines.length === rests.length &&
      rests.every((rest) => input.lines.some((line) => isAllOf(rest, line)));
    if (!isWhole) {
      return fail(closeRestErrors.restDoesNotMatch, 'lines');
    }
    const knownReasonCodes = this.rests?.reasons.map(({ code }) => code) ?? [];
    const unknownReasonIndex = input.lines.findIndex(
      (line) => !knownReasonCodes.includes(line.reasonCode),
    );
    if (unknownReasonIndex >= 0) {
      return fail(closeRestErrors.restReasonUnknown, `lines.${unknownReasonIndex}.reasonCode`);
    }
    const needsApproval = rests.some((rest) => this.isLossBeyondTolerance(expected.id, rest));
    return needsApproval && !this.rests?.canApprove
      ? fail(purchasingCommandErrors.approvalRequired, 'lines')
      : null;
  }

  /** A delivery nothing was received of also expects its whole quantity, but that is no rest. */
  private hasPart(expected: ExpectedReceiptDetail): boolean {
    return (
      this.confirmedPartsOf(expected.id).length > 0 ||
      expected.lines.some(({ progress, quantity }) =>
        progress ? compareDecimal(progress.stillExpected.value, quantity.value) !== 0 : false,
      )
    );
  }

  private confirmedPartsOf(expectedReceiptId: string): GoodsReceiptDetail[] {
    return [...this.receipts.goodsReceipts.values()].filter(
      (part) => part.expectedReceiptId === expectedReceiptId && part.status === 'confirmed',
    );
  }

  /** Once the rest is closed, only what was counted has arrived, less what was damaged or wrong. */
  private isLossBeyondTolerance(expectedReceiptId: string, { line }: RestLine): boolean {
    const usable = this.confirmedPartsOf(expectedReceiptId)
      .flatMap((part) => part.lines)
      .filter(({ purchaseOrderLineId }) => purchaseOrderLineId === line.purchaseOrderLineId)
      .reduce(
        (total, { countedQuantity, discrepancies }) =>
          subtractDecimal(
            addDecimal(total, countedQuantity.value),
            damagedOrWrongValue(discrepancies),
          ),
        '0',
      );
    return toleranceResult(line.quantity, usable) === 'under';
  }
}

function nothingLeft(expected: ExpectedReceiptDetail): ExpectedReceiptDetail {
  return {
    ...expected,
    status: 'received',
    lines: expected.lines.map((line) => ({
      ...line,
      progress: { declared: line.quantity, stillExpected: { ...line.quantity, value: '0' } },
    })),
  };
}
