import { and, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { unitLevels } from '@loomtiq/contracts';
import type { UnitPathNode } from '../../application/unit-tree';
import { unitLink } from '../../infra/schema';
import { findUnit, type UnitView } from '../../infra/unit-repository';

/**
 * The first implementation of the as-of reads, one statement per step. It is kept only as the
 * reference the single-statement queries in `infra/hierarchy.sql-escape.ts` are compared with.
 */

export async function referenceUnitPath(
  tx: AppDatabase,
  unitId: string,
  asOf: string,
): Promise<UnitPathNode[]> {
  const path: UnitPathNode[] = [];
  let current: UnitView | null = await findUnit(tx, unitId);
  for (let step = 0; current && step < unitLevels.length; step += 1) {
    path.push({
      id: current.id,
      level: current.level,
      code: current.displayCode,
      name: current.displayName,
      hidden: current.hidden,
    });
    const link = await findLinkAt(tx, current.id, asOf);
    current = link ? await findUnit(tx, link.parentId) : null;
  }
  return path;
}

export async function referenceBranchesUnder(
  tx: AppDatabase,
  unitId: string,
  asOf: string,
): Promise<string[]> {
  const root = await findUnit(tx, unitId);
  if (!root) {
    return [];
  }
  if (root.level === 'branch') {
    return [root.id];
  }
  const branches = new Set<string>();
  let frontier = [root.id];
  for (let step = 0; frontier.length > 0 && step < unitLevels.length; step += 1) {
    const links = await listChildLinksAt(tx, frontier, asOf);
    frontier = [];
    for (const link of links) {
      if (link.childLevel === 'branch') {
        branches.add(link.childId);
      } else {
        frontier.push(link.childId);
      }
    }
  }
  return [...branches].sort();
}

/** A link applies on a date when valid_from <= date and it is open or valid_to > date. */
function appliesOn(date: string) {
  return and(
    lte(unitLink.validFrom, date),
    or(isNull(unitLink.validTo), gt(unitLink.validTo, date)),
  );
}

/** The link that applies to a child on a date. */
async function findLinkAt(
  tx: AppDatabase,
  childId: string,
  date: string,
): Promise<{ parentId: string } | null> {
  const rows = await tx
    .select({ parentId: unitLink.parentId })
    .from(unitLink)
    .where(and(eq(unitLink.childId, childId), appliesOn(date)))
    .limit(1);
  return rows[0] ?? null;
}

/** Links whose parent is in `parentIds` on a date. */
async function listChildLinksAt(
  tx: AppDatabase,
  parentIds: readonly string[],
  date: string,
): Promise<{ childId: string; childLevel: string }[]> {
  if (parentIds.length === 0) {
    return [];
  }
  return tx
    .select({ childId: unitLink.childId, childLevel: unitLink.childLevel })
    .from(unitLink)
    .where(and(inArray(unitLink.parentId, [...parentIds]), appliesOn(date)));
}
