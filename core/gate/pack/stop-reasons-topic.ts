import { gateStopReasonCode } from '@loomtiq/contracts';
import { z } from 'zod';

/** One reason a vehicle is held or turned away: its code, and the key of the words a screen shows. */
const gateStopReasonEntrySchema = z.object({
  code: gateStopReasonCode,
  messageKey: z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/, 'Message key is dotted words.'),
  /** True when the guard must also write a note, because the reason alone says too little. */
  noteRequired: z.boolean().default(false),
});

/** The pack topic `stop-reasons`: why the gate may hold a vehicle or turn it away (ADR-0025 G3). */
export const gateStopReasonsPackSchema = z.object({
  reasons: z
    .array(gateStopReasonEntrySchema)
    .min(1, 'Reasons must list at least one reason.')
    .superRefine((reasons, ctx) => {
      const codes = reasons.map(({ code }) => code);
      codes.forEach((code, index) => {
        if (codes.indexOf(code) === index) return;
        const message = `Reason "${code}" is listed more than once.`;
        ctx.addIssue({ code: 'custom', path: [index], message });
      });
    }),
});

/** The pack topics gate declares, by the name of the file in the pack's `gate/` folder. */
export const gatePackTopics = { 'stop-reasons': gateStopReasonsPackSchema };

export type GateStopReasonEntry = z.infer<typeof gateStopReasonEntrySchema>;
