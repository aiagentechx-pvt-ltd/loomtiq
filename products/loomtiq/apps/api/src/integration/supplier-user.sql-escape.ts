import { Client } from 'pg';
import { uuidv7 } from '@loomtiq/db';

export interface SupplierUserInput {
  readonly adminUrl: string;
  readonly tenantId: string;
  readonly loginId: string;
  readonly partyId: string;
  readonly branchId: string;
  readonly roleCode: string;
}

/**
 * A supplier user as the invitation makes it, written as the database owner: kind `supplier`, its
 * supplier party, and the seeded role at one branch. Returns the new user's id.
 */
export async function insertSupplierUser(input: SupplierUserInput): Promise<string> {
  const id = uuidv7();
  const connection = new Client({ connectionString: input.adminUrl });
  await connection.connect();
  try {
    const roles = await connection.query<{ id: string }>(
      'select id from access.role where tenant_id = $1 and code = $2',
      [input.tenantId, input.roleCode],
    );
    const role = roles.rows[0];
    if (!role) {
      throw new Error(`The tenant has no role ${input.roleCode}.`);
    }
    await connection.query(
      `insert into access.app_user (id, tenant_id, employee_code, employee_code_key, display_name,
         created_by, updated_by, user_kind, party_id)
       values ($1, $2, $3, lower($3), $4, $1, $1, 'supplier', $5)`,
      [id, input.tenantId, input.loginId, `Name of ${input.loginId}`, input.partyId],
    );
    await connection.query(
      `insert into access.scope_assignment (id, tenant_id, user_id, role_id, level, branch_id, created_by, updated_by)
       values ($1, $2, $3, $4, 'branch', $5, $3, $3)`,
      [uuidv7(), input.tenantId, id, role.id, input.branchId],
    );
    return id;
  } finally {
    await connection.end();
  }
}
