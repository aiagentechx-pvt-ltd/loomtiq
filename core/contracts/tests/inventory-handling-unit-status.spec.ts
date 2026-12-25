import {
  changeHandlingUnitStatusCommandSchema,
  handlingUnitMessages,
  holdReasonListSchema,
  holdReasonMessages,
  inventoryCommandMessages,
  qualityHoldReasonCode,
} from '../src/index';

const unitId = '0199b2a0-7c31-7abc-8def-000000000010';
const secondUnitId = '0199b2a0-7c31-7abc-8def-000000000011';
const envelope = { commandId: unitId, businessDate: '2026-12-25' };
const twoUnits = [{ handlingUnitId: unitId }, { handlingUnitId: secondUnitId }];
const hold = { ...envelope, change: 'hold', reasonCode: 'reason_a', lines: twoUnits };
const release = { ...envelope, change: 'release', lines: twoUnits };

const issuesOf = (body: unknown) =>
  (changeHandlingUnitStatusCommandSchema.safeParse(body).error?.issues ?? []).map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));

describe('hold or release whole handling units', () => {
  it('#1759 TC1 holds whole units', () => {
    expect(changeHandlingUnitStatusCommandSchema.parse(hold)).toEqual(hold);
  });

  it.each([hold, release])('#1759 TC2 refuses a repeated unit in a $change', (command) => {
    expect(issuesOf({ ...command, lines: [twoUnits[0], twoUnits[0]] })).toEqual([
      { path: 'lines', message: handlingUnitMessages.repeated },
    ]);
  });

  it('#1759 TC3 refuses a reserved reason', () => {
    expect(issuesOf({ ...hold, reasonCode: qualityHoldReasonCode })).toEqual([
      { path: 'reasonCode', message: holdReasonMessages.reserved },
    ]);
    expect(issuesOf({ ...hold, reasonCode: undefined }).map((issue) => issue.path)).toEqual([
      'reasonCode',
    ]);
  });

  it('#1759 TC4 releases without a reason', () => {
    expect(changeHandlingUnitStatusCommandSchema.parse(release)).toEqual(release);
    expect(issuesOf({ ...release, reasonCode: 'reason_a' })).toHaveLength(1);
    expect(issuesOf({ ...release, lines: [] })).toEqual([
      { path: 'lines', message: inventoryCommandMessages.linesRequired },
    ]);
  });
});

describe('hold reasons', () => {
  const reason = { code: 'reason_a', messageKey: 'pack.sample.reason_a', label: 'Reason A' };

  it('#1759 lists the reasons with their words, and may be empty', () => {
    expect(holdReasonListSchema.parse({ reasons: [reason] }).reasons).toEqual([reason]);
    expect(holdReasonListSchema.parse({ reasons: [] }).reasons).toEqual([]);
  });

  it('#1759 TC3 does not offer the reserved reason', () => {
    const listed = holdReasonListSchema.safeParse({
      reasons: [{ ...reason, code: qualityHoldReasonCode }],
    });
    expect(listed.error?.issues[0]?.message).toBe(holdReasonMessages.reserved);
  });
});
