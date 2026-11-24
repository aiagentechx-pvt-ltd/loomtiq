import { listRecordHistory, type HistoryEntry } from '@loomtiq/audit';
import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { withScopedTransaction, type VerifiedAuthContext } from '@loomtiq/tenancy';
import {
  executeWrite,
  isUniqueViolation,
  WriteError,
  WriteErrorCode,
  type WriteCaller,
  type WriteCommand,
  type WriteStamp,
} from '@loomtiq/write';
import {
  createUnitSchema,
  moveUnitSchema,
  nextFreeNumericCode,
  parentLevelOf,
  setUnitInactiveSchema,
  unitChangeKinds,
  unitCodeTaken,
  unitCompanyNotMovable,
  unitDetailSchema,
  unitInactiveBeforeStart,
  unitInactiveHasChildren,
  unitMoveAcrossCompanies,
  unitMoveNotAfterLatest,
  unitMoveSameParent,
  unitNodeSchema,
  unitParentInactive,
  unitParentNotFound,
  unitParentOptionsQuerySchema,
  unitParentOptionsSchema,
  unitParentWrongLevel,
  unitSourceDateNotFuture,
  unitTreeQuerySchema,
  unitTreeSchema,
  type CreateUnitInput,
  type MoveUnitInput,
  type SetUnitInactiveInput,
  type UnitChange,
  type UnitDetailData,
  type UnitLevel,
  type UnitNode,
  type UnitParentOptions,
  type UnitPathStep,
  type UnitTreeData,
} from '@loomtiq/contracts';
import { orgUnitEdit, orgUnitSave } from '../domain/permissions';
import { findBranch, findCompany } from '../infra/repository';
import {
  findCodeHolder,
  findLatestLink,
  findUnit,
  insertLink,
  insertUnit,
  listLevelCodes,
  listLinksAt,
  listLinksStartingAfter,
  listUnits,
  setUnitInactiveFrom,
  touchUnit,
  type UnitView,
} from '../infra/unit-repository';
import { setBranchStatus } from './branch';
import { setCompanyStatus } from './company';
import type { OrgCaller } from './records';
import { unitChangeRow, type UnitRef } from './unit-audit';
import {
  assertParentActive,
  businessToday,
  ensureCompanyUnit,
  hasActiveChildAfter,
  replacePlacement,
  utcDate,
} from './unit-sync';
import { isActiveOn, rootCompanyOf, unitPathAsOfTx, type UnitPathNode } from './unit-tree';
import type { OrgWriteDeps } from './writes';

const SAVE = permissionKey(orgUnitSave);
const EDIT = permissionKey(orgUnitEdit);
const VIEW = 'master-data.org-unit.view';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** The record a unit command returns and audits. */
interface UnitWrite extends UnitView {
  /** The nearest parent that is not hidden. */
  parentId: string | null;
  parent: UnitRef | null;
  previous: UnitRef | null;
  reason: string | null;
  /** The date the change takes effect. */
  effectiveOn: string;
  change: 'created' | 'moved' | 'inactive' | 'active';
  previousInactiveFrom: string | null;
}

export async function readUnitTree(caller: OrgCaller, query: unknown): Promise<UnitTreeData> {
  assertCorporate(caller.auth, VIEW);
  const parsed = unitTreeQuerySchema.parse(query);
  const asOf = parsed.asOf ?? utcDate(new Date());
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const units = await listUnits(tx);
    const byId = new Map(units.map((row) => [row.id, row]));
    const parentOf = new Map(
      (await listLinksAt(tx, asOf)).map((link) => [link.childId, link.parentId]),
    );
    // A unit that starts later is shown with its future parent, marked by its start date.
    const later = new Map<string, string>();
    for (const link of await listLinksStartingAfter(tx, asOf)) {
      if (!parentOf.has(link.childId) && !later.has(link.childId)) {
        later.set(link.childId, link.parentId);
      }
    }
    const rows: UnitNode[] = [];
    for (const row of units) {
      if (row.hidden) {
        continue;
      }
      const placed = row.level === 'company' || parentOf.has(row.id) || later.has(row.id);
      if (!placed) {
        continue;
      }
      const upcoming = row.activeFrom > asOf;
      if (!isActiveOn(row, asOf) && !parsed.includeInactive && !upcoming) {
        continue;
      }
      const links = new Map([...later, ...parentOf]);
      rows.push(toNode(row, visibleParentId(row.id, links, byId), asOf));
    }
    return unitTreeSchema.parse({ asOf, rows });
  });
}

export async function readUnitDetail(
  caller: OrgCaller,
  id: string,
  asOfInput: string | undefined,
): Promise<UnitDetailData | null> {
  assertCorporate(caller.auth, VIEW);
  const asOf = asOfInput ?? utcDate(new Date());
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const found = UUID.test(id) ? await findUnit(tx, id) : null;
    if (!found || found.hidden) {
      return null;
    }
    const path = visibleSteps(await unitPathAsOfTx(tx, id, asOf));
    const parent = path[1] ?? null;
    const address = found.level === 'branch' ? ((await findBranch(tx, id))?.address ?? null) : null;
    return unitDetailSchema.parse({
      ...toNode(found, parent?.id ?? null, asOf),
      path: [...path].reverse(),
      parent,
      address,
      changes: await readChanges(tx, found),
      createdAt: found.createdAt.toISOString(),
      updatedAt: found.updatedAt.toISOString(),
    });
  });
}

/** Active parents a unit at `level` may sit under on a date, each with its path for the hint. */
export async function listUnitParentOptions(
  caller: OrgCaller,
  query: unknown,
): Promise<UnitParentOptions> {
  assertCorporate(caller.auth, VIEW);
  const parsed = unitParentOptionsQuerySchema.parse(query);
  const asOf = parsed.asOf ?? utcDate(new Date());
  const parentLevel = parentLevelOf(parsed.level);
  if (!parentLevel) {
    throw new Error('A level that has a parent picker always has a parent level.');
  }
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const candidates = (await listUnits(tx)).filter(
      (row) => row.level === parentLevel && !row.hidden && isActiveOn(row, asOf),
    );
    const rows = [];
    for (const row of candidates) {
      const path = visibleSteps(await unitPathAsOfTx(tx, row.id, asOf));
      rows.push({
        id: row.id,
        level: row.level,
        code: row.displayCode ?? '',
        name: row.displayName ?? '',
        path: [...path].reverse().slice(0, -1),
      });
    }
    return unitParentOptionsSchema.parse({ level: parsed.level, parentLevel, rows });
  });
}

/** Division, region zone, region and zone. Companies and branches have their own commands. */
export async function createUnit(deps: OrgWriteDeps, body: unknown): Promise<{ data: UnitNode }> {
  assertCorporate(deps.auth, SAVE);
  const result = await executeWrite(await caller(deps), createCommand(), body);
  return { data: unitNodeSchema.parse(result.data) };
}

export async function moveUnit(
  deps: OrgWriteDeps,
  id: string,
  body: unknown,
): Promise<{ data: UnitNode }> {
  assertCorporate(deps.auth, EDIT);
  const result = await executeWrite(await caller(deps), moveCommand(id), body);
  return { data: unitNodeSchema.parse(result.data) };
}

/**
 * Make a unit inactive from a date, or active again (`inactiveFrom: null`). A company or a
 * branch goes through its own status command, so its permission key, its active-branch check
 * and its master row stay the only path. Both are inactive from today at the business date.
 */
export async function setUnitInactive(
  deps: OrgWriteDeps,
  id: string,
  body: unknown,
): Promise<{ data: UnitNode }> {
  assertCorporate(deps.auth, EDIT);
  const source = await sourceOf(deps, id);
  if (source) {
    const parsed = setUnitInactiveSchema.safeParse(body);
    if (!parsed.success) {
      throw new WriteError(WriteErrorCode.invalid, 'The request is not valid.', {
        fields: parsed.error.issues.map((issue) => ({
          field: String(issue.path[0] ?? 'inactiveFrom'),
          message: issue.message,
        })),
      });
    }
    if (parsed.data.inactiveFrom !== null && parsed.data.inactiveFrom !== source.today) {
      throw invalid('inactiveFrom', unitSourceDateNotFuture);
    }
    const status = { active: parsed.data.inactiveFrom === null, version: source.version };
    if (source.level === 'company') {
      await setCompanyStatus(deps, source.code, status);
    } else {
      await setBranchStatus(deps, source.code, status);
    }
    const node = await withScopedTransaction(deps.db, deps.auth, deps.resolver, async (tx) => {
      const changed = await findUnit(tx, id);
      return changed ? toNode(changed, null, source.today) : null;
    });
    if (!node) {
      throw new WriteError(WriteErrorCode.notFound, 'The record was not found.');
    }
    return { data: unitNodeSchema.parse(node) };
  }
  const result = await executeWrite(await caller(deps), inactiveCommand(id), body);
  return { data: unitNodeSchema.parse(result.data) };
}

async function sourceOf(
  deps: OrgWriteDeps,
  id: string,
): Promise<{
  level: 'company' | 'branch';
  code: string;
  version: number;
  today: string;
} | null> {
  return withScopedTransaction(deps.db, deps.auth, deps.resolver, async (tx) => {
    const found = UUID.test(id) ? await findUnit(tx, id) : null;
    if (!found || (found.level !== 'company' && found.level !== 'branch')) {
      return null;
    }
    const master =
      found.level === 'company' ? await findCompany(tx, found.id) : await findBranch(tx, found.id);
    if (!master) {
      return null;
    }
    return {
      level: found.level,
      code: master.code,
      version: master.version,
      today: await businessToday(tx, found.id, new Date()),
    };
  });
}

function createCommand(): WriteCommand<CreateUnitInput, UnitWrite> {
  return {
    module: 'org',
    entity: 'unit',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createUnitSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async ({ tx, input, stamp }) => {
      const parent = await requireParent(tx, input.parentId, input.level, input.activeFrom, stamp);
      await refuseTakenCode(tx, input.level, input.code);
      const id = uuidv7();
      try {
        await insertUnit(tx, {
          id,
          level: input.level,
          code: input.code,
          name: input.name,
          hidden: false,
          activeFrom: input.activeFrom,
          stamp,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          // The transaction is aborted: no more queries here. The message needs no read.
          throw invalid('code', unitCodeTaken(input.code, null, null));
        }
        throw error;
      }
      await insertLink(tx, {
        id: uuidv7(),
        childId: id,
        childLevel: input.level,
        parentId: parent.id,
        parentLevel: parent.level,
        validFrom: input.activeFrom,
        stamp,
      });
      const created = await findUnit(tx, id);
      if (!created) {
        throw new Error('The unit was not visible after insert.');
      }
      return {
        ...created,
        parentId: parent.id,
        parent: refOf(parent),
        previous: null,
        reason: null,
        effectiveOn: input.activeFrom,
        change: 'created',
        previousInactiveFrom: null,
      };
    },
    auditedRows: (_session, record) => [
      {
        entity: 'unit',
        entityId: record.id,
        action: 'insert',
        branchId: null,
        fields: [
          { field: 'level', after: record.level },
          { field: 'code', after: record.displayCode },
          { field: 'name', after: record.displayName },
          { field: 'parent_id', after: record.parentId },
          { field: 'active_from', after: record.activeFrom },
          ...(unitChangeRow({
            unitId: record.id,
            action: 'insert',
            kind: 'created',
            effectiveOn: record.effectiveOn,
            parent: record.parent,
          }).fields ?? []),
        ],
      },
    ],
    toData: (record) => toNode(record, record.parentId, record.effectiveOn),
  };
}

function moveCommand(unitId: string): WriteCommand<MoveUnitInput, UnitWrite> {
  return {
    module: 'org',
    entity: 'unit',
    permission: { kind: 'catalogue', key: EDIT },
    schema: moveUnitSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => loadVisible(tx, unitId),
    write: async ({ tx, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      if (existing.level === 'company') {
        throw invalid('parentId', unitCompanyNotMovable);
      }
      const parent = await requireParent(
        tx,
        input.parentId,
        existing.level,
        input.effectiveFrom,
        stamp,
      );
      const latest = await findLatestLink(tx, existing.id);
      if (!latest) {
        throw invalid('parentId', unitParentNotFound);
      }
      if (latest.parentId === parent.id && latest.validTo === null) {
        throw invalid('parentId', unitMoveSameParent);
      }
      if (input.effectiveFrom <= latest.validFrom || input.effectiveFrom < existing.activeFrom) {
        throw invalid('effectiveFrom', unitMoveNotAfterLatest);
      }
      const oldPath = await unitPathAsOfTx(tx, latest.parentId, input.effectiveFrom);
      const newPath = await unitPathAsOfTx(tx, parent.id, input.effectiveFrom);
      const newRoot = rootCompanyOf(newPath);
      if (!newRoot) {
        throw invalid('parentId', unitParentNotFound);
      }
      if (rootCompanyOf(oldPath) !== newRoot) {
        throw invalid('parentId', unitMoveAcrossCompanies);
      }
      const before = visibleSteps(oldPath)[0] ?? null;
      const touched = await touchUnit(tx, existing, stamp);
      if (touched === 'conflict') {
        return 'conflict';
      }
      await replacePlacement(
        tx,
        { id: existing.id, level: existing.level },
        { id: parent.id, level: parent.level },
        input.effectiveFrom,
        stamp,
      );
      const moved = await findUnit(tx, existing.id);
      if (!moved) {
        return 'conflict';
      }
      return {
        ...moved,
        parentId: parent.id,
        parent: refOf(parent),
        previous: before ? { level: before.level, code: before.code, name: before.name } : null,
        reason: input.reason?.trim() || null,
        effectiveOn: input.effectiveFrom,
        change: 'moved',
        previousInactiveFrom: null,
      };
    },
    auditedRows: (_session, record) => [
      unitChangeRow({
        unitId: record.id,
        action: 'update',
        kind: 'moved',
        effectiveOn: record.effectiveOn,
        parent: record.parent,
        previous: record.previous,
        reason: record.reason,
        extra: [{ field: 'parent_id', after: record.parentId }],
      }),
    ],
    toData: (record) => toNode(record, record.parentId, record.effectiveOn),
  };
}

/** Division, region zone, region and zone. Their `active` is only the unit's own dates. */
function inactiveCommand(unitId: string): WriteCommand<SetUnitInactiveInput, UnitWrite> {
  return {
    module: 'org',
    entity: 'unit',
    permission: { kind: 'catalogue', key: EDIT },
    schema: setUnitInactiveSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => loadVisible(tx, unitId),
    write: async ({ tx, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      const today = await businessToday(tx, existing.id, stamp.at);
      const date = input.inactiveFrom;
      if (date !== null) {
        if (date < existing.activeFrom) {
          throw invalid('inactiveFrom', unitInactiveBeforeStart);
        }
        if (await hasActiveChildAfter(tx, existing.id, date)) {
          throw invalid('inactiveFrom', unitInactiveHasChildren);
        }
      } else {
        await assertParentActive(tx, existing.id, today);
      }
      const written = await setUnitInactiveFrom(tx, existing, date, stamp);
      if (written === 'conflict') {
        return 'conflict';
      }
      const changed = await findUnit(tx, existing.id);
      if (!changed) {
        return 'conflict';
      }
      const path = visibleSteps(await unitPathAsOfTx(tx, existing.id, today));
      return {
        ...changed,
        parentId: path[1]?.id ?? null,
        parent: null,
        previous: null,
        reason: null,
        effectiveOn: date ?? today,
        change: date === null ? 'active' : 'inactive',
        previousInactiveFrom: existing.inactiveFrom,
      };
    },
    auditedRows: (_session, record) => [
      unitChangeRow({
        unitId: record.id,
        action: 'update',
        kind: record.change === 'active' ? 'active' : 'inactive',
        effectiveOn: record.effectiveOn,
        extra: [
          {
            field: 'inactive_from',
            before: record.previousInactiveFrom,
            after: record.inactiveFrom,
          },
        ],
      }),
    ],
    toData: (record) => toNode(record, record.parentId, record.effectiveOn),
  };
}

async function loadVisible(tx: AppDatabase, id: string): Promise<UnitWrite | null> {
  const found = UUID.test(id) ? await findUnit(tx, id) : null;
  if (!found || found.hidden) {
    return null;
  }
  return {
    ...found,
    parentId: null,
    parent: null,
    previous: null,
    reason: null,
    effectiveOn: found.activeFrom,
    change: 'created',
    previousInactiveFrom: null,
  };
}

/**
 * The parent must exist, be offered (not hidden), sit exactly one level above, and be active on
 * the child's start date: a child cannot start under a parent that is inactive from then.
 */
async function requireParent(
  tx: AppDatabase,
  parentId: string,
  childLevel: UnitLevel,
  date: string,
  stamp: WriteStamp,
): Promise<UnitView> {
  let parent = UUID.test(parentId) ? await findUnit(tx, parentId) : null;
  if (!parent && UUID.test(parentId) && (await findCompany(tx, parentId))) {
    // A company written before units existed gets its unit the first time it is used as a parent.
    await ensureCompanyUnit(tx, parentId, stamp);
    parent = await findUnit(tx, parentId);
  }
  if (!parent || parent.hidden) {
    throw invalid('parentId', unitParentNotFound);
  }
  if (parent.level !== parentLevelOf(childLevel)) {
    throw invalid('parentId', unitParentWrongLevel);
  }
  if (!isActiveOn(parent, date)) {
    throw invalid('parentId', unitParentInactive);
  }
  return parent;
}

async function refuseTakenCode(tx: AppDatabase, level: UnitLevel, code: string): Promise<void> {
  const holder = await findCodeHolder(tx, level, code);
  if (holder) {
    const used = (await listLevelCodes(tx, level)).map((row) => row.code);
    throw invalid('code', unitCodeTaken(code, holder.name, nextFreeNumericCode(code, used)));
  }
}

/** "Changes, by effective date": newest effective date first. */
async function readChanges(tx: AppDatabase, found: UnitView): Promise<UnitChange[]> {
  const own = await listRecordHistory(
    tx,
    { module: 'org', entity: 'unit', entityId: found.id, limit: 100 },
    [],
  );
  const changes = groupByChange(own.items).flatMap((entries) => describe(entries));
  if (
    (found.level === 'company' || found.level === 'branch') &&
    !changes.some((item) => item.kind === 'created')
  ) {
    // A company or branch written before its unit kept history says only when it was created.
    const master = await listRecordHistory(
      tx,
      { module: 'org', entity: found.level, entityId: found.id, limit: 100 },
      found.level === 'branch' ? [found.id] : [],
    );
    const first = groupByChange(master.items).find(
      (entries) => entries[0]?.action === 'insert',
    )?.[0];
    if (first) {
      changes.push({
        effectiveOn: found.activeFrom,
        kind: 'created',
        parent: null,
        previous: null,
        reason: null,
        by: first.actorLabel,
        recordedAt: first.occurredAt,
      });
    }
  }
  return changes.sort(
    (left, right) =>
      right.effectiveOn.localeCompare(left.effectiveOn) ||
      right.recordedAt.localeCompare(left.recordedAt),
  );
}

function groupByChange(items: readonly HistoryEntry[]): HistoryEntry[][] {
  const groups = new Map<string, HistoryEntry[]>();
  for (const item of items) {
    const group = groups.get(item.changeSetId) ?? [];
    group.push(item);
    groups.set(item.changeSetId, group);
  }
  return [...groups.values()];
}

function textOf(entries: readonly HistoryEntry[], field: string): string | null {
  const value = entries.find((item) => item.fieldName === field)?.after;
  return typeof value === 'string' ? value : null;
}

function refValue(entries: readonly HistoryEntry[], field: string): UnitRef | null {
  const value = entries.find((item) => item.fieldName === field)?.after;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const level = value.level;
    const code = value.code;
    const name = value.name;
    if (typeof level === 'string' && typeof code === 'string' && typeof name === 'string') {
      return { level: level as UnitLevel, code, name };
    }
  }
  return null;
}

function describe(entries: readonly HistoryEntry[]): UnitChange[] {
  const first = entries[0];
  const kind = unitChangeKinds.find((item) => item === textOf(entries, 'change'));
  const effectiveOn = textOf(entries, 'effective_on');
  if (!first || !kind || !effectiveOn) {
    return [];
  }
  return [
    {
      effectiveOn,
      kind,
      parent: refValue(entries, 'parent'),
      previous: refValue(entries, 'previous_parent'),
      reason: textOf(entries, 'reason'),
      by: first.actorLabel,
      recordedAt: first.occurredAt,
    },
  ];
}

function toNode(row: UnitView, parentId: string | null, asOf: string): UnitNode {
  return {
    id: row.id,
    level: row.level,
    code: row.displayCode ?? '',
    name: row.displayName ?? '',
    active: isActiveOn(row, asOf),
    activeFrom: row.activeFrom,
    inactiveFrom: row.inactiveFrom,
    parentId,
    version: row.version,
  };
}

function visibleParentId(
  id: string,
  parentOf: ReadonlyMap<string, string>,
  byId: ReadonlyMap<string, UnitView>,
): string | null {
  let current = parentOf.get(id);
  for (let step = 0; current && step < 6; step += 1) {
    const unit = byId.get(current);
    if (unit && !unit.hidden) {
      return unit.id;
    }
    current = parentOf.get(current);
  }
  return null;
}

/** Path nodes without hidden units, still nearest first. */
function visibleSteps(path: readonly UnitPathNode[]): UnitPathStep[] {
  return path
    .filter((node) => !node.hidden)
    .map((node) => ({
      id: node.id,
      level: node.level,
      code: node.code ?? '',
      name: node.name ?? '',
    }));
}

function refOf(unit: UnitView): UnitRef {
  return { level: unit.level, code: unit.displayCode ?? '', name: unit.displayName ?? '' };
}

function invalid(field: string, message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, message, { fields: [{ field, message }] });
}

function assertCorporate(auth: VerifiedAuthContext, key: string): void {
  if (auth.assignment.level !== 'corporate') {
    throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${key}.`);
  }
}

async function caller(deps: OrgWriteDeps): Promise<WriteCaller> {
  const scope = await deps.resolver.resolve(deps.auth);
  return {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    auth: deps.auth,
    granted: deps.granted,
    scope,
    actor: deps.actor,
  };
}
