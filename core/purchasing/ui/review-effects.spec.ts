import { describe, expect, it } from 'vitest';
import type { WaitingFigures } from './waiting-panel';
import { confirmEffects, type EffectDraft } from './review-effects';

const MOVEMENT_ID = '0199b2a0-7c31-7abc-8def-120000000009';
const NO_VISIT: WaitingFigures = { kind: 'none' };

function draftOf(
  accepted: readonly string[],
  rest: Partial<Pick<EffectDraft, 'status' | 'number' | 'movementId'>> = {},
): EffectDraft {
  return {
    status: 'draft',
    number: null,
    movementId: null,
    ...rest,
    lines: accepted.map((value) => ({ acceptedQuantity: { value, unit: 'ROLL' } })),
  };
}

function stateOf(effects: ReturnType<typeof confirmEffects>, key: string) {
  return effects.find((effect) => effect.key === key)?.state;
}

describe('what happens on confirm', () => {
  it('RCV-U10 TC3 totals the accepted quantities that will post to stock', () => {
    const effects = confirmEffects(draftOf(['40.000000', '38.000000']), NO_VISIT, []);

    const posting = effects.find((effect) => effect.key === 'posting');
    expect(posting?.state).toBe('onConfirm');
    expect(posting?.quantities).toEqual([{ value: '78', unit: 'ROLL' }]);
    expect(stateOf(effects, 'number')).toBe('onConfirm');
    expect(stateOf(effects, 'inspection')).toBe('onConfirm');
  });

  it('RCV-U10 TC4 says nothing is posted when every accepted quantity is 0', () => {
    const effects = confirmEffects(draftOf(['0.000000', '0']), NO_VISIT, []);

    expect(stateOf(effects, 'posting')).toBe('nothing');
  });

  it('RCV-U10 TC5 reads Done for the number, and for the posting only with a movement', () => {
    const confirmed = { status: 'confirmed', number: 'GRN-0001' } as const;

    const withMovement = confirmEffects(
      draftOf(['40'], { ...confirmed, movementId: MOVEMENT_ID }),
      NO_VISIT,
      [],
    );
    const withoutMovement = confirmEffects(draftOf(['40'], confirmed), NO_VISIT, []);

    expect(stateOf(withMovement, 'number')).toBe('done');
    expect(withMovement.find((effect) => effect.key === 'number')?.number).toBe('GRN-0001');
    expect(stateOf(withMovement, 'posting')).toBe('done');
    expect(stateOf(withoutMovement, 'number')).toBe('done');
    expect(stateOf(withoutMovement, 'posting')).toBe('nothing');
  });

  it('#2116 TC6 says what stays expected, and only when something is kept open', () => {
    const keptOpen = [
      { value: '4', unit: 'ROLL' },
      { value: '2', unit: 'ROLL' },
    ];
    const effects = confirmEffects(draftOf(['40']), NO_VISIT, keptOpen);

    expect(effects.find((effect) => effect.key === 'stillExpected')).toMatchObject({
      state: 'onConfirm',
      quantities: [{ value: '6', unit: 'ROLL' }],
    });
    expect(stateOf(confirmEffects(draftOf(['40']), NO_VISIT, []), 'stillExpected')).toBeUndefined();
  });

  it('RCV-U10 TC3 keeps the parts with nothing behind them as slots', () => {
    const effects = confirmEffects(draftOf(['40']), NO_VISIT, []);

    for (const key of ['claim', 'connectedSystem', 'supplierPortal', 'putAway']) {
      expect(stateOf(effects, key)).toBe('notSetUp');
    }
  });

  it('RCV-U10 TC3 lists the waiting charge only for a gate visit with terms', () => {
    const terms = { freeMinutes: 30, ratePerHour: { amount: '10', currency: 'INR' } };
    const status = (withTerms: boolean): WaitingFigures => ({
      kind: 'status',
      status: {
        expectedReceiptId: '0199b2a0-7c31-7abc-8def-120000000001',
        gateVisitId: '0199b2a0-7c31-7abc-8def-120000000002',
        gateInAt: '2026-12-01T08:00:00.000Z',
        gateOutAt: null,
        asOf: '2026-12-01T09:00:00.000Z',
        phase: 'waiting',
        terms: withTerms ? terms : null,
        waitingSeconds: 3600,
        chargeableMinutes: 30,
        amount: withTerms ? { amount: '5', currency: 'INR' } : null,
        heldStop: null,
      },
    });

    expect(stateOf(confirmEffects(draftOf(['1']), status(true), []), 'waiting')).toBe('onConfirm');
    expect(stateOf(confirmEffects(draftOf(['1']), status(false), []), 'waiting')).toBeUndefined();
    expect(stateOf(confirmEffects(draftOf(['1']), NO_VISIT, []), 'waiting')).toBeUndefined();
  });
});
