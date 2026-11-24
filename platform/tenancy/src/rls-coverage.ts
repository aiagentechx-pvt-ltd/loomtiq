export interface PolicyInspection {
  name: string;
  permissive: boolean;
  command: 'ALL' | 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';
  usingExpr: string | null;
  checkExpr: string | null;
}

export interface TableInspection {
  schema: string;
  table: string;
  enabled: boolean;
  forced: boolean;
  policies: PolicyInspection[];
}

export interface RlsFailure {
  schema: string;
  table: string;
  reasons: string[];
}

const READ_COMMANDS = new Set<PolicyInspection['command']>(['ALL', 'SELECT', 'UPDATE', 'DELETE']);
const WRITE_COMMANDS = new Set<PolicyInspection['command']>(['ALL', 'INSERT', 'UPDATE']);

function referencesTenant(expression: string | null): boolean {
  return expression !== null && expression.includes('app.tenant_id');
}

/**
 * A table passes when row level security is enabled and forced, and every
 * permissive policy restricts the command it applies to with `app.tenant_id`.
 * A permissive `USING (true)` fails even beside a stricter policy, because
 * permissive policies are OR-ed.
 */
export function evaluateRlsCoverage(tables: readonly TableInspection[]): RlsFailure[] {
  const failures: RlsFailure[] = [];
  for (const table of tables) {
    const reasons: string[] = [];
    if (!table.enabled) {
      reasons.push('row level security is not enabled');
    }
    if (!table.forced) {
      reasons.push('row level security is not forced');
    }
    if (table.policies.length === 0) {
      reasons.push('no policy');
    } else if (
      !table.policies.some(
        (policy) => referencesTenant(policy.usingExpr) || referencesTenant(policy.checkExpr),
      )
    ) {
      reasons.push('no tenant policy');
    }
    for (const policy of table.policies) {
      if (!policy.permissive) {
        continue;
      }
      if (READ_COMMANDS.has(policy.command) && !referencesTenant(policy.usingExpr)) {
        reasons.push(`permissive policy ${policy.name} does not restrict reads to the tenant`);
      }
      const writeExpr = policy.checkExpr ?? policy.usingExpr;
      if (WRITE_COMMANDS.has(policy.command) && !referencesTenant(writeExpr)) {
        reasons.push(`permissive policy ${policy.name} does not restrict writes to the tenant`);
      }
    }
    if (reasons.length > 0) {
      failures.push({ schema: table.schema, table: table.table, reasons });
    }
  }
  return failures;
}
