import { z } from 'zod';
import type { IssueBadgeInput, RevokeBadgeInput } from '@loomtiq/contracts';

/**
 * The commands as the write pipeline sees them. The wire body names the person `userId`, a client
 * scope key that the pipeline strips from every body, so inside the pipeline it travels as `personId`.
 */
export const badgeCommandSchema = z.object({ commandId: z.string(), personId: z.uuid() });
export type BadgeCommandBody = z.infer<typeof badgeCommandSchema>;

export function badgeCommandBody(input: IssueBadgeInput | RevokeBadgeInput): BadgeCommandBody {
  return { commandId: input.commandId, personId: input.userId };
}

/** What the receipt keeps of a revoke. */
export const revokedBadgeSchema = z.object({
  userId: z.uuid(),
  revokedAt: z.iso.datetime(),
});
export type RevokedBadge = z.infer<typeof revokedBadgeSchema>;
