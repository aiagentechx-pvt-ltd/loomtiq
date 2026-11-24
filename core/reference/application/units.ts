import { z } from 'zod';
import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { isKnownUnit, unitInfo, UNITS } from '@loomtiq/quantity';
import {
  executeWrite,
  isUniqueViolation,
  type AuditedRow,
  type WriteCommand,
} from '@loomtiq/write';
import {
  createUnitConversionSchema,
  createUnitOfMeasureSchema,
  referenceAlreadyExists,
  referenceFixedRelation,
  referenceSameUnit,
  referenceUnitNotFound,
  referenceUnknownStandardUnit,
  standardLoadSchema,
  unitConversionListQuerySchema,
  unitConversionLookupQuerySchema,
  unitConversionPageSchema,
  unitConversionSchema,
  unitListQuerySchema,
  unitLookupQuerySchema,
  unitLookupSchema,
  unitOfMeasurePageSchema,
  unitOfMeasureSchema,
  updateUnitConversionSchema,
  updateUnitOfMeasureSchema,
  type CreateUnitConversionInput,
  type CreateUnitOfMeasureInput,
  type StandardLoad,
  type UnitConversionData,
  type UnitConversionPage,
  type UnitLookup,
  type UnitOfMeasureData,
  type UnitOfMeasurePage,
  type UpdateUnitConversionInput,
  type UpdateUnitOfMeasureInput,
} from '@loomtiq/contracts';
import { unitOfMeasureEdit, unitOfMeasureSave } from '../domain/permissions';
import {
  findConversion,
  findConversionPair,
  findUnit,
  findUnitByCode,
  insertConversion,
  insertUnit,
  pageConversions,
  pageUnits,
  updateConversion,
  updateUnit,
  type ConversionRecord,
  type UnitRecord,
} from '../infra/repository';
import {
  assertCorporate,
  invalid,
  pageOut,
  parseQuery,
  readInTenant,
  timestamps,
  UUID,
  writeCaller,
  type ReferenceCaller,
  type ReferenceWriteDeps,
} from './common';
import { assertNotInUse } from './where-used';

const VIEW = 'master-data.unit-of-measure.view';
const SAVE = permissionKey(unitOfMeasureSave);
const EDIT = permissionKey(unitOfMeasureEdit);

/** The standard codes of one dimension, so a filter by dimension needs no stored column. */
function standardCodesOf(dimension: string | undefined): string[] | undefined {
  if (dimension === undefined) {
    return undefined;
  }
  return Object.values(UNITS)
    .filter((unit) => unit.dimension === dimension)
    .map((unit) => unit.code);
}

// ----------------------------------------------------------------------- units

/** Active units, for main unit, issue unit and quality unit. Any signed-in user. */
export async function lookupUnits(caller: ReferenceCaller, query: unknown): Promise<UnitLookup> {
  const parsed = parseQuery(unitLookupQuerySchema, query);
  return readInTenant(caller, async (tx) => {
    const standardCodes = standardCodesOf(parsed.dimension);
    const page = await pageUnits(tx, {
      status: 'active',
      search: parsed.search,
      page: parsed.page,
      pageSize: parsed.pageSize,
      ...(standardCodes ? { standardCodes } : {}),
    });
    return unitLookupSchema.parse(
      pageOut(page, parsed, (row) => {
        const info = unitInfo(row.standardCode);
        return {
          id: row.id,
          code: row.code,
          name: row.name,
          standardCode: row.standardCode,
          dimension: info.dimension,
          decimals: info.decimals,
        };
      }),
    );
  });
}

export async function listUnits(
  caller: ReferenceCaller,
  query: unknown,
): Promise<UnitOfMeasurePage> {
  assertCorporate(caller.auth, VIEW);
  const parsed = parseQuery(unitListQuerySchema, query);
  return readInTenant(caller, async (tx) => {
    const standardCodes = standardCodesOf(parsed.dimension);
    const page = await pageUnits(tx, {
      status: parsed.status,
      search: parsed.search,
      page: parsed.page,
      pageSize: parsed.pageSize,
      ...(standardCodes ? { standardCodes } : {}),
    });
    return unitOfMeasurePageSchema.parse(pageOut(page, parsed, unitData));
  });
}

export async function createUnitOfMeasure(
  deps: ReferenceWriteDeps,
  body: unknown,
): Promise<{ data: UnitOfMeasureData }> {
  assertCorporate(deps.auth, SAVE);
  const result = await executeWrite(await writeCaller(deps), createUnitCommand(), body);
  return { data: unitOfMeasureSchema.parse(result.data) };
}

export async function updateUnitOfMeasure(
  deps: ReferenceWriteDeps,
  id: string,
  body: unknown,
): Promise<{ data: UnitOfMeasureData }> {
  assertCorporate(deps.auth, EDIT);
  const result = await executeWrite(await writeCaller(deps), updateUnitCommand(deps, id), body);
  return { data: unitOfMeasureSchema.parse(result.data) };
}

/** One tenant unit for each standard unit, with the standard code as its own code. */
export async function loadStandardUnits(deps: ReferenceWriteDeps): Promise<{ data: StandardLoad }> {
  assertCorporate(deps.auth, SAVE);
  const result = await executeWrite(await writeCaller(deps), standardUnitsCommand(), {});
  return { data: standardLoadSchema.parse(result.data) };
}

function createUnitCommand(): WriteCommand<CreateUnitOfMeasureInput, UnitRecord> {
  return {
    module: 'reference',
    entity: 'unit_of_measure',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createUnitOfMeasureSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async ({ tx, input, stamp }) => {
      if (!isKnownUnit(input.standardCode)) {
        throw invalid('standardCode', referenceUnknownStandardUnit);
      }
      if (await findUnitByCode(tx, input.code)) {
        throw invalid('code', referenceAlreadyExists);
      }
      const id = uuidv7();
      try {
        await insertUnit(tx, {
          id,
          code: input.code,
          name: input.name,
          standardCode: input.standardCode,
          stamp,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw invalid('code', referenceAlreadyExists);
        }
        throw error;
      }
      return rereadUnit(tx, id);
    },
    auditedRows: (_session, record) => [
      {
        entity: 'unit_of_measure',
        entityId: record.id,
        action: 'insert',
        branchId: null,
        fields: [
          { field: 'code', after: record.code },
          { field: 'name', after: record.name },
          { field: 'standard_code', after: record.standardCode },
          { field: 'active', after: record.active },
        ],
      },
    ],
    toData: (record) => unitData(record),
  };
}

function updateUnitCommand(
  deps: ReferenceWriteDeps,
  id: string,
): WriteCommand<UpdateUnitOfMeasureInput, UnitRecord> {
  return {
    module: 'reference',
    entity: 'unit_of_measure',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updateUnitOfMeasureSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => (UUID.test(id) ? findUnit(tx, id) : Promise.resolve(null)),
    write: async ({ tx, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      if (existing.active && !input.active) {
        await assertNotInUse(tx, deps.whereUsed, { entity: 'unit_of_measure', id: existing.id });
      }
      const written = await updateUnit(tx, existing, input, stamp);
      if (written === 'conflict') {
        return 'conflict';
      }
      return rereadUnit(tx, existing.id);
    },
    auditedRows: ({ existing }, record) => [
      {
        entity: 'unit_of_measure',
        entityId: record.id,
        action: 'update',
        branchId: null,
        fields: [
          { field: 'name', before: existing?.name ?? null, after: record.name },
          { field: 'active', before: existing?.active ?? null, after: record.active },
        ],
      },
    ],
    toData: (record) => unitData(record),
  };
}

interface LoadRecord {
  readonly id: string;
  readonly version: number;
  readonly updatedAt: Date;
  readonly updatedBy: string;
  readonly created: number;
  readonly existing: number;
  readonly rows: readonly AuditedRow[];
}

function standardUnitsCommand(): WriteCommand<Record<string, never>, LoadRecord> {
  return {
    module: 'reference',
    entity: 'unit_of_measure',
    permission: { kind: 'catalogue', key: SAVE },
    schema: z.object({}) as z.ZodType<Record<string, never>>,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async ({ tx, stamp }) => {
      let created = 0;
      let existing = 0;
      const rows: AuditedRow[] = [];
      for (const standard of Object.values(UNITS)) {
        if (await findUnitByCode(tx, standard.code)) {
          existing += 1;
          continue;
        }
        const id = uuidv7();
        const name = standard.name.charAt(0).toUpperCase() + standard.name.slice(1);
        await insertUnit(tx, { id, code: standard.code, name, standardCode: standard.code, stamp });
        created += 1;
        rows.push({
          entity: 'unit_of_measure',
          entityId: id,
          action: 'insert',
          branchId: null,
          fields: [
            { field: 'code', after: standard.code },
            { field: 'name', after: name },
            { field: 'standard_code', after: standard.code },
          ],
        });
      }
      return {
        id: uuidv7(),
        version: 1,
        updatedAt: stamp.at,
        updatedBy: stamp.actorId,
        created,
        existing,
        rows,
      };
    },
    auditedRows: (_session, record) =>
      record.rows.length > 0
        ? record.rows
        : [
            {
              entity: 'unit_of_measure',
              entityId: record.id,
              action: 'update',
              branchId: null,
              fields: [{ field: 'standard_load', after: 'nothing to add' }],
            },
          ],
    toData: (record) => ({ created: record.created, existing: record.existing }),
  };
}

// ------------------------------------------------------------------ conversions

/** Active conversions of one item, with active units on both sides. Any signed-in user. */
export async function lookupConversions(
  caller: ReferenceCaller,
  query: unknown,
): Promise<UnitConversionPage> {
  const parsed = parseQuery(unitConversionLookupQuerySchema, query);
  return readInTenant(caller, async (tx) => {
    const page = await pageConversions(tx, {
      itemId: parsed.itemId,
      status: 'active',
      search: parsed.search,
      page: parsed.page,
      pageSize: parsed.pageSize,
      bothUnitsActive: true,
    });
    return unitConversionPageSchema.parse(pageOut(page, parsed, conversionData));
  });
}

export async function listConversions(
  caller: ReferenceCaller,
  query: unknown,
): Promise<UnitConversionPage> {
  assertCorporate(caller.auth, VIEW);
  const parsed = parseQuery(unitConversionListQuerySchema, query);
  return readInTenant(caller, async (tx) => {
    const page = await pageConversions(tx, {
      ...(parsed.itemId ? { itemId: parsed.itemId } : {}),
      status: parsed.status,
      search: parsed.search,
      page: parsed.page,
      pageSize: parsed.pageSize,
    });
    return unitConversionPageSchema.parse(pageOut(page, parsed, conversionData));
  });
}

export async function createConversion(
  deps: ReferenceWriteDeps,
  body: unknown,
): Promise<{ data: UnitConversionData }> {
  assertCorporate(deps.auth, SAVE);
  const result = await executeWrite(await writeCaller(deps), createConversionCommand(), body);
  return { data: unitConversionSchema.parse(result.data) };
}

export async function updateConversionRecord(
  deps: ReferenceWriteDeps,
  id: string,
  body: unknown,
): Promise<{ data: UnitConversionData }> {
  assertCorporate(deps.auth, EDIT);
  const result = await executeWrite(await writeCaller(deps), updateConversionCommand(id), body);
  return { data: unitConversionSchema.parse(result.data) };
}

/**
 * Units of one dimension with fixed factors convert by the standard table, so an item may not
 * give them a factor of its own (`convertByFactor` refuses the same pair).
 */
function hasFixedRelation(fromStandard: string, toStandard: string): boolean {
  const from = unitInfo(fromStandard);
  const to = unitInfo(toStandard);
  return from.dimension === to.dimension && from.factor !== null && to.factor !== null;
}

function createConversionCommand(): WriteCommand<CreateUnitConversionInput, ConversionRecord> {
  return {
    module: 'reference',
    entity: 'unit_conversion',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createUnitConversionSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async ({ tx, input, stamp }) => {
      if (input.fromUnitId === input.toUnitId) {
        throw invalid('toUnitId', referenceSameUnit);
      }
      const from = await findUnit(tx, input.fromUnitId);
      if (!from?.active) {
        throw invalid('fromUnitId', referenceUnitNotFound);
      }
      const to = await findUnit(tx, input.toUnitId);
      if (!to?.active) {
        throw invalid('toUnitId', referenceUnitNotFound);
      }
      if (hasFixedRelation(from.standardCode, to.standardCode)) {
        throw invalid('factor', referenceFixedRelation);
      }
      if (await findConversionPair(tx, input.itemId, from.id, to.id)) {
        throw invalid('toUnitId', referenceAlreadyExists);
      }
      const id = uuidv7();
      try {
        await insertConversion(tx, {
          id,
          itemId: input.itemId,
          fromUnitId: from.id,
          toUnitId: to.id,
          factor: input.factor,
          stamp,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw invalid('toUnitId', referenceAlreadyExists);
        }
        throw error;
      }
      return rereadConversion(tx, id);
    },
    auditedRows: (_session, record) => [
      {
        entity: 'unit_conversion',
        entityId: record.id,
        action: 'insert',
        branchId: null,
        fields: [
          { field: 'item_id', after: record.itemId },
          { field: 'from_unit', after: record.fromCode },
          { field: 'to_unit', after: record.toCode },
          { field: 'factor', after: record.factor },
          { field: 'active', after: record.active },
        ],
      },
    ],
    toData: (record) => conversionData(record),
  };
}

function updateConversionCommand(
  id: string,
): WriteCommand<UpdateUnitConversionInput, ConversionRecord> {
  return {
    module: 'reference',
    entity: 'unit_conversion',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updateUnitConversionSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => (UUID.test(id) ? findConversion(tx, id) : Promise.resolve(null)),
    write: async ({ tx, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      if (!existing.active && input.active && !(existing.fromActive && existing.toActive)) {
        throw invalid('active', referenceUnitNotFound);
      }
      const written = await updateConversion(tx, existing, input, stamp);
      if (written === 'conflict') {
        return 'conflict';
      }
      return rereadConversion(tx, existing.id);
    },
    auditedRows: ({ existing }, record) => [
      {
        entity: 'unit_conversion',
        entityId: record.id,
        action: 'update',
        branchId: null,
        fields: [
          { field: 'factor', before: existing?.factor ?? null, after: record.factor },
          { field: 'active', before: existing?.active ?? null, after: record.active },
        ],
      },
    ],
    toData: (record) => conversionData(record),
  };
}

async function rereadUnit(tx: AppDatabase, id: string): Promise<UnitRecord> {
  const saved = await findUnit(tx, id);
  if (!saved) {
    throw new Error('The unit was not visible after the write.');
  }
  return saved;
}

async function rereadConversion(tx: AppDatabase, id: string): Promise<ConversionRecord> {
  const saved = await findConversion(tx, id);
  if (!saved) {
    throw new Error('The conversion was not visible after the write.');
  }
  return saved;
}

function unitData(record: UnitRecord): UnitOfMeasureData {
  const info = unitInfo(record.standardCode);
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    standardCode: record.standardCode,
    standardName: info.name,
    dimension: info.dimension,
    decimals: info.decimals,
    active: record.active,
    ...timestamps(record),
  };
}

function conversionData(record: ConversionRecord): UnitConversionData {
  return {
    id: record.id,
    itemId: record.itemId,
    fromUnitId: record.fromUnitId,
    fromCode: record.fromCode,
    toUnitId: record.toUnitId,
    toCode: record.toCode,
    factor: record.factor,
    active: record.active,
    ...timestamps(record),
  };
}
