import { closeRestErrors, purchasingCommandErrors } from '@loomtiq/contracts';
import type { SeededUser } from '@loomtiq/testing';
import { assertRestClosable } from '../../application/rest-closure-check';
import { recomputeExpectedReceiptProgress } from '../../application/line-progress';
import { ALL_KEYS, home, readAs } from './command-fixture';
import {
  insertExpectedReceiptWithLines,
  insertPart,
  type ExpectedReceiptWithLines,
} from './parts-fixture';

const UNIT = 'EA';
const SUPPLIER_ID = '01900000-0000-7000-8000-000000000001';
const REASONS = [{ code: 'not_coming', label: 'The supplier will not send it' }];
const withoutApprove = ALL_KEYS.filter((key) => !key.endsWith('goods-receipt.approve'));

/** Three people of one tenant: A and B receive, C has no part in it. */
function people(): { a: SeededUser; b: SeededUser; c: SeededUser } {
  const { corporate: a, company } = home().tenant.users;
  const [b, c] = company;
  if (!b || !c) {
    throw new Error('the fixture needs two company users');
  }
  return { a, b, c };
}

interface Part {
  /** Which line of the delivery it has, by position; the first when left out. */
  position?: number;
  counted: string;
  keptOpen?: string;
  claimed?: string;
  confirmedBy: SeededUser;
  /** Who created the draft and saved it last; the confirmer when left out. */
  savedBy?: SeededUser;
}

/** A delivery with these parts, one line each and one a day, and the progress they leave. */
function deliveryWith(
  declared: readonly string[],
  parts: readonly Part[],
): Promise<ExpectedReceiptWithLines> {
  const at = home();
  const writer = { tenant: at.tenant, branchId: at.branch.id };
  return readAs(at.user, async (tx) => {
    const expected = await insertExpectedReceiptWithLines(tx, writer, {
      supplierId: SUPPLIER_ID,
      declared,
    });
    for (const [index, { position = 0, savedBy, confirmedBy, ...quantities }] of parts.entries()) {
      const day = `2026-12-0${index + 2}`;
      const saver = savedBy ?? confirmedBy;
      await insertPart(tx, writer, {
        expected,
        lines: [{ line: expected.lines[position], ...quantities }],
        createdBy: saver.id,
        lastSavedBy: saver.id,
        updatedBy: confirmedBy.id,
        confirmedAt: new Date(`${day}T10:00:00.000Z`),
        confirmedOn: day,
      });
    }
    await recomputeExpectedReceiptProgress(tx, {
      expectedReceiptId: expected.id,
      version: 1,
      stamp: { tenantId: at.tenant.id, actorId: at.user.id, at: new Date(), version: 1 },
    });
    return expected;
  });
}

interface Closing {
  /** What is closed on each line, by the line's position on the delivery. */
  quantities: Record<number, string>;
  closer?: SeededUser;
  granted?: readonly string[];
  reasonCode?: string;
  reasons?: typeof REASONS;
}

function close(expected: ExpectedReceiptWithLines, closing: Closing) {
  const { quantities, closer = people().c, granted = ALL_KEYS } = closing;
  const lines = Object.entries(quantities).map(([position, value]) => ({
    expectedReceiptLineId: lineOf(expected, Number(position)),
    quantity: { value, unit: UNIT },
    decision: 'claim' as const,
    reasonCode: closing.reasonCode ?? 'not_coming',
    note: null,
  }));
  return readAs(home().user, (tx) =>
    assertRestClosable(
      tx,
      {
        expectedReceiptId: expected.id,
        branchId: home().branch.id,
        lines,
        reasons: closing.reasons ?? REASONS,
      },
      { granted: new Set(granted), actorId: closer.id },
    ),
  );
}

function lineOf(expected: ExpectedReceiptWithLines, position: number): string {
  const line = expected.lines[position];
  if (!line) {
    throw new Error(`the delivery has no line at position ${position}`);
  }
  return line.expectedLineId;
}

/** A refusal with this code that names the field and, in its message, the value. */
const refusal = ({ code }: { code: string }, field: string, named: string) => ({
  refusalCode: code,
  fields: [{ field, message: expect.stringContaining(named) as string }],
});

const { restDoesNotMatch, restReasonUnknown } = closeRestErrors;
const { approvalRequired, samePersonApproval } = purchasingCommandErrors;
const WITHIN = { neededApproval: false };
const BY_SECOND_PERSON = { neededApproval: true };

describe('what a closing of the rest must match', () => {
  it('#2101 TC1 lets the whole rest be closed for a known reason, with no second person', async () => {
    const { a } = people();
    const expected = await deliveryWith(['86'], [{ counted: '82', keptOpen: '4', confirmedBy: a }]);

    await expect(
      close(expected, { quantities: { 0: '4' }, granted: withoutApprove }),
    ).resolves.toEqual(WITHIN);
  });

  it('#2101 TC2 refuses a closing that is not the rest, naming the line', async () => {
    const { a } = people();
    // The part has nothing of the second line, so all of it is still expected.
    const expected = await deliveryWith(
      ['86', '10'],
      [{ counted: '82', keptOpen: '4', confirmedBy: a }],
    );
    const delivered = await deliveryWith(['86', '10'], [{ counted: '86', confirmedBy: a }]);

    await expect(close(expected, { quantities: { 0: '3', 1: '10' } })).rejects.toMatchObject(
      refusal(restDoesNotMatch, 'lines.0.quantity', lineOf(expected, 0)),
    );
    await expect(close(delivered, { quantities: { 0: '1', 1: '10' } })).rejects.toMatchObject(
      refusal(restDoesNotMatch, 'lines.0.quantity', lineOf(delivered, 0)),
    );
    await expect(close(expected, { quantities: { 0: '4' } })).rejects.toMatchObject(
      refusal(restDoesNotMatch, 'lines', lineOf(expected, 1)),
    );
  });

  it('#2101 TC2 refuses a line of another delivery, naming the line', async () => {
    const { a } = people();
    const parts = [{ counted: '82', keptOpen: '4', confirmedBy: a }];
    const expected = await deliveryWith(['86'], parts);
    const other = await deliveryWith(['86'], parts);

    await expect(
      close({ ...expected, lines: other.lines }, { quantities: { 0: '4' } }),
    ).rejects.toMatchObject(refusal(restDoesNotMatch, 'lines.0.quantity', lineOf(other, 0)));
  });

  it('#2101 TC3 refuses a reason the edition does not list, naming the code', async () => {
    const { a } = people();
    const expected = await deliveryWith(['86'], [{ counted: '82', keptOpen: '4', confirmedBy: a }]);

    await expect(
      close(expected, { quantities: { 0: '4' }, reasonCode: 'lost_interest' }),
    ).rejects.toMatchObject(refusal(restReasonUnknown, 'lines.0.reasonCode', 'lost_interest'));
    await expect(close(expected, { quantities: { 0: '4' }, reasons: [] })).rejects.toMatchObject(
      refusal(restReasonUnknown, 'lines.0.reasonCode', 'not_coming'),
    );
  });
});

describe('who may close a rest beyond the tolerance', () => {
  it('#2101 TC4 refuses a person without the approve key', async () => {
    const { a } = people();
    const expected = await deliveryWith(['86'], [{ counted: '80', keptOpen: '6', confirmedBy: a }]);

    await expect(
      close(expected, { quantities: { 0: '6' }, granted: withoutApprove }),
    ).rejects.toMatchObject(refusal(approvalRequired, 'lines.0', lineOf(expected, 0)));
  });

  it('#2101 TC5 refuses the person who confirmed the part, whoever created it', async () => {
    const { a, b, c } = people();
    const expected = await deliveryWith(
      ['86'],
      [{ counted: '80', keptOpen: '6', savedBy: a, confirmedBy: b }],
    );

    await expect(close(expected, { quantities: { 0: '6' }, closer: b })).rejects.toMatchObject(
      refusal(samePersonApproval, 'lines.0', lineOf(expected, 0)),
    );
    await expect(close(expected, { quantities: { 0: '6' }, closer: c })).resolves.toEqual(
      BY_SECOND_PERSON,
    );
  });

  it('#2101 TC6 refuses the person who saved the part last', async () => {
    const { a, b } = people();
    const expected = await deliveryWith(
      ['86'],
      [{ counted: '80', keptOpen: '6', savedBy: a, confirmedBy: b }],
    );

    await expect(close(expected, { quantities: { 0: '6' }, closer: a })).rejects.toMatchObject(
      refusal(samePersonApproval, 'lines.0', lineOf(expected, 0)),
    );
  });

  it('#2101 TC7 refuses everyone whose part kept some of the line open', async () => {
    const { a, b, c } = people();
    const expected = await deliveryWith(
      ['100'],
      [
        { counted: '80', keptOpen: '20', confirmedBy: a },
        { counted: '5', keptOpen: '15', confirmedBy: b },
      ],
    );
    const refused = refusal(samePersonApproval, 'lines.0', lineOf(expected, 0));

    await expect(close(expected, { quantities: { 0: '15' }, closer: a })).rejects.toMatchObject(
      refused,
    );
    await expect(close(expected, { quantities: { 0: '15' }, closer: b })).rejects.toMatchObject(
      refused,
    );
    await expect(close(expected, { quantities: { 0: '15' }, closer: c })).resolves.toEqual(
      BY_SECOND_PERSON,
    );
  });

  it('#2101 TC8 judges the rest together with what was closed on the line before', async () => {
    const { a } = people();
    const expected = await deliveryWith(
      ['86'],
      [{ counted: '81', claimed: '3', keptOpen: '2', confirmedBy: a }],
    );

    await expect(
      close(expected, { quantities: { 0: '2' }, granted: withoutApprove }),
    ).rejects.toMatchObject(refusal(approvalRequired, 'lines.0', '2 EA closed after 3'));
    await expect(close(expected, { quantities: { 0: '2' } })).resolves.toEqual(BY_SECOND_PERSON);
  });

  it('#2101 TC9 takes a closing at the tolerance as within it, and one just over as beyond', async () => {
    const { a } = people();
    const at = await deliveryWith(['86'], [{ counted: '81.7', keptOpen: '4.3', confirmedBy: a }]);
    const over = await deliveryWith(
      ['86'],
      [{ counted: '81.69', keptOpen: '4.31', confirmedBy: a }],
    );

    await expect(close(at, { quantities: { 0: '4.3' } })).resolves.toEqual(WITHIN);
    await expect(close(over, { quantities: { 0: '4.31' } })).resolves.toEqual(BY_SECOND_PERSON);
  });

  it('#2101 TC10 lets the confirmer of the part close a rest within the tolerance', async () => {
    const { a } = people();
    const expected = await deliveryWith(['86'], [{ counted: '82', keptOpen: '4', confirmedBy: a }]);

    await expect(close(expected, { quantities: { 0: '4' }, closer: a })).resolves.toEqual(WITHIN);
  });

  it('#2101 TC11 lets a person close whose own part kept nothing open on the line', async () => {
    const { a, b } = people();
    const expected = await deliveryWith(
      ['100', '86'],
      [
        { counted: '80', keptOpen: '20', confirmedBy: a },
        { position: 1, counted: '82', keptOpen: '4', confirmedBy: b },
      ],
    );

    await expect(close(expected, { quantities: { 0: '20', 1: '4' }, closer: b })).resolves.toEqual(
      BY_SECOND_PERSON,
    );
  });

  it('#2101 refuses the person whose part left the line out, so that nothing was kept open on it', async () => {
    const { a, b, c } = people();
    const expected = await deliveryWith(
      ['86', '10'],
      [{ counted: '82', keptOpen: '4', savedBy: a, confirmedBy: b }],
    );
    const quantities = { 0: '4', 1: '10' };
    const refused = refusal(samePersonApproval, 'lines.1', lineOf(expected, 1));

    await expect(close(expected, { quantities, closer: a })).rejects.toMatchObject(refused);
    await expect(close(expected, { quantities, closer: b })).rejects.toMatchObject(refused);
    await expect(close(expected, { quantities, closer: c })).resolves.toEqual(BY_SECOND_PERSON);
  });

  it('#2101 judges each line of a closing, not only the first', async () => {
    const { a } = people();
    const expected = await deliveryWith(
      ['86', '10'],
      [{ counted: '82', keptOpen: '4', confirmedBy: a }],
    );

    await expect(
      close(expected, { quantities: { 0: '4', 1: '10' }, granted: withoutApprove }),
    ).rejects.toMatchObject(refusal(approvalRequired, 'lines.1', lineOf(expected, 1)));
  });
});
