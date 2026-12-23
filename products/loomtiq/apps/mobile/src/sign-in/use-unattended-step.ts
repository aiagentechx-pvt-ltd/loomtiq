import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { MILLISECONDS_PER_MINUTE } from './idle-timer';

export interface UnattendedStepInput {
  idleMinutes: number;
  /** Any value that changes as the person gets on: each change gives the full time again. */
  progress: unknown;
  /** A call is running: its answer decides where the person goes. */
  paused?: boolean;
  onLeave: () => void;
}

/** Leaves a step of the sign-in that nobody finishes, so the next person does not land in it. */
export function useUnattendedStep(input: UnattendedStepInput): void {
  const { idleMinutes, progress, paused = false, onLeave } = input;
  const latestOnLeave = useRef(onLeave);
  latestOnLeave.current = onLeave;
  useEffect(() => {
    if (paused) {
      return undefined;
    }
    const idleTime = idleMinutes * MILLISECONDS_PER_MINUTE;
    const leavesAt = Date.now() + idleTime;
    const timer = setTimeout(() => latestOnLeave.current(), idleTime);
    // The timer stands still while the handheld sleeps.
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active' && Date.now() >= leavesAt) {
        latestOnLeave.current();
      }
    });
    return () => {
      clearTimeout(timer);
      appState.remove();
    };
  }, [idleMinutes, progress, paused]);
}
