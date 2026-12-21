import { and, asc, eq, gt, ilike, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import type { UnitLevel } from '@loomtiq/contracts';
import type { UnitCursor } from '../domain/unit-cursor';
import { branch, company, unit } from './schema';
import { unitIsUnderCompany, type UnitsUnderCompany } from './unit-path-queries';
import { displayColumns, toView, type UnitView } from './unit-repository';

const lowerDisplayCode = sql<string>`lower(coalesce(${unit.code}, ${company.code}, ${branch.code}))`;

/** A parent candidate with the lower-case code the page is ordered by. */
export interface UnitCandidate extends UnitView {
  sortCode: string;
}

export interface UnitCandidateFilter {
  readonly level: UnitLevel;
  readonly asOf: string;
  readonly search: string | undefined;
  /** Only units under this company, for a company filter. */
  readonly company: Omit<UnitsUnderCompany, 'level'> | undefined;
  readonly after: UnitCursor | undefined;
  readonly limit: number;
}

/** `%`, `_` and `\` in a search term match themselves. */
function escapeLikeTerm(term: string): string {
  return term.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function matchesSearch(search: string): SQL | undefined {
  const pattern = `%${escapeLikeTerm(search)}%`;
  return or(
    ilike(sql`coalesce(${unit.code}, ${company.code}, ${branch.code})`, pattern),
    ilike(sql`coalesce(${unit.name}, ${company.name}, ${branch.name})`, pattern),
  );
}

function comesAfter(cursor: UnitCursor): SQL | undefined {
  return or(
    gt(lowerDisplayCode, cursor.lowerCode),
    and(eq(lowerDisplayCode, cursor.lowerCode), gt(unit.id, cursor.unitId)),
  );
}

/**
 * Units of one level that are not hidden and are active on a date, by lower-case code then id.
 * The caller asks for one row past the page, to know whether another page follows.
 */
export async function pageUnitParentCandidates(
  tx: AppDatabase,
  filter: UnitCandidateFilter,
): Promise<UnitCandidate[]> {
  const rows = await tx
    .select({ row: unit, ...displayColumns, sortCode: lowerDisplayCode })
    .from(unit)
    .leftJoin(company, eq(company.id, unit.id))
    .leftJoin(branch, eq(branch.id, unit.id))
    .where(
      and(
        eq(unit.level, filter.level),
        eq(unit.hidden, false),
        lte(unit.activeFrom, filter.asOf),
        or(isNull(unit.inactiveFrom), gt(unit.inactiveFrom, filter.asOf)),
        filter.company === undefined
          ? undefined
          : unitIsUnderCompany(tx, { ...filter.company, level: filter.level }),
        filter.search === undefined ? undefined : matchesSearch(filter.search),
        filter.after === undefined ? undefined : comesAfter(filter.after),
      ),
    )
    .orderBy(asc(lowerDisplayCode), asc(unit.id))
    .limit(filter.limit);
  return rows.map((found) => ({
    ...toView(found.row, found.displayCode, found.displayName),
    sortCode: found.sortCode,
  }));
}
