import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  createItemVariantSchema,
  itemMasterMessages,
  itemVariantSchema,
  updateItemVariantSchema,
  type AttributeValue,
  type CreateItemVariantInput,
  type ItemVariantData,
  type UpdateItemVariantInput,
} from '@loomtiq/contracts';
import {
  executeWrite,
  isUniqueViolation,
  type WriteCommand,
  type WriteSession,
} from '@loomtiq/write';
import { itemEdit, itemSave } from '../domain/permissions';
import { appendAttributeValues, findCurrentValues } from '../infra/attribute-value-repository';
import {
  findItem,
  findItemForShare,
  findVariant,
  findVariantByCode,
  findVariantByGtin,
  insertVariant,
  updateVariant as persistVariant,
  type ItemVariantRecord,
} from '../infra/item-repository';
import { assertCorporate, invalid, UUID, writeCaller, type MasterDataWriteDeps } from './deps';
import { acceptAttributes, attributeAuditFields, attributeRows } from './item-attributes';
import { assertVariantComplete } from './item-class';
import { ItemChangeListeners } from './item-listeners';
import { toItemData, toVariantData } from './map';

const SAVE = permissionKey(itemSave);
const EDIT = permissionKey(itemEdit);

/** A variant with its own current values, without those it takes from its item. */
interface VariantWithValues extends ItemVariantRecord {
  readonly attributes: readonly AttributeValue[];
}

interface VariantToUpdate {
  readonly id: string;
  /** When given, the variant must belong to this item. */
  readonly itemId?: string;
}

export async function createItemVariant(
  deps: MasterDataWriteDeps,
  body: unknown,
): Promise<Record<'data', ItemVariantData>> {
  assertCorporate(deps.auth, SAVE);
  const result = await executeWrite(await writeCaller(deps), createVariantCommand(deps), body);
  return { ['data']: itemVariantSchema.parse(result['data']) };
}

export function updateItemVariant(
  deps: MasterDataWriteDeps,
  id: string,
  body: unknown,
): Promise<Record<'data', ItemVariantData>> {
  return saveVariantUpdate(deps, { id }, body);
}

/** As `updateItemVariant`, but a variant of another item is not found. */
export function updateVariantOfItem(
  deps: MasterDataWriteDeps,
  variant: { id: string; itemId: string },
  body: unknown,
): Promise<Record<'data', ItemVariantData>> {
  return saveVariantUpdate(deps, variant, body);
}

async function saveVariantUpdate(
  deps: MasterDataWriteDeps,
  variant: VariantToUpdate,
  body: unknown,
): Promise<Record<'data', ItemVariantData>> {
  assertCorporate(deps.auth, EDIT);
  const command = updateVariantCommand(deps, variant);
  const result = await executeWrite(await writeCaller(deps), command, body);
  return { ['data']: itemVariantSchema.parse(result['data']) };
}

function createVariantCommand(
  deps: MasterDataWriteDeps,
): WriteCommand<CreateItemVariantInput, VariantWithValues> {
  return {
    module: 'master-data',
    entity: 'item_variant',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createItemVariantSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    uniqueField: { field: 'code', message: itemMasterMessages.variantCodeTaken },
    write: (session) => writeNewVariant(deps, session),
    auditedRows: ({ input }, record) => [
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
          ...attributeAuditFields(input.attributes, { after: record.attributes }),
        ],
      },
    ],
    toData: (record) => toVariantData(record),
  };
}

function updateVariantCommand(
  deps: MasterDataWriteDeps,
  { id, itemId }: VariantToUpdate,
): WriteCommand<UpdateItemVariantInput, VariantWithValues> {
  return {
    module: 'master-data',
    entity: 'item_variant',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updateItemVariantSchema,
    expectedVersion: (input) => input.version,
    load: async (tx) => {
      const found = UUID.test(id) ? await findVariantWithValues(tx, id) : null;
      const isOfAnotherItem = itemId !== undefined && found?.itemId !== itemId.toLowerCase();
      return isOfAnotherItem ? null : found;
    },
    write: (session) => writeVariantUpdate(deps, session),
    auditedRows: ({ input, existing }, record) => [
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
          ...attributeAuditFields(input.attributes, {
            before: existing?.attributes ?? [],
            after: record.attributes,
          }),
        ],
      },
    ],
    toData: (record) => toVariantData(record),
  };
}

async function writeNewVariant(
  deps: MasterDataWriteDeps,
  { tx, input, stamp }: WriteSession<CreateItemVariantInput, VariantWithValues>,
): Promise<VariantWithValues> {
  const parent = await findItemForShare(tx, input.itemId);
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
  const accepted = acceptAttributes(deps.definitions, 'variant', input.attributes);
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
  const subject = { itemId: parent.id, variantId: id, subjectVersion: stamp.version };
  await appendAttributeValues(tx, stamp, attributeRows(accepted, subject));
  const saved = await rereadVariant(tx, id);
  await assertVariantComplete(tx, deps.definitions, { item: parent, variantCode: saved.code });
  await notifyVariantChange({
    deps,
    tx,
    tenantId: stamp.tenantId,
    itemId: parent.id,
    variant: saved,
  });
  return saved;
}

async function writeVariantUpdate(
  deps: MasterDataWriteDeps,
  { tx, input, existing, stamp }: WriteSession<UpdateItemVariantInput, VariantWithValues>,
): Promise<VariantWithValues | 'conflict'> {
  if (!existing) {
    return 'conflict';
  }
  const parent = await findItemForShare(tx, existing.itemId);
  if (!parent) {
    throw invalid('itemId', itemMasterMessages.itemNotFound);
  }
  if (input.active && !existing.active && !parent.active) {
    throw invalid('active', itemMasterMessages.itemInactive);
  }
  if (input.gtin !== null && (await findVariantByGtin(tx, input.gtin, existing.id))) {
    throw invalid('gtin', itemMasterMessages.variantGtinTaken);
  }
  const accepted = acceptAttributes(deps.definitions, 'variant', input.attributes);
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
  const subject = { itemId: parent.id, variantId: existing.id, subjectVersion: stamp.version };
  await appendAttributeValues(tx, stamp, attributeRows(accepted, subject));
  const saved = await rereadVariant(tx, existing.id);
  // Another edit is not checked: the pack may have added a requirement since.
  if (saved.active && (!existing.active || accepted.length > 0)) {
    await assertVariantComplete(tx, deps.definitions, { item: parent, variantCode: saved.code });
  }
  await notifyVariantChange({
    deps,
    tx,
    tenantId: stamp.tenantId,
    itemId: parent.id,
    variant: saved,
  });
  return saved;
}

async function findVariantWithValues(
  tx: AppDatabase,
  id: string,
): Promise<VariantWithValues | null> {
  const found = await findVariant(tx, id);
  if (!found) {
    return null;
  }
  const values = await findCurrentValues(tx, [found.itemId]);
  const ownValues = values.filter((value) => value.variantId === found.id);
  return { ...found, attributes: ownValues.map((value) => value.attribute) };
}

async function rereadVariant(tx: AppDatabase, id: string): Promise<VariantWithValues> {
  const saved = await findVariantWithValues(tx, id);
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
