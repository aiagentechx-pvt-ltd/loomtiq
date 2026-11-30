import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  createItemSchema,
  itemMasterMessages,
  itemSchema,
  updateItemSchema,
  type CreateItemInput,
  type ItemData,
  type UpdateItemInput,
} from '@loomtiq/contracts';
import { executeWrite, type WriteCommand } from '@loomtiq/write';
import { itemEdit, itemSave } from '../domain/permissions';
import {
  findItem,
  insertItem,
  updateItem as persistItem,
  type ItemRecord,
} from '../infra/item-repository';
import {
  assertCorporate,
  invalid,
  UUID,
  writeCaller,
  type MasterDataWriteDeps,
} from './deps';
import { ItemChangeListeners } from './item-listeners';
import { toItemData } from './map';

const SAVE = permissionKey(itemSave);
const EDIT = permissionKey(itemEdit);

export async function createItem(
  deps: MasterDataWriteDeps,
  body: unknown,
): Promise<Record<'data', ItemData>> {
  assertCorporate(deps.auth, SAVE);
  const result = await executeWrite(await writeCaller(deps), createItemCommand(deps), body);
  return { ['data']: itemSchema.parse(result['data']) };
}

export async function updateItem(
  deps: MasterDataWriteDeps,
  id: string,
  body: unknown,
): Promise<Record<'data', ItemData>> {
  assertCorporate(deps.auth, EDIT);
  const result = await executeWrite(await writeCaller(deps), updateItemCommand(deps, id), body);
  return { ['data']: itemSchema.parse(result['data']) };
}

function createItemCommand(
  deps: MasterDataWriteDeps,
): WriteCommand<CreateItemInput, ItemRecord> {
  return {
    module: 'master-data',
    entity: 'item',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createItemSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    uniqueField: { field: 'code', message: itemMasterMessages.itemCodeTaken },
    write: async ({ tx, input, stamp }) => {
      if (!(await deps.isActiveUnit(tx, input.baseUnitId))) {
        throw invalid('baseUnitId', itemMasterMessages.unitNotFound);
      }
      const id = uuidv7();
      await insertItem(tx, {
        id,
        code: input.code,
        name: input.name,
        baseUnitId: input.baseUnitId,
        baseDecimals: input.baseDecimals,
        roundMode: input.roundMode,
        stamp,
      });
      const saved = await rereadItem(tx, id);
      await notifyItemChange({ deps, tx, tenantId: stamp.tenantId, record: saved });
      return saved;
    },
    auditedRows: (_session, record) => [
      {
        entity: 'item',
        entityId: record.id,
        action: 'insert',
        branchId: null,
        fields: [
          { field: 'code', after: record.code },
          { field: 'name', after: record.name },
          { field: 'base_unit_id', after: record.baseUnitId },
          { field: 'base_decimals', after: record.baseDecimals },
          { field: 'round_mode', after: record.roundMode },
          { field: 'active', after: record.active },
        ],
      },
    ],
    toData: (record) => toItemData(record),
  };
}

function updateItemCommand(
  deps: MasterDataWriteDeps,
  id: string,
): WriteCommand<UpdateItemInput, ItemRecord> {
  return {
    module: 'master-data',
    entity: 'item',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updateItemSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => (UUID.test(id) ? findItem(tx, id) : Promise.resolve(null)),
    write: async ({ tx, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      const written = await persistItem(tx, {
        current: { id: existing.id, version: existing.version },
        input: { name: input.name, active: input.active },
        stamp,
      });
      if (written === 'conflict') {
        return 'conflict';
      }
      const saved = await rereadItem(tx, existing.id);
      await notifyItemChange({ deps, tx, tenantId: stamp.tenantId, record: saved });
      return saved;
    },
    auditedRows: ({ existing }, record) => [
      {
        entity: 'item',
        entityId: record.id,
        action: 'update',
        branchId: null,
        fields: [
          { field: 'name', before: existing?.name ?? null, after: record.name },
          { field: 'active', before: existing?.active ?? null, after: record.active },
        ],
      },
    ],
    toData: (record) => toItemData(record),
  };
}

async function rereadItem(tx: AppDatabase, id: string): Promise<ItemRecord> {
  const saved = await findItem(tx, id);
  if (!saved) {
    throw new Error('The item was not visible after the write.');
  }
  return saved;
}

async function notifyItemChange(options: {
  deps: MasterDataWriteDeps;
  tx: AppDatabase;
  tenantId: string;
  record: ItemRecord;
}): Promise<void> {
  const listeners = options.deps.listeners ?? new ItemChangeListeners();
  await listeners.notify({
    tx: options.tx,
    tenantId: options.tenantId,
    change: { item: toItemData(options.record), variant: null },
  });
}
