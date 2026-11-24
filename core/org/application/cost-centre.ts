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
  costCentreAlreadyExists,
  costCentreListQuerySchema,
  costCentreListSchema,
  costCentreMappingClosed,
  costCentreMappingEndBeforeStart,
  costCentreMappingEndPast,
  costCentreMappingNotFound,
  costCentreMappingOverlap,
  costCentreSchema,
  costCentreUnitInactive,
  costCentreUnitNotFound,
  createCostCentreSchema,
  updateCostCentreSchema,
  type CostCentreData,
  type CostCentreListData,
  type CostCentreMappingInput,
  type CreateCostCentreInput,
  type UpdateCostCentreInput,
} from '@loomtiq/contracts';
import { costCentreEdit, costCentreSave } from '../domain/permissions';
import {
  endMapping,
  findCostCentre,
  findCostCentreByCode,
  findMapping,
  insertCostCentre,
  insertMapping,
  listCostCentres as listCostCentreRows,
  listMappings,
  updateCostCentreDetails,
  type CostCentreRecord,
  type MappingRecord,
} from '../infra/cost-centre-repository';
import { findUnit } from '../infra/unit-repository';
import type { OrgCaller } from './records';
import { isActiveOn } from './unit-tree';
import { businessToday, utcDate } from './unit-sync';
import type { OrgWriteDeps } from './writes';

const SAVE = permissionKey(costCentreSave);
const EDIT = permissionKey(costCentreEdit);
const VIEW = 'master-data.cost-centre.view';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface CostCentreWrite extends CostCentreRecord {
  mappings: MappingRecord[];
  asOf: string;
  addedMappings: string[];
  endedMappings: string[];
  before: { description: string; active: boolean; mustBeChosenOn: string[] } | null;
}

export async function listCostCentres(
  caller: OrgCaller,
  query: unknown,
): Promise<CostCentreListData> {
  assertCorporate(caller.auth, VIEW);
  const parsed = costCentreListQuerySchema.parse(query);
  const asOf = parsed.asOf ?? utcDate(new Date());
  const needle = parsed.search.trim().toLowerCase();
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const records = await listCostCentreRows(tx);
    const mappings = await listMappings(
      tx,
      records.map((row) => row.id),
    );
    const rows: CostCentreData[] = [];
    for (const record of records) {
      if (parsed.status === 'active' && !record.active) {
        continue;
      }
      if (parsed.status === 'inactive' && record.active) {
        continue;
      }
      const current = mappings.filter(
        (mapping) => mapping.costCentreId === record.id && appliesOn(mapping, asOf),
      );
      if (parsed.mappedLevel && !current.some((mapping) => mapping.level === parsed.mappedLevel)) {
        continue;
      }
      if (parsed.unitId && !current.some((mapping) => mapping.unitId === parsed.unitId)) {
        continue;
      }
      if (needle && !matches(record, current, needle)) {
        continue;
      }
      rows.push(toData({ ...record, mappings: current }, asOf, []));
    }
    return costCentreListSchema.parse({ asOf, rows, total: rows.length });
  });
}

export async function readCostCentre(
  caller: OrgCaller,
  id: string,
  asOfInput: string | undefined,
): Promise<CostCentreData | null> {
  assertCorporate(caller.auth, VIEW);
  const asOf = asOfInput ?? utcDate(new Date());
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const record = UUID.test(id) ? await findCostCentre(tx, id) : null;
    if (!record) {
      return null;
    }
    const all = await listMappings(tx, [record.id]);
    return toData(
      { ...record, mappings: all.filter((mapping) => appliesOn(mapping, asOf)) },
      asOf,
      all,
    );
  });
}

export async function createCostCentre(
  deps: OrgWriteDeps,
  body: unknown,
): Promise<{ data: CostCentreData }> {
  assertCorporate(deps.auth, SAVE);
  const result = await executeWrite(await caller(deps), createCommand(), body);
  return { data: costCentreSchema.parse(result.data) };
}

export async function updateCostCentre(
  deps: OrgWriteDeps,
  id: string,
  body: unknown,
): Promise<{ data: CostCentreData }> {
  assertCorporate(deps.auth, EDIT);
  const result = await executeWrite(await caller(deps), updateCommand(id), body);
  return { data: costCentreSchema.parse(result.data) };
}

function createCommand(): WriteCommand<CreateCostCentreInput, CostCentreWrite> {
  return {
    module: 'org',
    entity: 'cost_centre',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createCostCentreSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async ({ tx, input, stamp }) => {
      if (await findCostCentreByCode(tx, input.code)) {
        throw alreadyExists();
      }
      const id = uuidv7();
      try {
        await insertCostCentre(tx, {
          id,
          code: input.code,
          description: input.description,
          mustBeChosenOn: input.mustBeChosenOn,
          stamp,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw alreadyExists();
        }
        throw error;
      }
      const added = await addMappings(tx, id, [], input.mappings, stamp);
      const created = await findCostCentre(tx, id);
      if (!created) {
        throw new Error('The cost centre was not visible after insert.');
      }
      return {
        ...created,
        mappings: await listMappings(tx, [id]),
        asOf: utcDate(stamp.at),
        addedMappings: added,
        endedMappings: [],
        before: null,
      };
    },
    auditedRows: (_session, record) => [
      {
        entity: 'cost_centre',
        entityId: record.id,
        action: 'insert',
        branchId: null,
        fields: [
          { field: 'code', after: record.code },
          { field: 'description', after: record.description },
          { field: 'active', after: record.active },
          { field: 'must_be_chosen_on', after: record.mustBeChosenOn },
          ...(record.addedMappings.length > 0
            ? [{ field: 'mappings_added', after: record.addedMappings }]
            : []),
        ],
      },
    ],
    toData: (record) => toData(record, record.asOf, record.mappings),
  };
}

function updateCommand(id: string): WriteCommand<UpdateCostCentreInput, CostCentreWrite> {
  return {
    module: 'org',
    entity: 'cost_centre',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updateCostCentreSchema,
    expectedVersion: (input) => input.version,
    load: async (tx) => {
      const record = UUID.test(id) ? await findCostCentre(tx, id) : null;
      return record
        ? {
            ...record,
            mappings: [],
            asOf: '',
            addedMappings: [],
            endedMappings: [],
            before: null,
          }
        : null;
    },
    write: async ({ tx, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      const written = await updateCostCentreDetails(tx, existing, input, stamp);
      if (written === 'conflict') {
        return 'conflict';
      }
      const current = await listMappings(tx, [existing.id]);
      const ended: string[] = [];
      for (const end of input.endMappings) {
        const mapping = await findMapping(tx, existing.id, end.id);
        if (!mapping) {
          throw invalid('endMappings', costCentreMappingNotFound);
        }
        // History never changes: a mapping that has ended stays as it is, and an open one
        // cannot be ended in the past. "Today" is the business date of the mapped unit.
        const today = await businessToday(tx, mapping.unitId, stamp.at);
        if (mapping.validTo !== null && mapping.validTo <= today) {
          throw invalid('endMappings', costCentreMappingClosed);
        }
        if (end.validTo < mapping.validFrom) {
          throw invalid('endMappings', costCentreMappingEndBeforeStart);
        }
        if (end.validTo < today) {
          throw invalid('endMappings', costCentreMappingEndPast);
        }
        await endMapping(tx, end.id, end.validTo, stamp);
        const shown = current.find((item) => item.id === end.id);
        ended.push(`${shown?.unitCode ?? ''} until ${end.validTo}`.trim());
        if (shown) {
          shown.validTo = end.validTo;
        }
      }
      const added = await addMappings(tx, existing.id, current, input.addMappings, stamp);
      const saved = await findCostCentre(tx, existing.id);
      if (!saved) {
        return 'conflict';
      }
      return {
        ...saved,
        mappings: await listMappings(tx, [existing.id]),
        asOf: utcDate(stamp.at),
        addedMappings: added,
        endedMappings: ended,
        before: {
          description: existing.description,
          active: existing.active,
          mustBeChosenOn: existing.mustBeChosenOn,
        },
      };
    },
    auditedRows: (_session, record) => [
      {
        entity: 'cost_centre',
        entityId: record.id,
        action: 'update',
        branchId: null,
        fields: [
          {
            field: 'description',
            before: record.before?.description ?? null,
            after: record.description,
          },
          { field: 'active', before: record.before?.active ?? null, after: record.active },
          {
            field: 'must_be_chosen_on',
            before: record.before?.mustBeChosenOn ?? [],
            after: record.mustBeChosenOn,
          },
          ...(record.addedMappings.length > 0
            ? [{ field: 'mappings_added', after: record.addedMappings }]
            : []),
          ...(record.endedMappings.length > 0
            ? [{ field: 'mappings_ended', after: record.endedMappings }]
            : []),
        ],
      },
    ],
    toData: (record) => toData(record, record.asOf, record.mappings),
  };
}

/** Map a cost centre to active org units. Returns a line per mapping for the audit row. */
async function addMappings(
  tx: AppDatabase,
  costCentreId: string,
  existing: readonly MappingRecord[],
  inputs: readonly CostCentreMappingInput[],
  stamp: WriteStamp,
): Promise<string[]> {
  const lines: string[] = [];
  const known = [...existing];
  for (const input of inputs) {
    const target = await findUnit(tx, input.unitId);
    if (!target || target.hidden) {
      throw invalid('addMappings', costCentreUnitNotFound);
    }
    if (input.validTo !== null && input.validTo < input.validFrom) {
      throw invalid('addMappings', costCentreMappingEndBeforeStart);
    }
    if (!isActiveOn(target, input.validFrom)) {
      throw invalid('addMappings', costCentreUnitInactive);
    }
    if (known.some((mapping) => mapping.unitId === input.unitId && overlaps(mapping, input))) {
      throw invalid('addMappings', costCentreMappingOverlap);
    }
    const id = uuidv7();
    try {
      await insertMapping(tx, {
        id,
        costCentreId,
        unitId: input.unitId,
        validFrom: input.validFrom,
        validTo: input.validTo,
        stamp,
      });
    } catch (error) {
      if (isExclusionViolation(error)) {
        throw invalid('addMappings', costCentreMappingOverlap);
      }
      throw error;
    }
    known.push({
      id,
      costCentreId,
      unitId: input.unitId,
      level: target.level,
      unitCode: target.displayCode ?? '',
      unitName: target.displayName ?? '',
      validFrom: input.validFrom,
      validTo: input.validTo,
    });
    lines.push(`${target.displayCode ?? ''} from ${input.validFrom}`.trim());
  }
  return lines;
}

/** Half-open ranges [from, to) overlap when each starts before the other ends. */
function overlaps(
  left: { validFrom: string; validTo: string | null },
  right: { validFrom: string; validTo: string | null },
): boolean {
  return (
    (right.validTo === null || left.validFrom < right.validTo) &&
    (left.validTo === null || right.validFrom < left.validTo)
  );
}

function appliesOn(mapping: { validFrom: string; validTo: string | null }, date: string): boolean {
  return mapping.validFrom <= date && (mapping.validTo === null || mapping.validTo > date);
}

function matches(
  record: CostCentreRecord,
  mappings: readonly MappingRecord[],
  needle: string,
): boolean {
  return (
    record.code.toLowerCase().includes(needle) ||
    record.description.toLowerCase().includes(needle) ||
    mappings.some(
      (mapping) =>
        mapping.unitCode.toLowerCase().includes(needle) ||
        mapping.unitName.toLowerCase().includes(needle),
    )
  );
}

function toData(
  record: CostCentreRecord & { mappings: readonly MappingRecord[] },
  asOf: string,
  allMappings: readonly MappingRecord[],
): CostCentreData {
  const shape = (mapping: MappingRecord) => ({
    id: mapping.id,
    unitId: mapping.unitId,
    level: mapping.level,
    unitCode: mapping.unitCode,
    unitName: mapping.unitName,
    validFrom: mapping.validFrom,
    validTo: mapping.validTo,
  });
  return {
    id: record.id,
    code: record.code,
    description: record.description,
    active: record.active,
    mustBeChosenOn: record.mustBeChosenOn,
    mappings: record.mappings.filter((mapping) => appliesOn(mapping, asOf)).map(shape),
    allMappings: allMappings.map(shape),
    version: record.version,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function isExclusionViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth += 1) {
    const record = current as { code?: unknown; cause?: unknown };
    if (record.code === '23P01') {
      return true;
    }
    current = record.cause;
  }
  return false;
}

function alreadyExists(): WriteError {
  return invalid('code', costCentreAlreadyExists);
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
