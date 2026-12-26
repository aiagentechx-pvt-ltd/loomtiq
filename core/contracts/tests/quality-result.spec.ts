import {
  decideDispositionSchema,
  dispositionActions,
  dispositionMessages,
  dispositionResultSchema,
  dispositionStates,
  inspectMoreDecisionSchema,
  recordReceiptResultSchema,
  rejectReceiptSchema,
  storedDispositionActions,
  unitLastResultLimits,
  unitLastResultSchema,
  unitLastResultsQuerySchema,
} from '../src/quality-result';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const unitKey = '0199b2a0-7c31-7abc-8def-000000000011';
const otherUnitKey = '0199b2a0-7c31-7abc-8def-000000000012';
const decision = { commandId: id, requestId: id, expectedRequestVersion: 1, action: 'release' };

describe('ask for further units', () => {
  const inspectMore = { ...decision, action: 'inspect_more', furtherUnits: 5 };

  function issuePaths(result: { error?: { issues: { path: PropertyKey[] }[] } }) {
    return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
  }

  it('#2042 TC1 accepts the number of further units, with no reason', () => {
    expect(inspectMoreDecisionSchema.parse(inspectMore)).toEqual({ ...inspectMore, reason: null });
  });

  it.each([undefined, 0, -1, 2.5])('#2042 TC1 refuses %j further units', (furtherUnits) => {
    const result = inspectMoreDecisionSchema.safeParse({ ...inspectMore, furtherUnits });
    expect(issuePaths(result)).toEqual(['furtherUnits']);
  });

  it('#2042 TC2 is refused by the schema of a decision that moves stock', () => {
    expect(issuePaths(decideDispositionSchema.safeParse(inspectMore))).toEqual(['action']);
  });

  it('#2042 TC3 leaves the lists of actions that move or keep stock as they were', () => {
    expect(dispositionActions).toEqual(['release', 'reject', 'adjust']);
    expect(storedDispositionActions).toEqual(['release', 'reject', 'adjust', 'partial_release']);
  });

  it('#2042 TC4 leaves the shape of any other decision as it was', () => {
    expect(decideDispositionSchema.parse(decision)).toEqual({
      ...decision,
      reason: null,
      unitActions: [],
    });
  });

  it('#2042 TC5 names no follow-up in a result from an older server', () => {
    const result = { commandId: id, dispositionId: id, version: 1, state: 'recorded' };
    const parsed = dispositionResultSchema.parse({ ...result, movementId: null });
    expect(parsed.followUpRequestId).toBeNull();
  });
});

describe('decide disposition', () => {
  it('DEMO-C1 TC5 refuses a reject with no reason, accepts a release with none, refuses hold', () => {
    const rejected = decideDispositionSchema.safeParse({ ...decision, action: 'reject' });
    expect(rejected.success).toBe(false);
    expect(rejected.error?.issues[0]?.path).toEqual(['reason']);
    expect(rejected.error?.issues[0]?.message).toBe(dispositionMessages.rejectNeedsReason);
    expect(decideDispositionSchema.safeParse(decision).success).toBe(true);
    expect(decideDispositionSchema.safeParse({ ...decision, action: 'hold' }).success).toBe(false);
  });

  it('#1481 TC3 accepts the action adjust, for the lot and for one of its stock keys', () => {
    const adjusted = {
      ...decision,
      action: 'adjust',
      unitActions: [{ stockKeyId: unitKey, action: 'adjust' }],
    };
    expect(decideDispositionSchema.safeParse(adjusted).success).toBe(true);
  });

  it('#1481 TC4 stores adjust and partial_release', () => {
    expect(storedDispositionActions).toEqual(expect.arrayContaining(['adjust', 'partial_release']));
  });

  it('#1481 TC5 still refuses an unknown action', () => {
    expect(decideDispositionSchema.safeParse({ ...decision, action: 'found' }).success).toBe(false);
  });

  it('DEMO-C1 TC6 accepts a posted result with a movement and a recorded one without', () => {
    const result = { commandId: id, dispositionId: id, version: 1 };
    expect(
      dispositionResultSchema.safeParse({ ...result, state: 'posted', movementId: id }).success,
    ).toBe(true);
    expect(
      dispositionResultSchema.safeParse({ ...result, state: 'recorded', movementId: null }).success,
    ).toBe(true);
  });

  it('FPI-05 TC1 reads an old body with no unit actions as an empty list', () => {
    const parsed = decideDispositionSchema.safeParse(decision);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.unitActions).toEqual([]);
  });

  it.each([
    ['as written', (stockKeyId: string) => stockKeyId],
    ['in capitals', (stockKeyId: string) => stockKeyId.toUpperCase()],
  ])('FPI-05 TC2 refuses a stock key named again %s at the second entry', (_name, again) => {
    const repeated = decideDispositionSchema.safeParse({
      ...decision,
      unitActions: [
        { stockKeyId: unitKey, action: 'release' },
        { stockKeyId: again(unitKey), action: 'release' },
      ],
    });
    expect(repeated.success).toBe(false);
    expect(repeated.error?.issues[0]?.path).toEqual(['unitActions', 1, 'stockKeyId']);
  });

  it('FPI-05 TC3 asks for a reason when any unit is rejected, even in a release', () => {
    const body = {
      ...decision,
      unitActions: [
        { stockKeyId: unitKey, action: 'release' },
        { stockKeyId: otherUnitKey, action: 'reject' },
      ],
    };
    const withoutReason = decideDispositionSchema.safeParse(body);
    expect(withoutReason.success).toBe(false);
    expect(withoutReason.error?.issues[0]?.path).toEqual(['reason']);
    expect(decideDispositionSchema.safeParse({ ...body, reason: 'Torn edge' }).success).toBe(true);
  });

  it('FPI-05 TC4 keeps the merged actions and states and stores a split as partial_release', () => {
    expect(dispositionActions).toEqual(['release', 'reject', 'adjust']);
    expect(storedDispositionActions).toEqual(['release', 'reject', 'adjust', 'partial_release']);
    expect(dispositionStates).toContain('posted');
    expect(
      dispositionResultSchema.safeParse({
        commandId: id,
        dispositionId: id,
        version: 1,
        state: 'posted',
        movementId: null,
      }).success,
    ).toBe(true);
  });
});

describe('record a receipt result', () => {
  const receipt = { module: 'purchasing', type: 'goods_receipt', id: 'GR-1' };
  const body = {
    commandId: id,
    receipt,
    verdict: 'fail',
    reasonCode: 'quality_fail',
  };

  it('QUA-RCV1 TC1 accepts a fail with a reason and a pass with none', () => {
    expect(recordReceiptResultSchema.safeParse(body).success).toBe(true);
    expect(
      recordReceiptResultSchema.safeParse({ ...body, verdict: 'pass', reasonCode: null }).success,
    ).toBe(true);
  });

  it('QUA-RCV1 TC1 refuses a fail with no reason code', () => {
    const refused = recordReceiptResultSchema.safeParse({ ...body, reasonCode: null });
    expect(refused.success).toBe(false);
    expect(refused.error?.issues[0]?.path).toEqual(['reasonCode']);
  });
});

describe('reject a whole receipt', () => {
  const receipt = { module: 'purchasing', type: 'goods_receipt', id: 'GR-1' };
  const body = {
    commandId: id,
    receipt,
    reasonCode: 'quality_reject',
  };

  it('QUA-RCV2 TC1 accepts a reject with a reason code and an optional note', () => {
    expect(rejectReceiptSchema.safeParse(body).success).toBe(true);
    expect(rejectReceiptSchema.safeParse({ ...body, note: 'Shade off' }).success).toBe(true);
  });

  it('QUA-RCV2 TC1 refuses a body with no reason code', () => {
    const refused = rejectReceiptSchema.safeParse({ commandId: id, receipt });
    expect(refused.success).toBe(false);
    expect(refused.error?.issues[0]?.path).toEqual(['reasonCode']);
  });
});

describe('the last result of a handling unit', () => {
  const lastResult = {
    handlingUnitCode: 'HU-0054',
    measures: [{ code: 'measure_a', label: 'Measure A', decimals: 1, value: '18.7' }],
    grade: 'B',
    verdict: 'pass',
    finishedAt: '2026-12-25T10:30:00.000Z',
  };

  it('#1758 TC4 describes a last result', () => {
    expect(unitLastResultSchema.parse(lastResult)).toEqual(lastResult);
    expect(unitLastResultSchema.parse({ ...lastResult, grade: null }).grade).toBeNull();
  });

  it('#1758 TC4 describes a figure below zero', () => {
    const measures = [{ code: 'measure_b', label: 'Measure B', decimals: 1, value: '-19.0' }];
    expect(unitLastResultSchema.parse({ ...lastResult, measures }).measures).toEqual(measures);
  });

  it('#1758 TC4 refuses a figure given as a JavaScript number', () => {
    const measures = [{ ...lastResult.measures[0], value: 18.7 }];
    expect(unitLastResultSchema.safeParse({ ...lastResult, measures }).success).toBe(false);
  });

  it.each([
    { sent: 'HU-1,A', codes: ['HU-1,A'] },
    { sent: ['HU-1', 'HU-2'], codes: ['HU-1', 'HU-2'] },
  ])('#1758 TC4 asks for units by code and never splits one: $sent', ({ sent, codes }) => {
    expect(unitLastResultsQuerySchema.parse({ handlingUnitCodes: sent })).toEqual({
      handlingUnitCodes: codes,
    });
  });

  it('#1758 TC4 refuses more units than one question may name', () => {
    const codes = Array.from({ length: unitLastResultLimits.unitsMax + 1 }, () => 'HU-1');
    expect(unitLastResultsQuerySchema.safeParse({ handlingUnitCodes: codes }).success).toBe(false);
  });
});
