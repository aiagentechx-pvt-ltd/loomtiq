import { packageWeightPackSchema, purchasingPackTopics } from '../domain/package-weight-pack';

const validPack = {
  grossWeightTolerance: { overPercent: '2', underPercent: '2.5' },
  reasons: [
    { code: 'reason_a', messageKey: 'pack.weight.reason_a' },
    { code: 'reason_b', messageKey: 'pack.weight.reason_b' },
  ],
};

function issuePathsOf(pack: unknown): string[][] {
  const parsed = packageWeightPackSchema.safeParse(pack);
  if (parsed.success) {
    return [];
  }
  return parsed.error.issues.map((issue) => issue.path.map(String));
}

describe('package weight pack topic', () => {
  it('RCV-T01 TC4 accepts a tolerance and reasons, and lists the topic by its file name', () => {
    expect(packageWeightPackSchema.safeParse(validPack).success).toBe(true);
    expect(purchasingPackTopics['package-weight']).toBe(packageWeightPackSchema);
  });

  it('RCV-T01 TC4 accepts the percent limits and six decimals', () => {
    const pack = {
      ...validPack,
      grossWeightTolerance: { overPercent: '100', underPercent: '0.000001' },
    };
    expect(packageWeightPackSchema.safeParse(pack).success).toBe(true);
  });

  it('RCV-T01 TC4 refuses a repeated reason code at the repeat', () => {
    const reasons = [validPack.reasons[0], validPack.reasons[0]];
    expect(issuePathsOf({ ...validPack, reasons })).toEqual([['reasons', '1', 'code']]);
  });

  it('RCV-T01 TC4 refuses a pack with no reasons', () => {
    expect(issuePathsOf({ ...validPack, reasons: [] })).toEqual([['reasons']]);
  });

  it('RCV-T01 TC4 refuses a percent above 100 at its field', () => {
    const pack = { ...validPack, grossWeightTolerance: { overPercent: '101', underPercent: '2' } };
    expect(issuePathsOf(pack)).toEqual([['grossWeightTolerance', 'overPercent']]);
  });

  it('RCV-T01 TC4 refuses a percent that is not a decimal string', () => {
    const pack = { ...validPack, grossWeightTolerance: { overPercent: '2', underPercent: 'abc' } };
    expect(issuePathsOf(pack)).toEqual([['grossWeightTolerance', 'underPercent']]);
  });

  it('RCV-T01 TC4 refuses a percent with seven decimals or a negative sign', () => {
    const sevenDecimals = { overPercent: '1.0000001', underPercent: '-1' };
    const pack = { ...validPack, grossWeightTolerance: sevenDecimals };
    expect(issuePathsOf(pack)).toEqual([
      ['grossWeightTolerance', 'overPercent'],
      ['grossWeightTolerance', 'underPercent'],
    ]);
  });
});
