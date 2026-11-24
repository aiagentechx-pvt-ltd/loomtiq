import type { AuditedRow } from '@loomtiq/write';
import type { UnitLevel } from '@loomtiq/contracts';

export type UnitChangeKind = 'created' | 'moved' | 'inactive' | 'active' | 'company_moved';

export type UnitRef = { level: UnitLevel; code: string; name: string };

/**
 * The audit row that "Changes, by effective date" reads. `effective_on` is a plain business
 * date stored with the change, so the history never derives a day from the UTC instant.
 * Company and branch commands add one of these beside their own master row.
 */
export function unitChangeRow(input: {
  unitId: string;
  action: 'insert' | 'update';
  kind: UnitChangeKind;
  effectiveOn: string;
  parent?: UnitRef | null;
  previous?: UnitRef | null;
  reason?: string | null;
  extra?: readonly { field: string; before?: string | null; after?: string | null }[];
}): AuditedRow {
  return {
    entity: 'unit',
    entityId: input.unitId,
    action: input.action,
    branchId: null,
    fields: [
      ...(input.parent !== undefined ? [{ field: 'parent', after: input.parent }] : []),
      ...(input.previous ? [{ field: 'previous_parent', after: input.previous }] : []),
      ...(input.reason ? [{ field: 'reason', after: input.reason }] : []),
      ...(input.extra ?? []),
      { field: 'change', after: input.kind },
      { field: 'effective_on', after: input.effectiveOn },
    ],
  };
}
