const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface TenantTransactionContext {
  tenantId: string;
  /** Branches the verified assignment may see. Empty matches no branch-owned row. */
  branchIds: readonly string[];
  /** Companies the verified assignment may see. Empty matches no company-owned row. */
  companyIds: readonly string[];
  userId: string;
}

function assertUuid(value: string, label: string): void {
  if (!UUID.test(value)) {
    throw new Error(`${label} must be a UUID.`);
  }
}

export function assertTenantContext(context: TenantTransactionContext): void {
  assertUuid(context.tenantId, 'tenantId');
  assertUuid(context.userId, 'userId');
  for (const branchId of context.branchIds) {
    assertUuid(branchId, 'branchId');
  }
  for (const companyId of context.companyIds) {
    assertUuid(companyId, 'companyId');
  }
}
