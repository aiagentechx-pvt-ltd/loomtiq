import { z } from 'zod';
import { identityCheckSchema, type InviteSupplierUserInput } from '@loomtiq/contracts';

/**
 * A supplier login is `<supplier code>.<name>`, compared ignoring case as IAM compares login IDs
 * (ADR-0031 Q4). The name after the dot must not be empty.
 */
export function loginStartsWithSupplierCode(loginId: string, supplierCode: string): boolean {
  const prefix = `${supplierCode.toLowerCase()}.`;
  const login = loginId.toLowerCase();
  return login.startsWith(prefix) && login.length > prefix.length;
}

/** The first key a role holds that is not in the allowed list, or null when it holds only allowed keys. */
export function firstKeyOutside(
  held: readonly string[],
  allowed: readonly string[],
): string | null {
  return held.find((key) => !allowed.includes(key)) ?? null;
}

/**
 * The invitation as the write pipeline sees it. The wire body names its branches `branchIds`, a client
 * scope key that the pipeline strips from every body, so inside the pipeline they travel as `branches`.
 */
export const inviteCommandSchema = z.object({
  commandId: z.string(),
  partyId: z.string(),
  loginId: z.string(),
  displayName: z.string(),
  roleId: z.string(),
  branches: z.array(z.string()),
  defaultBranchId: z.string(),
  identityCheck: identityCheckSchema,
});
export type InviteCommandBody = z.infer<typeof inviteCommandSchema>;

export function inviteCommandBody(input: InviteSupplierUserInput): InviteCommandBody {
  const { branchIds, ...rest } = input;
  return { ...rest, branches: branchIds };
}
