import { z } from 'zod';
import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  executeWrite,
  isUniqueViolation,
  type AuditedRow,
  type WriteCommand,
} from '@loomtiq/write';
import {
  createPlaceSchema,
  loadPlacePackSchema,
  placeLevelQuerySchema,
  placeLevelsSchema,
  placeListQuerySchema,
  placeLookupQuerySchema,
  placeLookupSchema,
  placePageSchema,
  placePathSchema,
  placeSchema,
  referenceAlreadyExists,
  referenceLevelMismatch,
  referenceParentInactive,
  referenceParentNotFound,
  referencePlaceParentInactiveOnReactivate,
  referenceUnknownCountryPack,
  standardLoadSchema,
  updatePlaceSchema,
  type CreatePlaceInput,
  type LoadPlacePackInput,
  type PlaceData,
  type PlaceLevelsData,
  type PlaceLookup,
  type PlacePage,
  type PlacePath,
  type StandardLoad,
  type UpdatePlaceInput,
} from '@loomtiq/contracts';
import { placeEdit, placeSave } from '../domain/permissions';
import { countryPack, type PackPlace } from '../packs';
import {
  findChildByCode,
  findPlace,
  insertLevel,
  insertPlace,
  listLevels,
  pagePlaces,
  updatePlace,
  type PlaceRecord,
} from '../infra/repository';
import {
  assertCorporate,
  invalid,
  notFound,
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

const VIEW = 'master-data.place.view';
const SAVE = permissionKey(placeSave);
const EDIT = permissionKey(placeEdit);

export async function lookupPlaceLevels(
  caller: ReferenceCaller,
  query: unknown,
): Promise<PlaceLevelsData> {
  const parsed = parseQuery(placeLevelQuerySchema, query);
  return readInTenant(caller, async (tx) =>
    placeLevelsSchema.parse({ rows: await listLevels(tx, parsed.countryCode.toUpperCase()) }),
  );
}

/**
 * The cascade. No parent: the countries. With a parent: its active children, which sit one level
 * below it, so `level` can only restate that level. An inactive parent has no selectable children.
 */
export async function lookupPlaces(caller: ReferenceCaller, query: unknown): Promise<PlaceLookup> {
  const parsed = parseQuery(placeLookupQuerySchema, query);
  return readInTenant(caller, async (tx) => {
    if (parsed.parentId !== undefined) {
      const owner = await findPlace(tx, parsed.parentId);
      if (!owner) {
        throw notFound();
      }
      await assertLevelBelow(tx, owner, parsed.level, 'level');
      if (!owner.active) {
        return placeLookupSchema.parse(pageOut({ rows: [], total: 0 }, parsed, () => null));
      }
    }
    const page = await pagePlaces(tx, {
      parentId: parsed.parentId ?? null,
      ...(parsed.parentId === undefined && parsed.level !== undefined
        ? { level: parsed.level }
        : {}),
      status: 'active',
      search: parsed.search,
      page: parsed.page,
      pageSize: parsed.pageSize,
    });
    return placeLookupSchema.parse(
      pageOut(page, parsed, (row) => ({
        id: row.id,
        level: row.level,
        code: row.code,
        name: row.name,
      })),
    );
  });
}

/** The place and its ancestors, country first. */
export async function lookupPlacePath(caller: ReferenceCaller, id: string): Promise<PlacePath> {
  return readInTenant(caller, async (tx) => {
    const rows: PlacePath['rows'] = [];
    let current = UUID.test(id) ? await findPlace(tx, id) : null;
    if (!current) {
      throw notFound();
    }
    // The depth of the levels bounds the walk, and a cycle cannot exist (a child is one level down).
    for (let step = 0; current && step < 20; step += 1) {
      rows.unshift({
        id: current.id,
        level: current.level,
        levelName: current.levelName,
        code: current.code,
        name: current.name,
      });
      current = current.parentId ? await findPlace(tx, current.parentId) : null;
    }
    return placePathSchema.parse({ rows });
  });
}

export async function listPlaces(caller: ReferenceCaller, query: unknown): Promise<PlacePage> {
  assertCorporate(caller.auth, VIEW);
  const parsed = parseQuery(placeListQuerySchema, query);
  return readInTenant(caller, async (tx) => {
    const page = await pagePlaces(tx, parsed);
    return placePageSchema.parse(pageOut(page, parsed, toData));
  });
}

export async function createPlace(
  deps: ReferenceWriteDeps,
  body: unknown,
): Promise<{ data: PlaceData }> {
  assertCorporate(deps.auth, SAVE);
  const result = await executeWrite(await writeCaller(deps), createCommand(), body);
  return { data: placeSchema.parse(result.data) };
}

export async function updatePlaceRecord(
  deps: ReferenceWriteDeps,
  id: string,
  body: unknown,
): Promise<{ data: PlaceData }> {
  assertCorporate(deps.auth, EDIT);
  const result = await executeWrite(await writeCaller(deps), updateCommand(deps, id), body);
  return { data: placeSchema.parse(result.data) };
}

export async function loadPlacePack(
  deps: ReferenceWriteDeps,
  body: unknown,
): Promise<{ data: StandardLoad }> {
  assertCorporate(deps.auth, SAVE);
  const result = await executeWrite(await writeCaller(deps), packCommand(), body);
  return { data: standardLoadSchema.parse(result.data) };
}

/** The level a child of `owner` has, from the country's own level table. */
async function levelBelow(tx: AppDatabase, owner: PlaceRecord): Promise<string | null> {
  const levels = await listLevels(tx, owner.countryCode);
  return levels.find((level) => level.depth === owner.levelDepth + 1)?.key ?? null;
}

async function assertLevelBelow(
  tx: AppDatabase,
  owner: PlaceRecord,
  level: string | undefined,
  field: string,
): Promise<string> {
  const below = await levelBelow(tx, owner);
  if (below === null || (level !== undefined && level !== below)) {
    throw invalid(field, referenceLevelMismatch);
  }
  return below;
}

function createCommand(): WriteCommand<CreatePlaceInput, PlaceRecord> {
  return {
    module: 'reference',
    entity: 'place',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createPlaceSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async ({ tx, input, stamp }) => {
      const owner = await findPlace(tx, input.parentId);
      if (!owner) {
        throw invalid('parentId', referenceParentNotFound);
      }
      if (!owner.active) {
        throw invalid('parentId', referenceParentInactive);
      }
      const level = await assertLevelBelow(tx, owner, input.level, 'level');
      if (await findChildByCode(tx, owner.id, input.code)) {
        throw invalid('code', referenceAlreadyExists);
      }
      const id = uuidv7();
      try {
        await insertPlace(tx, {
          id,
          countryCode: owner.countryCode,
          level,
          parentId: owner.id,
          code: input.code,
          name: input.name,
          stamp,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw invalid('code', referenceAlreadyExists);
        }
        throw error;
      }
      return reread(tx, id);
    },
    auditedRows: (_session, record) => [insertRow(record)],
    toData: (record) => toData(record),
  };
}

function updateCommand(
  deps: ReferenceWriteDeps,
  id: string,
): WriteCommand<UpdatePlaceInput, PlaceRecord> {
  return {
    module: 'reference',
    entity: 'place',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updatePlaceSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => (UUID.test(id) ? findPlace(tx, id) : Promise.resolve(null)),
    write: async ({ tx, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      if (existing.active && !input.active) {
        await assertNotInUse(tx, deps.whereUsed, { entity: 'place', id: existing.id });
      }
      if (!existing.active && input.active && existing.parentId) {
        const owner = await findPlace(tx, existing.parentId);
        if (owner && !owner.active) {
          throw invalid('active', referencePlaceParentInactiveOnReactivate);
        }
      }
      const written = await updatePlace(tx, existing, input, stamp);
      if (written === 'conflict') {
        return 'conflict';
      }
      return reread(tx, existing.id);
    },
    auditedRows: ({ existing }, record) => [
      {
        entity: 'place',
        entityId: record.id,
        action: 'update',
        branchId: null,
        fields: [
          { field: 'name', before: existing?.name ?? null, after: record.name },
          { field: 'active', before: existing?.active ?? null, after: record.active },
        ],
      },
    ],
    toData: (record) => toData(record),
  };
}

interface PackRecord {
  readonly id: string;
  readonly version: number;
  readonly updatedAt: Date;
  readonly updatedBy: string;
  readonly created: number;
  readonly existing: number;
  readonly rows: readonly AuditedRow[];
}

/** Loads a country pack's levels and places. What is already there is left as it is. */
function packCommand(): WriteCommand<LoadPlacePackInput, PackRecord> {
  return {
    module: 'reference',
    entity: 'place',
    permission: { kind: 'catalogue', key: SAVE },
    schema: loadPlacePackSchema as z.ZodType<LoadPlacePackInput>,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async ({ tx, input, stamp }) => {
      const pack = countryPack(input.countryCode);
      if (!pack) {
        throw invalid('countryCode', referenceUnknownCountryPack);
      }
      const country = pack.countryCode;
      let created = 0;
      let existing = 0;
      const rows: AuditedRow[] = [];

      const known = await listLevels(tx, pack.countryCode);
      for (const level of pack.levels) {
        if (known.some((item) => item.key === level.key)) {
          continue;
        }
        const levelId = uuidv7();
        await insertLevel(tx, {
          id: levelId,
          level: { countryCode: pack.countryCode, ...level },
          stamp,
        });
        rows.push({
          entity: 'place_level',
          entityId: levelId,
          action: 'insert',
          branchId: null,
          fields: [
            { field: 'country_code', after: pack.countryCode },
            { field: 'key', after: level.key },
            { field: 'depth', after: level.depth },
            { field: 'name', after: level.name },
          ],
        });
      }
      const levels = await listLevels(tx, pack.countryCode);
      const keyAt = (depth: number): string => {
        const level = levels.find((item) => item.depth === depth);
        if (!level) {
          throw new Error(`The ${pack.countryCode} pack has no level at depth ${depth}.`);
        }
        return level.key;
      };

      async function ensure(
        parentId: string | null,
        depth: number,
        item: { code: string; name: string },
      ): Promise<string> {
        const found = await findChildByCode(tx, parentId, item.code);
        if (found) {
          existing += 1;
          return found.id;
        }
        const id = uuidv7();
        await insertPlace(tx, {
          id,
          countryCode: country,
          level: keyAt(depth),
          parentId,
          code: item.code,
          name: item.name,
          stamp,
        });
        created += 1;
        rows.push({
          entity: 'place',
          entityId: id,
          action: 'insert',
          branchId: null,
          fields: [
            { field: 'country_code', after: country },
            { field: 'level', after: keyAt(depth) },
            { field: 'code', after: item.code },
            { field: 'name', after: item.name },
          ],
        });
        return id;
      }

      async function walk(
        parentId: string,
        depth: number,
        places: readonly PackPlace[],
      ): Promise<void> {
        for (const item of places) {
          const id = await ensure(parentId, depth, item);
          await walk(id, depth + 1, item.children ?? []);
        }
      }

      const countryId = await ensure(null, 0, { code: pack.countryCode, name: pack.countryName });
      await walk(countryId, 1, pack.places);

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
              entity: 'place',
              entityId: record.id,
              action: 'update',
              branchId: null,
              fields: [{ field: 'pack_load', after: 'nothing to add' }],
            },
          ],
    toData: (record) => ({ created: record.created, existing: record.existing }),
  };
}

async function reread(tx: AppDatabase, id: string): Promise<PlaceRecord> {
  const saved = await findPlace(tx, id);
  if (!saved) {
    throw new Error('The place was not visible after the write.');
  }
  return saved;
}

function insertRow(record: PlaceRecord): AuditedRow {
  return {
    entity: 'place',
    entityId: record.id,
    action: 'insert',
    branchId: null,
    fields: [
      { field: 'country_code', after: record.countryCode },
      { field: 'level', after: record.level },
      { field: 'parent_id', after: record.parentId },
      { field: 'code', after: record.code },
      { field: 'name', after: record.name },
      { field: 'active', after: record.active },
    ],
  };
}

function toData(record: PlaceRecord): PlaceData {
  return {
    id: record.id,
    countryCode: record.countryCode,
    level: record.level,
    levelName: record.levelName,
    parentId: record.parentId,
    parentName: record.parentName,
    code: record.code,
    name: record.name,
    active: record.active,
    ...timestamps(record),
  };
}
