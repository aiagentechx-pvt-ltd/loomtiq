import { appendAudits, type AuditChange, type AuditField } from '@loomtiq/audit';
import type { AppDatabase } from '@loomtiq/db';
import type { AuditedRow, Overwrite } from './pipeline';
import type { WriteOutcome } from './outcome';
import { writeOutcome } from './outcome';
import type { WhereUsedHit } from './where-used';

/** Append each audited row, adding write_outcome (and first-row extras for executeWrite). */
export async function appendAuditedRows(
  tx: AppDatabase,
  audit: {
    readonly module: string;
    readonly rows: readonly AuditedRow[];
    readonly extras?: {
      readonly existing: boolean;
      readonly overwritten: readonly Overwrite[];
      readonly whereUsed: readonly WhereUsedHit[];
    };
  },
): Promise<void> {
  if (audit.rows.length === 0) {
    throw new Error('A write command must audit at least one row.');
  }
  const extras = audit.extras;
  const chosen = extras ? writeOutcome(extras.existing, extras.overwritten.length) : 'created';
  const changes: AuditChange[] = [];
  for (const [index, row] of audit.rows.entries()) {
    const outcome =
      extras && index === 0 && extras.overwritten.length > 0
        ? 'overwritten'
        : (row.outcome ?? chosen);
    const fields = withOverwrites(
      row.fields,
      extras && index === 0 ? extras.overwritten : [],
    );
    const warning = extras && index === 0 ? whereUsedAudit(extras.whereUsed) : [];
    changes.push({
      module: audit.module,
      entity: row.entity,
      entityId: row.entityId,
      action: row.action,
      branchId: row.branchId,
      fields: [...fields, ...warning, { field: 'write_outcome', after: outcome satisfies WriteOutcome }],
    });
  }
  await appendAudits(tx, changes);
}

function whereUsedAudit(hits: readonly WhereUsedHit[]): readonly AuditField[] {
  const warnings = hits.filter((hit) => hit.severity === 'warn');
  if (warnings.length === 0) {
    return [];
  }
  return [
    {
      field: 'where_used',
      after: warnings.map((hit) => `${hit.providerId}:${hit.count}`).join(','),
    },
  ];
}

function withOverwrites(
  fields: readonly AuditField[],
  overwritten: readonly Overwrite[],
): AuditField[] {
  const byName = new Map<string, AuditField>();
  for (const field of fields) {
    byName.set(field.field, field);
  }
  for (const change of overwritten) {
    if (change.submitted === undefined && change.stored === undefined) {
      continue;
    }
    byName.set(change.field, {
      field: change.field,
      before: change.submitted,
      after: change.stored,
    });
  }
  return [...byName.values()];
}
