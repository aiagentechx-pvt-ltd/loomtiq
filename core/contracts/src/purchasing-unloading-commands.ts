import { z } from 'zod';
import { commandId, commandIdEnvelope } from './inventory-commands';
import { reason } from './purchasing-commands';
import { count, id } from './purchasing-refs';
import { unloadingActions, unloadingStates } from './purchasing-unloading';

const unloadingMessages = {
  pauseNeedsReason: 'A pause needs a reason.',
  reasonOnlyForPause: 'Only a pause takes a reason.',
};

/** Events are append-only, so there is no version: the unloading state is the guard. */
export const recordUnloadingSchema = z
  .object({
    ...commandIdEnvelope,
    goodsReceiptId: id,
    action: z.enum(unloadingActions),
    /** The pause reason, free text. */
    reason: reason.nullable().default(null),
  })
  .refine((command) => command.action !== 'pause' || command.reason !== null, {
    message: unloadingMessages.pauseNeedsReason,
    path: ['reason'],
  })
  .refine((command) => command.action === 'pause' || command.reason === null, {
    message: unloadingMessages.reasonOnlyForPause,
    path: ['reason'],
  });

export const unloadingResultSchema = z.object({
  commandId,
  goodsReceiptId: id,
  state: z.enum(unloadingStates),
  workedSeconds: count,
});

export type RecordUnloadingInput = z.infer<typeof recordUnloadingSchema>;
export type UnloadingResult = z.infer<typeof unloadingResultSchema>;
