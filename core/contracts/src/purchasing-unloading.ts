import { z } from 'zod';
import { count, person } from './purchasing-refs';

export const unloadingActions = ['start', 'pause', 'resume', 'complete'] as const;
export const unloadingStates = ['not_started', 'running', 'paused', 'completed'] as const;

export const unloadingEventSchema = z.object({
  action: z.enum(unloadingActions),
  at: z.iso.datetime(),
  /** Set for a pause, null for the other actions. */
  reason: z.string().nullable(),
  by: person,
});

export const unloadingSchema = z.object({
  state: z.enum(unloadingStates),
  workedSeconds: count,
  /** When the running stretch began; null unless the state is running. */
  runningSince: z.iso.datetime().nullable(),
  events: z.array(unloadingEventSchema),
});

export type UnloadingEvent = z.infer<typeof unloadingEventSchema>;
export type Unloading = z.infer<typeof unloadingSchema>;
