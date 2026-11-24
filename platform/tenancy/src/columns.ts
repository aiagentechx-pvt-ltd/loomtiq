import { uuid } from 'drizzle-orm/pg-core';

/**
 * Branch-owned rows store the branch. The company is derived from it and is not
 * a column. Pair with `standardColumns()` from `@loomtiq/db`.
 */
export function branchScopeColumns() {
  return {
    branchId: uuid('branch_id').notNull(),
  };
}

/** Company-owned rows have no branch. They store the company. */
export function companyScopeColumns() {
  return {
    companyId: uuid('company_id').notNull(),
  };
}
