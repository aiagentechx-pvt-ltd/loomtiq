import { permissionKey } from '@loomtiq/auth';
import { withScopedTransaction } from '@loomtiq/tenancy';
import {
  parentLevelOf,
  unitParentOptionsQuerySchema,
  unitParentOptionsSchema,
  type UnitParentOptions,
} from '@loomtiq/contracts';
import { fieldsFromIssues, WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { decodeUnitCursor, encodeUnitCursor } from '../domain/unit-cursor';
import { orgUnitView } from '../domain/permissions';
import { pageUnitParentCandidates } from '../infra/unit-parent-candidates';
import { unitPathsAsOf } from '../infra/unit-path-queries';
import type { OrgCaller } from './records';
import { assertCorporate, visibleSteps } from './unit';
import { utcDate } from './unit-sync';

const VIEW = permissionKey(orgUnitView);

type ParsedQuery = ReturnType<typeof unitParentOptionsQuerySchema.parse>;

/** A query that does not fit is WRITE-001 with the fields, never a server error. */
function parseQuery(query: unknown): ParsedQuery {
  const checked = unitParentOptionsQuerySchema.safeParse(query);
  if (!checked.success) {
    throw refusal(fieldsFromIssues(checked.error.issues));
  }
  if (checked.data.search?.includes('\0')) {
    throw refusal([{ field: 'search', message: 'The search text is not valid.' }]);
  }
  return checked.data;
}

function refusal(fields: { field: string; message: string }[]): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields,
  });
}

/**
 * One page of the active parents a unit at `level` may sit under on a date, each with its path for
 * the hint. The company filter is part of the query, so a page is never short because of it. The
 * paths of the whole page are read together.
 */
export async function listUnitParentOptions(
  caller: OrgCaller,
  query: unknown,
): Promise<UnitParentOptions> {
  assertCorporate(caller.auth, VIEW);
  const parsed = parseQuery(query);
  const asOf = parsed.asOf ?? utcDate(new Date());
  const parentLevel = parentLevelOf(parsed.level);
  if (!parentLevel) {
    throw new Error('A level that has a parent picker always has a parent level.');
  }
  const after = decodeUnitCursor(parsed.pageToken);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const found = await pageUnitParentCandidates(tx, {
      level: parentLevel,
      asOf,
      search: parsed.search,
      company: parsed.companyId === undefined ? undefined : { companyId: parsed.companyId, asOf },
      after,
      limit: parsed.pageSize + 1,
    });
    const page = found.slice(0, parsed.pageSize);
    const paths = await unitPathsAsOf(
      tx,
      page.map((row) => row.id),
      asOf,
    );
    const last = page[page.length - 1];
    return unitParentOptionsSchema.parse({
      level: parsed.level,
      parentLevel,
      rows: page.map((row) => ({
        id: row.id,
        level: row.level,
        code: row.displayCode ?? '',
        name: row.displayName ?? '',
        path: [...visibleSteps(paths.get(row.id) ?? [])].reverse().slice(0, -1),
      })),
      nextPageToken:
        found.length > parsed.pageSize && last !== undefined
          ? encodeUnitCursor({ lowerCode: last.sortCode, unitId: last.id })
          : null,
    });
  });
}
