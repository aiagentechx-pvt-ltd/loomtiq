import { planFlowSwitch } from '../domain/flow-switch';

const switchedOnAt = new Date('2026-12-21T10:00:00Z');
const at = new Date('2026-12-22T10:00:00Z');

describe('the plan of a flow switch', () => {
  it.each([
    { from: 'off', to: 'on' },
    { from: 'off', to: 'paused' },
  ] as const)('#494 TC4 gives a new instant from $from to $to', ({ from, to }) => {
    expect(planFlowSwitch({ state: from, switchedOnAt }, { state: to, at })).toEqual({
      switchedOnAt: at,
      needsAdapter: true,
    });
  });

  it.each([
    { from: 'paused', to: 'on', needsAdapter: true },
    { from: 'on', to: 'on', needsAdapter: true },
    { from: 'on', to: 'paused', needsAdapter: false },
    { from: 'on', to: 'off', needsAdapter: false },
    { from: 'paused', to: 'off', needsAdapter: false },
    { from: 'off', to: 'off', needsAdapter: false },
  ] as const)('#494 TC4 keeps the instant from $from to $to', ({ from, to, needsAdapter }) => {
    expect(planFlowSwitch({ state: from, switchedOnAt }, { state: to, at })).toEqual({
      switchedOnAt,
      needsAdapter,
    });
  });

  it('#494 TC4 needs the adapter for a flow that was never stored', () => {
    expect(planFlowSwitch(undefined, { state: 'off', at })).toEqual({
      switchedOnAt: null,
      needsAdapter: true,
    });
  });
});
