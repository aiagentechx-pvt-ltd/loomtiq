import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { WriteError, WriteErrorCode, type WriteStamp } from '@loomtiq/write';
import {
  childLevelOf,
  unitInactiveHasChildren,
  unitParentInactive,
  unitParentNotFound,
  unitSourceStartNotFuture,
  type UnitLevel,
} from '@loomtiq/contracts';
import { findBranch, findCompany } from '../infra/repository';
import {
  endLink,
  findHiddenChild,
  findLatestLink,
  findUnit,
  insertHiddenUnit,
  insertLink,
  insertUnit,
  listBranchTimeZones,
  listChildrenOpenAfter,
  listLinksOf,
  setUnitInactiveFrom,
  touchUnit,
  type UnitRecord,
  type UnitView,
} from '../infra/unit-repository';
import { branchesUnderAsOfTx, isActiveOn, rootCompanyOf, unitPathAsOfTx } from './unit-tree';

/**
 * The write path keeps a unit for every company and branch. These functions run
 * inside the caller's `executeWrite` session, so the master row, the unit, its
 * hidden default path and its link commit together. They are safe to repeat: rows
 * created before units existed, and fixtures that insert masters directly, get
 * their unit the first time something writes them.
 */

/** The UTC date of an instant. Only the fallback when no branch time zone applies. */
export function utcDate(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** The calendar date of an instant in a time zone, or in UTC when there is none. */
export function plainDateIn(timeZone: string | null, at: Date): string {
  if (!timeZone) {
    return utcDate(at);
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/**
 * Today as a business date for a change to this unit (rule 4). A branch uses its own time zone.
 * Any other unit uses the earliest "today" across the zones of the branches under it, so no
 * branch sees a date it would call the future. With no branch zones it falls back to UTC.
 */
export async function businessToday(tx: AppDatabase, unitId: string, at: Date): Promise<string> {
  const found = await findUnit(tx, unitId);
  const fallback = utcDate(at);
  if (!found) {
    return fallback;
  }
  // Look as of the next UTC day, the furthest ahead any branch's calendar can be.
  const ahead = new Date(at.getTime() + 24 * 3_600_000).toISOString().slice(0, 10);
  const branchIds =
    found.level === 'branch' ? [found.id] : await branchesUnderAsOfTx(tx, found.id, ahead);
  const zones = [...new Set(await listBranchTimeZones(tx, branchIds))];
  const dates = zones.map((zone) => plainDateIn(zone, at));
  return dates.length === 0
    ? fallback
    : dates.reduce((least, date) => (date < least ? date : least));
}

export async function ensureCompanyUnit(
  tx: AppDatabase,
  companyId: string,
  stamp: WriteStamp,
): Promise<UnitRecord> {
  const existing = await findUnit(tx, companyId);
  if (existing) {
    return existing;
  }
  const company = await findCompany(tx, companyId);
  if (!company) {
    throw new Error('The company row was not visible when its unit was created.');
  }
  await insertUnit(tx, {
    id: company.id,
    level: 'company',
    code: null,
    name: null,
    hidden: false,
    activeFrom: utcDate(company.createdAt),
    stamp,
  });
  if (!company.active) {
    await setUnitInactiveFrom(
      tx,
      { id: company.id, version: 1 },
      utcDate(company.updatedAt),
      stamp,
    );
  }
  const created = await findUnit(tx, company.id);
  if (!created) {
    throw new Error('The company unit was not visible after insert.');
  }
  return created;
}

/**
 * The hidden zone at the bottom of a company's default path. The path is created when missing.
 * Two writers can race: the unique index on the hidden child lets one insert win, and the
 * other reads the winner's row.
 */
export async function ensureDefaultZone(
  tx: AppDatabase,
  companyUnit: UnitRecord,
  stamp: WriteStamp,
): Promise<UnitRecord> {
  let parent = companyUnit;
  let level: UnitLevel | null = childLevelOf(parent.level);
  while (level && level !== 'branch') {
    let found = await findHiddenChild(tx, parent.id);
    if (!found) {
      const id = uuidv7();
      const inserted = await insertHiddenUnit(tx, {
        id,
        level,
        parentId: parent.id,
        activeFrom: parent.activeFrom,
        stamp,
      });
      if (inserted) {
        await insertLink(tx, {
          id: uuidv7(),
          childId: id,
          childLevel: level,
          parentId: parent.id,
          parentLevel: parent.level,
          validFrom: parent.activeFrom,
          stamp,
        });
      }
      found = await findHiddenChild(tx, parent.id);
    }
    if (!found) {
      throw new Error('The hidden unit was not visible after insert.');
    }
    parent = found;
    level = childLevelOf(parent.level);
  }
  return parent;
}

/**
 * Give a branch its unit and its first link. Without a chosen zone the branch goes under
 * its company's hidden default path. Does nothing when the branch already has a unit.
 * The start date is a business date at the branch and is never later than today there.
 */
export async function placeBranch(
  tx: AppDatabase,
  branchId: string,
  stamp: WriteStamp,
  options: { zoneId?: string; activeFrom?: string } = {},
): Promise<void> {
  if (await findUnit(tx, branchId)) {
    return;
  }
  const branch = await findBranch(tx, branchId);
  if (!branch) {
    throw new Error('The branch row was not visible when its unit was created.');
  }
  const companyUnit = await ensureCompanyUnit(tx, branch.companyId, stamp);
  const zone = options.zoneId
    ? await findUnit(tx, options.zoneId)
    : await ensureDefaultZone(tx, companyUnit, stamp);
  if (!zone) {
    throw new Error('The parent zone was not visible when the branch was placed.');
  }
  const today = plainDateIn(branch.timeZone, stamp.at);
  const activeFrom = options.activeFrom ?? today;
  if (activeFrom > today) {
    throw new WriteError(WriteErrorCode.invalid, unitSourceStartNotFuture, {
      fields: [{ field: 'activeFrom', message: unitSourceStartNotFuture }],
    });
  }
  await insertUnit(tx, {
    id: branch.id,
    level: 'branch',
    code: null,
    name: null,
    hidden: false,
    activeFrom,
    stamp,
  });
  if (!branch.active) {
    await setUnitInactiveFrom(tx, { id: branch.id, version: 1 }, today, stamp);
  }
  await insertLink(tx, {
    id: uuidv7(),
    childId: branch.id,
    childLevel: 'branch',
    parentId: zone.id,
    parentLevel: 'zone',
    validFrom: activeFrom > zone.activeFrom ? activeFrom : zone.activeFrom,
    stamp,
  });
}

/**
 * Check that a zone chosen for a new branch exists, is not hidden, is a zone, belongs to the
 * branch's company, and is active on the branch's start date.
 */
export async function requireBranchZone(
  tx: AppDatabase,
  zoneId: string,
  companyId: string,
  date: string,
): Promise<UnitView> {
  const zone = await findUnit(tx, zoneId);
  if (!zone || zone.hidden || zone.level !== 'zone') {
    throw new WriteError(WriteErrorCode.invalid, unitParentNotFound, {
      fields: [{ field: 'parentUnitId', message: unitParentNotFound }],
    });
  }
  if (!isActiveOn(zone, date)) {
    throw new WriteError(WriteErrorCode.invalid, unitParentInactive, {
      fields: [{ field: 'parentUnitId', message: unitParentInactive }],
    });
  }
  const root = rootCompanyOf(await unitPathAsOfTx(tx, zone.id, date));
  if (root !== companyId) {
    throw new WriteError(WriteErrorCode.invalid, unitParentNotFound, {
      fields: [{ field: 'parentUnitId', message: unitParentNotFound }],
    });
  }
  return zone;
}

/**
 * End every placement of a unit from `date` on and open a new one under `parent`.
 * A placement that had not started by `date` is emptied (valid_to = valid_from), so a
 * move that was recorded for a later date is replaced rather than left overlapping.
 */
export async function replacePlacement(
  tx: AppDatabase,
  child: { id: string; level: UnitLevel },
  parent: { id: string; level: UnitLevel },
  date: string,
  stamp: WriteStamp,
): Promise<void> {
  for (const link of await listLinksOf(tx, child.id)) {
    if (link.validTo === null || link.validTo > date) {
      await endLink(tx, link.id, link.validFrom >= date ? link.validFrom : date, stamp);
    }
  }
  await insertLink(tx, {
    id: uuidv7(),
    childId: child.id,
    childLevel: child.level,
    parentId: parent.id,
    parentLevel: parent.level,
    validFrom: date,
    stamp,
  });
}

/**
 * `moveBranchToCompany` changed the branch's company today. Place the branch under the new
 * company's hidden default path from today at the branch. The unit's version moves too, so a
 * `moveUnit` that read the old placement meets a version conflict instead of a stale write.
 * Returns the date the move takes effect.
 */
export async function relinkBranchToCompany(
  tx: AppDatabase,
  branchId: string,
  newCompanyId: string,
  stamp: WriteStamp,
): Promise<string> {
  const target = await ensureCompanyUnit(tx, newCompanyId, stamp);
  const zone = await ensureDefaultZone(tx, target, stamp);
  const own = await findUnit(tx, branchId);
  if (!own) {
    // The branch had no unit yet, so it never had a placement to replace.
    await placeBranch(tx, branchId, stamp, { zoneId: zone.id });
    return (await findUnit(tx, branchId))?.activeFrom ?? utcDate(stamp.at);
  }
  const from = await businessToday(tx, branchId, stamp.at);
  const latest = await findLatestLink(tx, branchId);
  if (latest?.parentId === zone.id && latest.validTo === null) {
    return from;
  }
  if ((await touchUnit(tx, own, stamp)) === 'conflict') {
    throw new WriteError(WriteErrorCode.conflict, 'The unit changed while it was moved.');
  }
  const start = zone.activeFrom > from ? zone.activeFrom : from;
  await replacePlacement(tx, { id: branchId, level: 'branch' }, zone, start, stamp);
  return start;
}

/**
 * The nearest ancestor that is not a hidden default unit must be active on the date, so a
 * unit cannot come back, or start, under an inactive parent.
 */
export async function assertParentActive(
  tx: AppDatabase,
  unitId: string,
  date: string,
): Promise<void> {
  const path = await unitPathAsOfTx(tx, unitId, date);
  const real = path.slice(1).find((node) => !node.hidden);
  if (!real) {
    return;
  }
  const ancestor = await findUnit(tx, real.id);
  if (ancestor && !isActiveOn(ancestor, date)) {
    throw new WriteError(WriteErrorCode.invalid, unitParentInactive, {
      fields: [{ field: 'inactiveFrom', message: unitParentInactive }],
    });
  }
}

/**
 * True when anything under the unit is still live after the date: a child whose link stays
 * open past it, or one that starts later, and that has not been made inactive by then.
 * Hidden default units are looked through.
 */
export async function hasActiveChildAfter(
  tx: AppDatabase,
  unitId: string,
  date: string,
): Promise<boolean> {
  for (const child of await listChildrenOpenAfter(tx, unitId, date)) {
    if (child.hidden) {
      if (await hasActiveChildAfter(tx, child.id, date)) {
        return true;
      }
    } else if (child.inactiveFrom === null || child.inactiveFrom > date) {
      return true;
    }
  }
  return false;
}

/**
 * Mirror a company or branch status change onto its unit: inactive from today at the business
 * date, or active again. The unit is created first when it is missing. Returns the date.
 */
export async function syncUnitActivity(
  tx: AppDatabase,
  target: { id: string; level: 'company' | 'branch' },
  active: boolean,
  stamp: WriteStamp,
): Promise<string> {
  if (target.level === 'company') {
    await ensureCompanyUnit(tx, target.id, stamp);
  } else {
    await placeBranch(tx, target.id, stamp);
  }
  const current = await findUnit(tx, target.id);
  const today = await businessToday(tx, target.id, stamp.at);
  if (!current) {
    return today;
  }
  const next = active ? null : current.activeFrom > today ? current.activeFrom : today;
  if (current.inactiveFrom === next) {
    return today;
  }
  if (!active && (await hasActiveChildAfter(tx, current.id, next ?? today))) {
    throw new WriteError(WriteErrorCode.invalid, unitInactiveHasChildren);
  }
  if (active) {
    await assertParentActive(tx, current.id, today);
  }
  await setUnitInactiveFrom(tx, current, next, stamp);
  return today;
}
