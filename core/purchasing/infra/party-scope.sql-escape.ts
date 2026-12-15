import { escapeIdentifier } from 'pg';
import type { PartyScope, SupplierWrites } from './party-scope';

// Names here are typed constants from party-scope.ts, not input, so this helper skips assertPostgresIdentifier and only quotes.

const BREAKPOINT = '--> statement-breakpoint';

/** Read once per statement: the subselect makes it an InitPlan, not a call per row. */
const SESSION_SUPPLIER = '(select access.session_party_id())';
const NO_SUPPLIER = `${SESSION_SUPPLIER} is null`;

/**
 * Four restrictive policies on one purchasing table, one per command, all named `party_scope_*`.
 * PostgreSQL ANDs them with `tenant_isolation`, so they only narrow what a session sees.
 * A session with no supplier passes every one. A supplier session passes only what its kind
 * and `supplierWrites` allow (ADR-0031 D4).
 *
 * `lock` lets a supplier's `select ... for update` pass (PostgreSQL checks the update policy's
 * `using` for a lock) while `with check` refuses any change.
 */
export function partyScopeSql(scope: PartyScope): string {
  const table = `${escapeIdentifier('purchasing')}.${escapeIdentifier(scope.table)}`;
  const visible = visibleTo(scope);
  const writes: SupplierWrites = scope.kind === 'closed' ? 'none' : scope.supplierWrites;
  const lockable = writes === 'none' ? NO_SUPPLIER : visible;
  const changed = writes === 'all' ? visible : NO_SUPPLIER;
  const policy = (command: string, clauses: string[]): string =>
    [
      `create policy ${escapeIdentifier(`party_scope_${command}`)} on ${table}`,
      '  as restrictive',
      `  for ${command}`,
      '  to public',
      ...clauses,
    ].join('\n');
  return [
    policy('select', [`  using (${visible});`]),
    policy('insert', [`  with check (${changed});`]),
    policy('update', [`  using (${lockable})`, `  with check (${changed});`]),
    policy('delete', [`  using (${changed});`]),
  ].join(`\n${BREAKPOINT}\n`);
}

function visibleTo(scope: PartyScope): string {
  switch (scope.kind) {
    case 'own':
      return `${NO_SUPPLIER} or ${escapeIdentifier('supplier_id')} = ${SESSION_SUPPLIER}`;
    case 'follows': {
      const child = `${escapeIdentifier(scope.table)}.${escapeIdentifier(scope.foreignKey)}`;
      const parent = `${escapeIdentifier('purchasing')}.${escapeIdentifier(scope.parent)}`;
      return `${NO_SUPPLIER} or exists (select 1 from ${parent} as parent_row where parent_row.${escapeIdentifier('id')} = ${child})`;
    }
    case 'closed':
      return NO_SUPPLIER;
    default: {
      const unknown: never = scope;
      throw new Error(`Unknown party scope ${JSON.stringify(unknown)}.`);
    }
  }
}
