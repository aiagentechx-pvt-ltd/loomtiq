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
  createGlobalValueSchema,
  globalListsSchema,
  globalValueListQuerySchema,
  globalValueLookupQuerySchema,
  globalValueLookupSchema,
  globalValuePageSchema,
  globalValueSchema,
  referenceAlreadyExists,
  referenceGroupNotUsed,
  referenceGroupRequired,
  standardLoadSchema,
  updateGlobalValueSchema,
  type CreateGlobalValueInput,
  type GlobalListsData,
  type GlobalValueData,
  type GlobalValueLookup,
  type GlobalValuePage,
  type StandardLoad,
  type UpdateGlobalValueInput,
} from '@loomtiq/contracts';
import { globalMasterEdit, globalMasterSave } from '../domain/permissions';
import { standardLists } from '../packs';
import {
  findList,
  findValueByCode,
  findValueByGroup,
  findValueById,
  insertList,
  insertValue,
  listListsWithCounts,
  nextSequence,
  pageValues,
  updateValue,
  type GlobalValueRecord,
} from '../infra/repository';
import {
  assertCorporate,
  invalid,
  notFound,
  pageOut,
  parseQuery,
  readInTenant,
  timestamps,
  writeCaller,
  type ReferenceCaller,
  type ReferenceWriteDeps,
} from './common';

const VIEW = 'master-data.global-master.view';
const SAVE = permissionKey(globalMasterSave);
const EDIT = permissionKey(globalMasterEdit);

/** Active values of a list, for a picker. Any signed-in user. */
export async function lookupGlobalValues(
  caller: ReferenceCaller,
  listCode: string,
  query: unknown,
): Promise<GlobalValueLookup> {
  const parsed = parseQuery(globalValueLookupQuerySchema, query);
  return readInTenant(caller, async (tx) => {
    const list = await findList(tx, listCode);
    if (!list) {
      throw notFound();
    }
    const page = await pageValues(tx, list.id, { ...parsed, status: 'active' });
    return globalValueLookupSchema.parse(
      pageOut(page, parsed, (row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        groupCode: row.groupCode,
        sequence: row.sequence,
      })),
    );
  });
}

export async function listGlobalLists(caller: ReferenceCaller): Promise<GlobalListsData> {
  assertCorporate(caller.auth, VIEW);
  return readInTenant(caller, async (tx) =>
    globalListsSchema.parse({ rows: await listListsWithCounts(tx) }),
  );
}

export async function listGlobalValues(
  caller: ReferenceCaller,
  listCode: string,
  query: unknown,
): Promise<GlobalValuePage> {
  assertCorporate(caller.auth, VIEW);
  const parsed = parseQuery(globalValueListQuerySchema, query);
  return readInTenant(caller, async (tx) => {
    const list = await findList(tx, listCode);
    if (!list) {
      throw notFound();
    }
    const page = await pageValues(tx, list.id, parsed);
    return globalValuePageSchema.parse(pageOut(page, parsed, toData));
  });
}

export async function createGlobalValue(
  deps: ReferenceWriteDeps,
  listCode: string,
  body: unknown,
): Promise<{ data: GlobalValueData }> {
  assertCorporate(deps.auth, SAVE);
  const result = await executeWrite(await writeCaller(deps), createCommand(listCode), body);
  return { data: globalValueSchema.parse(result.data) };
}

export async function updateGlobalValue(
  deps: ReferenceWriteDeps,
  listCode: string,
  code: string,
  body: unknown,
): Promise<{ data: GlobalValueData }> {
  assertCorporate(deps.auth, EDIT);
  const result = await executeWrite(await writeCaller(deps), updateCommand(listCode, code), body);
  return { data: globalValueSchema.parse(result.data) };
}

export async function loadStandardLists(deps: ReferenceWriteDeps): Promise<{ data: StandardLoad }> {
  assertCorporate(deps.auth, SAVE);
  const result = await executeWrite(await writeCaller(deps), standardCommand(), {});
  return { data: standardLoadSchema.parse(result.data) };
}

function createCommand(listCode: string): WriteCommand<CreateGlobalValueInput, GlobalValueRecord> {
  return {
    module: 'reference',
    entity: 'global_value',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createGlobalValueSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async ({ tx, input, stamp }) => {
      const list = await findList(tx, listCode);
      if (!list) {
        throw notFound();
      }
      if (list.requiresGroup && input.groupCode === null) {
        throw invalid('groupCode', referenceGroupRequired);
      }
      if (!list.requiresGroup && input.groupCode !== null) {
        throw invalid('groupCode', referenceGroupNotUsed);
      }
      if (await findValueByCode(tx, list.id, input.code)) {
        throw invalid('code', referenceAlreadyExists);
      }
      if (input.groupCode !== null && (await findValueByGroup(tx, list.id, input.groupCode))) {
        throw invalid('groupCode', referenceAlreadyExists);
      }
      const id = uuidv7();
      try {
        await insertValue(tx, {
          id,
          listId: list.id,
          code: input.code,
          name: input.name,
          sequence: input.sequence ?? (await nextSequence(tx, list.id)),
          remarks: input.remarks,
          groupCode: input.groupCode,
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
  listCode: string,
  code: string,
): WriteCommand<UpdateGlobalValueInput, GlobalValueRecord> {
  return {
    module: 'reference',
    entity: 'global_value',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updateGlobalValueSchema,
    expectedVersion: (input) => input.version,
    load: async (tx) => {
      const list = await findList(tx, listCode);
      return list ? findValueByCode(tx, list.id, code) : null;
    },
    write: async ({ tx, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      const written = await updateValue(tx, existing, input, stamp);
      if (written === 'conflict') {
        return 'conflict';
      }
      return reread(tx, existing.id);
    },
    auditedRows: ({ existing }, record) => [
      {
        entity: 'global_value',
        entityId: record.id,
        action: 'update',
        branchId: null,
        fields: [
          { field: 'name', before: existing?.name ?? null, after: record.name },
          { field: 'sequence', before: existing?.sequence ?? null, after: record.sequence },
          { field: 'remarks', before: existing?.remarks ?? null, after: record.remarks },
          { field: 'active', before: existing?.active ?? null, after: record.active },
        ],
      },
    ],
    toData: (record) => toData(record),
  };
}

interface StandardRecord {
  readonly id: string;
  readonly version: number;
  readonly updatedAt: Date;
  readonly updatedBy: string;
  readonly created: number;
  readonly existing: number;
  readonly rows: readonly AuditedRow[];
}

/** Loads the standard lists and their values. A list or value that is there is left as it is. */
function standardCommand(): WriteCommand<Record<string, never>, StandardRecord> {
  return {
    module: 'reference',
    entity: 'global_value',
    permission: { kind: 'catalogue', key: SAVE },
    schema: z.object({}) as z.ZodType<Record<string, never>>,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async ({ tx, stamp }) => {
      let created = 0;
      let existing = 0;
      const rows: AuditedRow[] = [];
      for (const definition of standardLists) {
        let list = await findList(tx, definition.code);
        if (list) {
          existing += 1;
        } else {
          const id = uuidv7();
          await insertList(tx, {
            id,
            code: definition.code,
            name: definition.name,
            requiresGroup: definition.requiresGroup,
            stamp,
          });
          list = await findList(tx, definition.code);
          created += 1;
          rows.push({
            entity: 'global_list',
            entityId: id,
            action: 'insert',
            branchId: null,
            fields: [
              { field: 'code', after: definition.code },
              { field: 'name', after: definition.name },
            ],
          });
        }
        if (!list) {
          throw new Error('The list was not visible after insert.');
        }
        for (const value of definition.values) {
          if (await findValueByCode(tx, list.id, value.code)) {
            existing += 1;
            continue;
          }
          const id = uuidv7();
          await insertValue(tx, {
            id,
            listId: list.id,
            code: value.code,
            name: value.name,
            sequence: value.sequence,
            remarks: value.remarks ?? null,
            groupCode: value.groupCode ?? null,
            stamp,
          });
          created += 1;
          rows.push({
            entity: 'global_value',
            entityId: id,
            action: 'insert',
            branchId: null,
            fields: [
              { field: 'list', after: definition.code },
              { field: 'code', after: value.code },
              { field: 'name', after: value.name },
              { field: 'group_code', after: value.groupCode ?? null },
            ],
          });
        }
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
              entity: 'global_list',
              entityId: record.id,
              action: 'update',
              branchId: null,
              fields: [{ field: 'standard_load', after: 'nothing to add' }],
            },
          ],
    toData: (record) => ({ created: record.created, existing: record.existing }),
  };
}

async function reread(tx: AppDatabase, id: string): Promise<GlobalValueRecord> {
  const saved = await findValueById(tx, id);
  if (!saved) {
    throw new Error('The value was not visible after the write.');
  }
  return saved;
}

function insertRow(record: GlobalValueRecord): AuditedRow {
  return {
    entity: 'global_value',
    entityId: record.id,
    action: 'insert',
    branchId: null,
    fields: [
      { field: 'list', after: record.listCode },
      { field: 'code', after: record.code },
      { field: 'name', after: record.name },
      { field: 'sequence', after: record.sequence },
      { field: 'remarks', after: record.remarks },
      { field: 'group_code', after: record.groupCode },
      { field: 'active', after: record.active },
    ],
  };
}

function toData(record: GlobalValueRecord): GlobalValueData {
  return {
    id: record.id,
    listCode: record.listCode,
    code: record.code,
    name: record.name,
    sequence: record.sequence,
    remarks: record.remarks,
    groupCode: record.groupCode,
    active: record.active,
    ...timestamps(record),
  };
}
