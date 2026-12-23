import { useEffect, useRef } from 'react';

const MILLISECONDS_PER_MINUTE = 60_000;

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
    const timer = setTimeout(() => latestOnLeave.current(), idleMinutes * MILLISECONDS_PER_MINUTE);
    return () => clearTimeout(timer);
  }, [idleMinutes, progress, paused]);
}
