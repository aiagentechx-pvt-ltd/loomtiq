import {
  closeExpectedReceiptRestResultSchema,
  closeExpectedReceiptRestSchema,
  closeRestDecisions,
  closeRestErrors,
  restClosureReasonsSchema,
} from '../src/purchasing-close-rest';
import { purchasingCommandPaths } from '../src/purchasing-commands';
import { purchasingReadPaths } from '../src/purchasing-read';

const id = '0199b2a0-7c31-7abc-8def-000000000010';

const line = {
  expectedReceiptLineId: id,
  quantity: { value: '4', unit: 'MTR' },
  decision: 'claim',
  reasonCode: 'supplier_will_not_deliver',
  note: null,
};
const closing = { commandId: id, expectedReceiptId: id, expectedVersion: 3, lines: [line] };

/** The fields a closing is refused for when its one line changes. */
function refusedFields(change: object): string[] {
  const result = closeExpectedReceiptRestSchema.safeParse({
    ...closing,
    lines: [{ ...line, ...change }],
  });
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

describe('closing what is still expected', () => {
  it('#2085 TC1 takes a line with its quantity, a decision and a reason', () => {
    expect(closeExpectedReceiptRestSchema.parse(closing)).toEqual(closing);
  });

  it.each(['return', 'inspect', 'keep_open'])('#2085 TC2 refuses the decision %s', (decision) => {
    expect(refusedFields({ decision })).toEqual(['lines.0.decision']);
  });

  it('#2085 TC3 refuses no lines, a repeated line and a quantity of zero', () => {
    const fieldsOf = (lines: unknown[]) =>
      closeExpectedReceiptRestSchema
        .safeParse({ ...closing, lines })
        .error?.issues.map((issue) => issue.path.join('.'));

    expect(fieldsOf([])).toEqual(['lines']);
    expect(fieldsOf([line, line])).toEqual(['lines']);
    expect(refusedFields({ quantity: { value: '0', unit: 'MTR' } })).toEqual([
      'lines.0.quantity.value',
    ]);
  });

  it('#2102 refuses a line that is repeated in other letter case', () => {
    const repeated = { ...line, expectedReceiptLineId: id.toUpperCase() };
    const result = closeExpectedReceiptRestSchema.safeParse({
      ...closing,
      lines: [line, repeated],
    });

    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['lines']);
  });

  it('#2085 TC4 refuses a reason that is empty or longer than 40 characters', () => {
    expect(refusedFields({ reasonCode: '' })).toEqual(['lines.0.reasonCode']);
    expect(refusedFields({ reasonCode: 'a'.repeat(41) })).toEqual(['lines.0.reasonCode']);
    expect(refusedFields({ reasonCode: 'a'.repeat(40) })).toEqual([]);
  });

  it('#2085 TC5 takes a note of at most 500 characters, or none', () => {
    expect(refusedFields({ note: 'a'.repeat(501) })).toEqual(['lines.0.note']);
    expect(refusedFields({ note: 'a'.repeat(500) })).toEqual([]);
    expect(refusedFields({ note: null })).toEqual([]);
  });

  it('#2085 TC6 has a path for the command and one for its reasons', () => {
    expect(purchasingCommandPaths.closeExpectedReceiptRest).toBe(
      '/v1/purchasing/expected-receipts/{expectedReceiptId}/close-rest',
    );
    expect(purchasingReadPaths.restClosureReasons).toBe('/v1/purchasing/rest-closure-reasons');
  });

  it('#2085 TC7 answers with the new version of an expected receipt that is received', () => {
    const result = { commandId: id, expectedReceiptId: id, version: 4, status: 'received' };

    expect(closeExpectedReceiptRestResultSchema.parse(result)).toEqual(result);
  });

  it('#2085 TC8 names lines that do not match and a reason the edition does not have', () => {
    expect(closeRestErrors.restDoesNotMatch.code).toBe('rest_does_not_match');
    expect(closeRestErrors.restReasonUnknown.code).toBe('rest_reason_unknown');
    for (const { message } of Object.values(closeRestErrors)) {
      expect(message).not.toBe('');
    }
  });

  it('#2085 TC9 allows or claims a rest, and nothing else', () => {
    expect(closeRestDecisions).toEqual(['accept', 'claim']);
  });

  it('#2085 TC10 lists each reason with its words', () => {
    const rows = [
      { code: 'supplier_will_not_deliver', label: 'The supplier will not deliver the rest' },
      { code: 'buyer_cancelled', label: 'The buyer cancelled the rest' },
    ];

    expect(restClosureReasonsSchema.parse({ rows })).toEqual({ rows });
    expect(restClosureReasonsSchema.safeParse({ rows: [{ code: 'no_words' }] }).success).toBe(
      false,
    );
  });
});
