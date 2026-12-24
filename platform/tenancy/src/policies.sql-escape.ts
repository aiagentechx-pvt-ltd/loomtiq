import { escapeIdentifier } from 'pg';
import { assertPostgresIdentifier } from './identifiers';

export type RowOwnership = 'branch' | 'company' | 'tenant';

const BREAKPOINT = '--> statement-breakpoint';

/**
 * ENABLE and FORCE row level security, plus one `tenant_isolation` policy.
 * Branch rows match tenant and `branch_id` (no company column). Company rows match
 * tenant and `company_id`. Tenant rows match `tenant_id` only.
 *
 * A missing setting and the post-commit empty string both match nothing.
 * `nullif` keeps `''::uuid` from throwing.
 */
export function rowLevelSecuritySql(options: {
  schema: string;
  table: string;
  ownership: RowOwnership;
}): string {
  const schema = quoteIdentifier(options.schema, 'schema');
  const table = quoteIdentifier(options.table, 'table');
  const policy = quoteIdentifier('tenant_isolation', 'policy');
  const qualified = `${schema}.${table}`;
  const predicate = predicateFor(options.ownership);
  return [
    `alter table ${qualified} enable row level security;`,
    `alter table ${qualified} force row level security;`,
    [
      `create policy ${policy} on ${qualified}`,
      '  as permissive',
      '  for all',
      '  to public',
      `  using (${predicate})`,
      `  with check (${predicate});`,
    ].join('\n'),
  ].join(`\n${BREAKPOINT}\n`);
}

function quoteIdentifier(value: string, label: string): string {
  assertPostgresIdentifier(value, label);
  return escapeIdentifier(value);
}

function predicateFor(ownership: RowOwnership): string {
  const tenant = `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid`;
  switch (ownership) {
    case 'branch':
      return `${tenant} and branch_id = any (${uuidList('app.branch_ids')})`;
    case 'company':
      return `${tenant} and company_id = any (${uuidList('app.company_ids')})`;
    case 'tenant':
      return tenant;
    default: {
      const unknown: never = ownership;
      throw new Error(`Unknown row ownership ${JSON.stringify(unknown)}.`);
    }
  }
}

/**
 * The ids of a list setting, read in a subselect, so that PostgreSQL splits the list once for each
 * statement and not again for every row it filters. The tenant stays outside one on purpose: the
 * planner uses its value to judge how many rows that tenant has, and a subselect would hide it (#531).
 */
function uuidList(setting: 'app.branch_ids' | 'app.company_ids'): string {
  return `(select coalesce(string_to_array(nullif(current_setting('${setting}', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]`;
}
