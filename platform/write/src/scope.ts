/**
 * Keys a client must not use to choose tenant, organisation, actor, or audit
 * columns. `version` stays: an update sends the version from the read.
 */
export const CLIENT_SCOPE_KEYS = [
  'tenantId',
  'tenant_id',
  'companyId',
  'company_id',
  'companyIds',
  'branchId',
  'branch_id',
  'branchIds',
  'userId',
  'createdBy',
  'createdAt',
  'updatedBy',
  'updatedAt',
] as const;

export function stripClientScope(body: unknown): unknown {
  if (!isRecord(body)) {
    return body;
  }
  const blocked = new Set<string>(CLIENT_SCOPE_KEYS);
  const copy: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (!blocked.has(key)) {
      copy[key] = value;
    }
  }
  return copy;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
