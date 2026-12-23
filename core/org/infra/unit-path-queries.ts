import { and, eq, gt, inArray, isNull, lte, or, type SQLWrapper } from 'drizzle-orm';
import { alias, type AnyPgColumn } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import { unitLevels, type UnitLevel } from '@loomtiq/contracts';
import type { UnitPathNode } from '../domain/unit-path-node';
import { branch, company, unit, unitLink } from './schema';
import { displayColumns, toView } from './unit-repository';

/**
 * Batched as-of reads with the query builder. The recursive statements in `hierarchy.sql-escape.ts`
 * answer one unit at a time; these answer a whole page at once, so the statement count depends on
 * the number of levels (at most five), not on the number of rows.
 * `tests/integration/reference-tree.ts` is the one-unit-at-a-time version they are compared with.
 */

/** A link applies on a date when valid_from <= date and it is open or valid_to > date. */
function appliesOn(link: { validFrom: AnyPgColumn; validTo: AnyPgColumn }, date: string) {
  return and(lte(link.validFrom, date), or(isNull(link.validTo), gt(link.validTo, date)));
}

export interface UnitsUnderCompany {
  readonly companyId: string;
  readonly level: UnitLevel;
  readonly asOf: string;
}

/**
 * The condition "this unit sits under the company on the date": the parent of its parent, up to the
 * company level, is the company. A child has one parent on any date (`unit_link_one_parent`), so
 * each step is a scalar subquery on `org.unit_link`. It adds no statement and no per-id parameter to
 * the query it is part of.
 *
 * It walks up and not down on purpose. As `in` subqueries down from the company, PostgreSQL joins
 * the levels, and with old statistics it reads every link again for every candidate at each level:
 * 120 zones then took over 15 seconds. A scalar subquery is never turned into a join.
 */
export function unitIsUnderCompany(tx: AppDatabase, { companyId, level, asOf }: UnitsUnderCompany) {
  let ancestorId: SQLWrapper = unit.id;
  for (let step = unitLevels.indexOf(level); step > 0; step -= 1) {
    const link = alias(unitLink, `link_${step}`);
    ancestorId = tx
      .select({ id: link.parentId })
      .from(link)
      .where(and(eq(link.childId, ancestorId), appliesOn(link, asOf)));
  }
  return eq(ancestorId, companyId);
}

/**
 * For each id, the unit then its parent on `asOf`, up to the root, as `unitPathAsOfTx` returns it
 * (hidden units included). An id that is not a unit has no entry. Walks up one level at a time for
 * all ids at once: one statement for the units themselves, then one per level above them.
 */
export async function unitPathsAsOf(
  tx: AppDatabase,
  ids: readonly string[],
  asOf: string,
): Promise<Map<string, UnitPathNode[]>> {
  const nodes = new Map<string, UnitPathNode>();
  const parentOf = new Map<string, string>();
  const first = await readUnits(tx, ids);
  let above = first;
  for (let step = 1; above.length > 0 && step < unitLevels.length; step += 1) {
    const children = [
      ...new Set(above.filter((node) => node.level !== 'company').map((node) => node.id)),
    ];
    const links = await readParents(tx, children, asOf);
    above = links.map((link) => link.parent);
    for (const link of links) {
      parentOf.set(link.childId, link.parent.id);
      nodes.set(link.parent.id, link.parent);
    }
  }
  for (const node of first) {
    nodes.set(node.id, node);
  }
  return new Map(first.map((node) => [node.id, pathFrom(node.id, nodes, parentOf)]));
}

/** The unit, then each parent in turn. The level count bounds the walk. */
function pathFrom(
  unitId: string,
  nodes: ReadonlyMap<string, UnitPathNode>,
  parentOf: ReadonlyMap<string, string>,
): UnitPathNode[] {
  const path: UnitPathNode[] = [];
  let currentId: string | undefined = unitId;
  while (currentId !== undefined && path.length < unitLevels.length) {
    const node = nodes.get(currentId);
    if (!node) {
      break;
    }
    path.push(node);
    currentId = parentOf.get(currentId);
  }
  return path;
}

async function readUnits(tx: AppDatabase, ids: readonly string[]): Promise<UnitPathNode[]> {
  if (ids.length === 0) {
    return [];
  }
  const rows = await tx
    .select({ row: unit, ...displayColumns })
    .from(unit)
    .leftJoin(company, eq(company.id, unit.id))
    .leftJoin(branch, eq(branch.id, unit.id))
    .where(inArray(unit.id, [...ids]));
  return rows.map((found) => toPathNode(found.row, found.displayCode, found.displayName));
}

/** The parent of each of these children on a date. */
async function readParents(
  tx: AppDatabase,
  childIds: readonly string[],
  asOf: string,
): Promise<{ childId: string; parent: UnitPathNode }[]> {
  if (childIds.length === 0) {
    return [];
  }
  const rows = await tx
    .select({ childId: unitLink.childId, row: unit, ...displayColumns })
    .from(unitLink)
    .innerJoin(unit, eq(unit.id, unitLink.parentId))
    .leftJoin(company, eq(company.id, unit.id))
    .leftJoin(branch, eq(branch.id, unit.id))
    .where(and(inArray(unitLink.childId, [...childIds]), appliesOn(unitLink, asOf)));
  return rows.map((found) => ({
    childId: found.childId,
    parent: toPathNode(found.row, found.displayCode, found.displayName),
  }));
}

function toPathNode(
  row: typeof unit.$inferSelect,
  displayCode: string | null,
  displayName: string | null,
): UnitPathNode {
  const view = toView(row, displayCode, displayName);
  return {
    id: view.id,
    level: view.level,
    code: view.displayCode,
    name: view.displayName,
    hidden: view.hidden,
  };
}
