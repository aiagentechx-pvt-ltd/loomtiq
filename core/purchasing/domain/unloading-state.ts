import type { unloadingActions, unloadingStates } from '@loomtiq/contracts';

export type UnloadingAction = (typeof unloadingActions)[number];
export type UnloadingState = (typeof unloadingStates)[number];

export interface UnloadingFact {
  readonly action: UnloadingAction;
  readonly at: Date;
}

export interface UnloadingProgress {
  readonly state: UnloadingState;
  /** Seconds of finished stretches; a stretch still running adds nothing until the next event. */
  readonly workedSeconds: number;
  /** When the current running stretch began; null unless the state is running. */
  readonly runningSince: Date | null;
}

const MILLISECONDS_PER_SECOND = 1000;

const moves: Record<UnloadingState, Partial<Record<UnloadingAction, UnloadingState>>> = {
  not_started: { start: 'running' },
  running: { pause: 'paused', complete: 'completed' },
  paused: { resume: 'running', complete: 'completed' },
  completed: {},
};

/** The state after an action, or null when the action does not fit the state. */
export function moveUnloading(
  state: UnloadingState,
  action: UnloadingAction,
): UnloadingState | null {
  return moves[state][action] ?? null;
}

/**
 * Replays events in the order they happened. The client adds the live part of a running
 * stretch itself, from `runningSince`, so the read stays the same until the next event.
 */
export function deriveUnloading(events: readonly UnloadingFact[]): UnloadingProgress {
  let state: UnloadingState = 'not_started';
  let runningSince: Date | null = null;
  let workedMilliseconds = 0;
  for (const event of events) {
    const next = moveUnloading(state, event.action);
    if (!next) {
      throw new Error(`The stored unloading action ${event.action} does not fit state ${state}.`);
    }
    if (runningSince) {
      workedMilliseconds += event.at.getTime() - runningSince.getTime();
    }
    runningSince = next === 'running' ? event.at : null;
    state = next;
  }
  return {
    state,
    workedSeconds: Math.floor(workedMilliseconds / MILLISECONDS_PER_SECOND),
    runningSince,
  };
}
