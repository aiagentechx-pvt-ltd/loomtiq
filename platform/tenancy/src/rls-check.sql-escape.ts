import { ignoreAdminShutdown } from '@loomtiq/db';
import { Pool } from 'pg';
import {
  evaluateRlsCoverage,
  type PolicyInspection,
  type RlsFailure,
  type TableInspection,
} from './rls-coverage';

/** Migration journal from platform/db. It has no tenant column and the app role has no privileges. */
export const JOURNAL_TABLE = 'schema_migration';

export interface RlsCoverage {
  schemas: number;
  tables: number;
}

export class RlsCoverageError extends Error {
  readonly failures: readonly RlsFailure[];

  constructor(failures: readonly RlsFailure[]) {
    super(formatFailures(failures));
    this.name = 'RlsCoverageError';
    this.failures = failures;
  }
}

interface InspectionRow {
  schema_name: string;
  table_name: string;
  enabled: boolean;
  forced: boolean;
  policy_name: string | null;
  permissive: boolean | null;
  command: string | null;
  using_expr: string | null;
  check_expr: string | null;
}

/**
 * Fails when a module schema is missing or a table in those schemas lacks
 * enabled and forced row level security or a tenant policy. `schema_migration`
 * is exempt. Connect as the migration user so a missing grant cannot hide a table.
 */
export async function assertRlsCoverage(
  connectionString: string,
  schemas: readonly string[],
): Promise<RlsCoverage> {
  if (schemas.length === 0) {
    throw new Error(
      'No module schemas to check. Expected infra/migration.json under the workspace.',
    );
  }
  const pool = ignoreAdminShutdown(new Pool({ connectionString, max: 1 }));
  try {
    const missing = await missingSchemas(pool, schemas);
    if (missing.length > 0) {
      throw new Error(
        `Schema not found: ${missing.join(', ')}. Run db:migrate before the RLS check.`,
      );
    }
    const tables = await loadTables(pool, schemas);
    const failures = evaluateRlsCoverage(tables);
    if (failures.length > 0) {
      throw new RlsCoverageError(failures);
    }
    return { schemas: schemas.length, tables: tables.length };
  } finally {
    await pool.end();
  }
}

async function missingSchemas(pool: Pool, schemas: readonly string[]): Promise<string[]> {
  const result = await pool.query<{ name: string }>(
    `select requested.name
     from unnest($1::text[]) as requested(name)
     left join pg_namespace n on n.nspname = requested.name
     where n.oid is null
     order by requested.name`,
    [schemas],
  );
  return result.rows.map((row) => row.name);
}

async function loadTables(pool: Pool, schemas: readonly string[]): Promise<TableInspection[]> {
  const result = await pool.query<InspectionRow>(
    `select
       n.nspname as schema_name,
       c.relname as table_name,
       c.relrowsecurity as enabled,
       c.relforcerowsecurity as forced,
       p.polname as policy_name,
       p.polpermissive as permissive,
       p.polcmd as command,
       pg_get_expr(p.polqual, p.polrelid) as using_expr,
       pg_get_expr(p.polwithcheck, p.polrelid) as check_expr
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
     left join pg_policy p on p.polrelid = c.oid
     where c.relkind in ('r', 'p')
       and n.nspname = any($1::text[])
       and c.relname <> $2
     order by n.nspname, c.relname, p.polname`,
    [schemas, JOURNAL_TABLE],
  );
  const grouped = new Map<string, TableInspection>();
  for (const row of result.rows) {
    const key = `${row.schema_name}.${row.table_name}`;
    let table = grouped.get(key);
    if (!table) {
      table = {
        schema: row.schema_name,
        table: row.table_name,
        enabled: row.enabled,
        forced: row.forced,
        policies: [],
      };
      grouped.set(key, table);
    }
    if (row.policy_name && row.command) {
      table.policies.push({
        name: row.policy_name,
        permissive: row.permissive === true,
        command: commandOf(row.command),
        usingExpr: row.using_expr,
        checkExpr: row.check_expr,
      });
    }
  }
  return [...grouped.values()];
}

function commandOf(polcmd: string): PolicyInspection['command'] {
  switch (polcmd) {
    case '*':
      return 'ALL';
    case 'r':
      return 'SELECT';
    case 'a':
      return 'INSERT';
    case 'w':
      return 'UPDATE';
    case 'd':
      return 'DELETE';
    default:
      throw new Error(`Unknown policy command ${polcmd}.`);
  }
}

function formatFailures(failures: readonly RlsFailure[]): string {
  if (failures.length === 0) {
    return 'Row-level security check failed.';
  }
  const lines = failures.map(
    (failure) => `- ${failure.schema}.${failure.table}: ${failure.reasons.join('; ')}`,
  );
  return `Row-level security check failed:\n${lines.join('\n')}`;
}
