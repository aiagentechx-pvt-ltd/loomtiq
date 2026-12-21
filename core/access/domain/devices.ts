import { z } from 'zod';
import { revokeDeviceSchema, type EnrolDeviceInput } from '@loomtiq/contracts';

/**
 * The enrolment as the write pipeline sees it. The wire body names the branch `branchId`, a client
 * scope key that the pipeline strips from every body, so inside the pipeline it travels as
 * `deviceBranchId`.
 */
export const enrolCommandSchema = z.object({
  commandId: z.string(),
  deviceBranchId: z.string(),
  locationLabel: z.string().nullable(),
});
export type EnrolCommandBody = z.infer<typeof enrolCommandSchema>;

export function enrolCommandBody(input: EnrolDeviceInput): EnrolCommandBody {
  const { branchId, ...rest } = input;
  return { ...rest, deviceBranchId: branchId };
}

/** The revoke as the pipeline sees it: the wire body plus the device named in the path. */
export const revokeCommandSchema = revokeDeviceSchema.extend({ deviceId: z.uuid() });
export type RevokeCommandBody = z.infer<typeof revokeCommandSchema>;
