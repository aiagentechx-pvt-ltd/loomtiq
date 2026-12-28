import { shelfLifeErrors, trackingErrors, type ReceiveResult } from '@loomtiq/contracts';
import { WriteError } from '@loomtiq/write';
import { rethrowOnReceiptLine, warningsByReceiptLine } from '../application/receive-answer';

/** What inventory throws: a write error that also names its refusal code. */
class ModuleRefusal extends WriteError {
  constructor(
    readonly refusalCode: string,
    field: string,
    message: string,
  ) {
    super('WRITE-001', message, { fields: [{ field, message }] });
  }
}

/** Receive lines from goods receipt lines by number: `[2, 2, 3]` is line 2 in two units, then line 3. */
function postedFrom(lineNumbers: readonly number[]) {
  return { origins: lineNumbers.map((lineNumber) => ({ line: { line: { lineNumber } } })) };
}

function receivedWith(shortLifeWarnings: ReceiveResult['shortLifeWarnings']): ReceiveResult {
  return {
    commandId: 'command',
    movementId: 'movement',
    lineIds: [],
    lines: [],
    shortLifeWarnings,
  };
}

function warningAt(lineNumber: number, lotCode: string) {
  return { lineNumber, lotCode, expiryDate: '2027-01-06', daysLeft: 12 };
}

describe('the answer of inventory to a goods receipt', () => {
  it.each([
    [shelfLifeErrors.receiptLifeTooShort.code, 'shortLifeConfirmed'],
    [shelfLifeErrors.receiptLifeTooShort.code, 'lot.expiryDate'],
    [trackingErrors.lotMismatch.code, 'lot.expiryDate'],
    [trackingErrors.expiryRequired.code, 'lot.expiryDate'],
    [trackingErrors.manufactureDateAfterToday.code, 'lot.manufactureDate'],
  ])(
    '#1554 TC3 a refusal %s at %s names the goods receipt line and keeps its code, field and words',
    (code, fact) => {
      const refusal = new ModuleRefusal(code, `lines.1.${fact}`, 'the words of inventory');

      expect(() => rethrowOnReceiptLine(refusal, postedFrom([2, 2, 3]))).toThrowError(
        expect.objectContaining({
          refusalCode: code,
          fields: [{ field: `lines.1.${fact}`, message: 'the words of inventory' }],
        }),
      );
      expect(() => rethrowOnReceiptLine(refusal, postedFrom([1, 3]))).toThrowError(
        expect.objectContaining({
          fields: [{ field: `lines.2.${fact}`, message: 'the words of inventory' }],
        }),
      );
    },
  );

  it.each([
    ['another refusal', new ModuleRefusal('unit_elsewhere', 'lines.0.handlingUnit', 'elsewhere')],
    ['an error that is no refusal', new Error('the connection was lost')],
  ])('#1554 TC3 %s passes unchanged', (_what, error) => {
    expect(() => rethrowOnReceiptLine(error, postedFrom([2]))).toThrow(error);
  });

  it('#1554 TC4 two units of one lot on a line give one warning, and another lot its own', () => {
    const received = receivedWith([warningAt(1, 'L-7'), warningAt(2, 'L-7'), warningAt(3, 'L-9')]);

    expect(warningsByReceiptLine(received, postedFrom([2, 2, 2]))).toEqual([
      warningAt(2, 'L-7'),
      warningAt(2, 'L-9'),
    ]);
  });
});
