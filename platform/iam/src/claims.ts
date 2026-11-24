export class TenantMembershipError extends Error {
  constructor(count: number) {
    super(`Expected exactly one organisation, found ${count}`);
    this.name = 'TenantMembershipError';
  }
}

export function singleTenantId(organizationIds: readonly string[]): string {
  if (organizationIds.length !== 1) {
    throw new TenantMembershipError(organizationIds.length);
  }
  const organizationId = organizationIds[0];
  if (organizationId === undefined || organizationId.length === 0) {
    throw new TenantMembershipError(0);
  }
  return organizationId;
}

export function tenantClaims(tenantId: string): { tenant_id: string } {
  return { tenant_id: tenantId };
}

/** The ID token claim that carries "Keep me logged in" for the session the token belongs to. */
export const KEEP_SIGNED_IN_CLAIM = 'keep_signed_in';
