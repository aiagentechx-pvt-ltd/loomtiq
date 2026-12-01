import {
  decideDispositionSchema,
  dispositionMessages,
  dispositionResultSchema,
} from '../src/quality-result';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const decision = { commandId: id, requestId: id, expectedRequestVersion: 1, action: 'release' };

describe('decide disposition', () => {
  it('DEMO-C1 TC5 refuses a reject with no reason, accepts a release with none, refuses hold', () => {
    const rejected = decideDispositionSchema.safeParse({ ...decision, action: 'reject' });
    expect(rejected.success).toBe(false);
    expect(rejected.error?.issues[0]?.path).toEqual(['reason']);
    expect(rejected.error?.issues[0]?.message).toBe(dispositionMessages.rejectNeedsReason);
    expect(decideDispositionSchema.safeParse(decision).success).toBe(true);
    expect(decideDispositionSchema.safeParse({ ...decision, action: 'hold' }).success).toBe(false);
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
});
