import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  createItemVariantSchema,
  itemMasterMessages,
  itemVariantSchema,
  updateItemVariantSchema,
  type CreateItemVariantInput,
  type ItemVariantData,
  type UpdateItemVariantInput,
} from '@loomtiq/contracts';
import { executeWrite, isUniqueViolation, type WriteCommand } from '@loomtiq/write';
import { itemEdit, itemSave } from '../domain/permissions';
import {
  findItem,
  findVariant,
  findVariantByCode,
  findVariantByGtin,
  insertVariant,
  updateVariant as persistVariant,
  type ItemVariantRecord,
} from '../infra/item-repository';
import {
  assertCorporate,
  invalid,
  UUID,
  writeCaller,
  type MasterDataWriteDeps,
} from './deps';
import { ItemChangeListeners } from './item-listeners';
import { toItemData, toVariantData } from './map';

const SAVE = permissionKey(itemSave);
const EDIT = permissionKey(itemEdit);

export async function createItemVariant(
  deps: MasterDataWriteDeps,
  body: unknown,
): Promise<Record<'data', ItemVariantData>> {
  assertCorporate(deps.auth, SAVE);
  const result = await executeWrite(await writeCaller(deps), createVariantCommand(deps), body);
  return { ['data']: itemVariantSchema.parse(result['data']) };
}

export async function updateItemVariant(
  deps: MasterDataWriteDeps,
  id: string,
  body: unknown,
): Promise<Record<'data', ItemVariantData>> {
  assertCorporate(deps.auth, EDIT);
  const result = await executeWrite(await writeCaller(deps), updateVariantCommand(deps, id), body);
  return { ['data']: itemVariantSchema.parse(result['data']) };
}

function createVariantCommand(
  deps: MasterDataWriteDeps,
): WriteCommand<CreateItemVariantInput, ItemVariantRecord> {
  return {
    module: 'master-data',
    entity: 'item_variant',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createItemVariantSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    uniqueField: { field: 'code', message: itemMasterMessages.variantCodeTaken },
    write: async ({ tx, input, stamp }) => {
      const parent = await findItem(tx, input.itemId);
      if (!parent) {
        throw invalid('itemId', itemMasterMessages.itemNotFound);
      }
      if (!parent.active) {
        throw invalid('itemId', itemMasterMessages.itemInactive);
      }
      if (await findVariantByCode(tx, parent.id, input.code)) {
        throw invalid('code', itemMasterMessages.variantCodeTaken);
      }
      if (input.gtin !== null && (await findVariantByGtin(tx, input.gtin))) {
        throw invalid('gtin', itemMasterMessages.variantGtinTaken);
      }
      const id = uuidv7();
      await insertVariant(tx, {
        id,
        itemId: parent.id,
        code: input.code,
        label: input.label,
        sku: input.sku,
        gtin: input.gtin,
        stamp,
      });
      const saved = await rereadVariant(tx, id);
      await notifyVariantChange({ deps, tx, tenantId: stamp.tenantId, itemId: parent.id, variant: saved });
      return saved;
    },
    auditedRows: (_session, record) => [
      {
        entity: 'item_variant',
        entityId: record.id,
        action: 'insert',
        branchId: null,
        fields: [
          { field: 'item_id', after: record.itemId },
          { field: 'code', after: record.code },
          { field: 'label', after: record.label },
          { field: 'sku', after: record.sku },
          { field: 'gtin', after: record.gtin },
          { field: 'active', after: record.active },
        ],
      },
    ],
    toData: (record) => toVariantData(record),
  };
}

function updateVariantCommand(
  deps: MasterDataWriteDeps,
  id: string,
): WriteCommand<UpdateItemVariantInput, ItemVariantRecord> {
  return {
    module: 'master-data',
    entity: 'item_variant',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updateItemVariantSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => (UUID.test(id) ? findVariant(tx, id) : Promise.resolve(null)),
    write: (session) => writeVariantUpdate(deps, session),
    auditedRows: ({ existing }, record) => [
      {
        entity: 'item_variant',
        entityId: record.id,
        action: 'update',
        branchId: null,
        fields: [
          { field: 'label', before: existing?.label ?? null, after: record.label },
          { field: 'sku', before: existing?.sku ?? null, after: record.sku },
          { field: 'gtin', before: existing?.gtin ?? null, after: record.gtin },
          { field: 'active', before: existing?.active ?? null, after: record.active },
        ],
      },
    ],
    toData: (record) => toVariantData(record),
  };
}

async function writeVariantUpdate(
  deps: MasterDataWriteDeps,
  session: {
    tx: AppDatabase;
    input: UpdateItemVariantInput;
    existing: ItemVariantRecord | null;
    stamp: { tenantId: string; actorId: string; at: Date; version: number };
  },
): Promise<ItemVariantRecord | 'conflict'> {
  const { tx, input, existing, stamp } = session;
  if (!existing) {
    return 'conflict';
  }
  const parent = await findItem(tx, existing.itemId);
  if (!parent) {
    throw invalid('itemId', itemMasterMessages.itemNotFound);
  }
  if (input.active && !existing.active && !parent.active) {
    throw invalid('active', itemMasterMessages.itemInactive);
  }
  if (input.gtin !== null && (await findVariantByGtin(tx, input.gtin, existing.id))) {
    throw invalid('gtin', itemMasterMessages.variantGtinTaken);
  }
  try {
    const written = await persistVariant(tx, {
      current: { id: existing.id, version: existing.version },
      input: {
        label: input.label,
        sku: input.sku,
        gtin: input.gtin,
        active: input.active,
      },
      stamp,
    });
    if (written === 'conflict') {
      return 'conflict';
    }
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw invalid('gtin', itemMasterMessages.variantGtinTaken);
    }
    throw error;
  }
  const saved = await rereadVariant(tx, existing.id);
  await notifyVariantChange({
    deps,
    tx,
    tenantId: stamp.tenantId,
    itemId: parent.id,
    variant: saved,
  });
  return saved;
}

async function rereadVariant(tx: AppDatabase, id: string): Promise<ItemVariantRecord> {
  const saved = await findVariant(tx, id);
  if (!saved) {
    throw new Error('The variant was not visible after the write.');
  }
  return saved;
}

async function notifyVariantChange(options: {
  deps: MasterDataWriteDeps;
  tx: AppDatabase;
  tenantId: string;
  itemId: string;
  variant: ItemVariantRecord;
}): Promise<void> {
  const parent = await findItem(options.tx, options.itemId);
  if (!parent) {
    throw new Error('The item was not visible after the variant write.');
  }
  const listeners = options.deps.listeners ?? new ItemChangeListeners();
  await listeners.notify({
    tx: options.tx,
    tenantId: options.tenantId,
    change: { item: toItemData(parent), variant: toVariantData(options.variant) },
  });
}
