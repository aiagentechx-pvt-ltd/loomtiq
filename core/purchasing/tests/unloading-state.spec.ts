import { unloadingActions, unloadingStates } from '@loomtiq/contracts';
import { deriveUnloading, moveUnloading, type UnloadingState } from '../domain/unloading-state';

const allowed: readonly [UnloadingState, (typeof unloadingActions)[number], UnloadingState][] = [
  ['not_started', 'start', 'running'],
  ['running', 'pause', 'paused'],
  ['paused', 'resume', 'running'],
  ['running', 'complete', 'completed'],
  ['paused', 'complete', 'completed'],
];

function minutesPast(minutes: number): Date {
  return new Date(Date.UTC(2026, 11, 1, 8, minutes));
}

describe('unloading state', () => {
  it.each(allowed)('#65 TC1 moves from %s by %s to %s', (from, action, to) => {
    expect(moveUnloading(from, action)).toBe(to);
  });

  it('#65 TC1 refuses every move that is not allowed', () => {
    const refused = unloadingStates.flatMap((state) =>
      unloadingActions
        .filter((action) => moveUnloading(state, action) === null)
        .map((action) => `${state}:${action}`),
    );
    expect(refused).toHaveLength(unloadingStates.length * unloadingActions.length - allowed.length);
    expect(refused).toContain('not_started:pause');
    expect(refused).toContain('completed:start');
    expect(refused).toContain('running:resume');
  });

  it('#65 TC1 leaves out the paused time from the worked seconds', () => {
    const progress = deriveUnloading([
      { action: 'start', at: minutesPast(0) },
      { action: 'pause', at: minutesPast(10) },
      { action: 'resume', at: minutesPast(30) },
      { action: 'complete', at: minutesPast(40) },
    ]);
    expect(progress).toEqual({ state: 'completed', workedSeconds: 1200, runningSince: null });
  });

  it('#65 TC1 reports the running stretch start and counts nothing beyond the last event', () => {
    const progress = deriveUnloading([
      { action: 'start', at: minutesPast(0) },
      { action: 'pause', at: minutesPast(10) },
      { action: 'resume', at: minutesPast(30) },
    ]);
    expect(progress).toEqual({
      state: 'running',
      workedSeconds: 600,
      runningSince: minutesPast(30),
    });
  });

  it('#65 TC1 starts from not started with no events', () => {
    expect(deriveUnloading([])).toEqual({
      state: 'not_started',
      workedSeconds: 0,
      runningSince: null,
    });
  });
});
