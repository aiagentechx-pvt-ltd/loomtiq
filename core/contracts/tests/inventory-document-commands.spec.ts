import * as contracts from '../src/index';
import {
  reverseDocumentMovementCommandSchema,
  reverseDocumentMovementResultSchema,
} from '../src/inventory-commands';
import {
  closeMaterialRequestCommandSchema,
  closeMaterialRequestResultSchema,
} from '../src/inventory-material-request';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const secondId = '0199b2a0-7c31-7abc-8def-000000000011';

const closing = { commandId: id, materialRequestId: secondId, version: 3 };
const reversing = {
  commandId: id,
  businessDate: '2026-12-25',
  movementId: secondId,
  sourceDocument: { type: 'doc_a', id, code: 'DOC-1' },
  reasonCode: 'wrong_weight',
  note: 'Weighed twice',
};

function issuePaths(result: { error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

describe('close a material request as done', () => {
  it('#1475 TC1 refuses a close without a command id', () => {
    const { commandId: _omitted, ...withoutCommandId } = closing;
    expect(issuePaths(closeMaterialRequestCommandSchema.safeParse(withoutCommandId))).toEqual([
      'commandId',
    ]);
  });

  it('#1475 TC2 takes a request id and its version and nothing else', () => {
    expect(closeMaterialRequestCommandSchema.parse(closing)).toEqual(closing);
    expect(
      closeMaterialRequestCommandSchema.safeParse({ ...closing, reasonCode: 'done' }).success,
    ).toBe(false);
  });

  it('#1475 TC2 answers with the closed state and the reservations let go', () => {
    const closed = {
      commandId: id,
      materialRequestId: secondId,
      state: 'closed',
      releasedReservationIds: [id],
    };
    expect(closeMaterialRequestResultSchema.parse(closed)).toEqual(closed);
    expect(
      closeMaterialRequestResultSchema.safeParse({ ...closed, state: 'cancelled' }).success,
    ).toBe(false);
  });
});

describe('reverse a movement of a source document', () => {
  it('#1475 TC3 refuses a reversal without a reason', () => {
    const { reasonCode: _omitted, ...withoutReason } = reversing;
    expect(issuePaths(reverseDocumentMovementCommandSchema.safeParse(withoutReason))).toEqual([
      'reasonCode',
    ]);
  });

  it('#1475 TC4 names the type, id and code of the document the caller expects', () => {
    expect(reverseDocumentMovementCommandSchema.parse(reversing)).toEqual(reversing);
  });

  it.each([
    ['is missing', undefined],
    ['is null', null],
  ])('#1475 TC4 refuses a reversal whose source document %s', (_name, sourceDocument) => {
    const result = reverseDocumentMovementCommandSchema.safeParse({ ...reversing, sourceDocument });
    expect(issuePaths(result)).toEqual(['sourceDocument']);
  });
});

describe('the contracts index', () => {
  it('#1475 TC5 exports both commands and their results', () => {
    expect(contracts).toMatchObject({
      closeMaterialRequestCommandSchema,
      closeMaterialRequestResultSchema,
      reverseDocumentMovementCommandSchema,
      reverseDocumentMovementResultSchema,
    });
  });
});
