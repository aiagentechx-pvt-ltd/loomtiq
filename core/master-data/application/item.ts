import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  createItemSchema,
  itemMasterMessages,
  itemSchema,
  updateItemSchema,
  type AttributeValue,
  type CreateItemInput,
  type ItemData,
  type UpdateItemInput,
} from '@loomtiq/contracts';
import { executeWrite, type AuditedRow, type WriteCommand, type WriteStamp } from '@loomtiq/write';
import { itemEdit, itemSave } from '../domain/permissions';
import { appendAttributeValues, findCurrentValues } from '../infra/attribute-value-repository';
import {
  findItem,
  insertItem,
  updateItem as persistItem,
  type ItemRecord,
} from '../infra/item-repository';
import { assertCorporate, invalid, UUID, writeCaller, type MasterDataWriteDeps } from './deps';
import { acceptAttributes, attributeAuditFields, attributeRows } from './item-attributes';
import { assertKnownClass, assertItemComplete } from './item-class';
import { ItemChangeListeners } from './item-listeners';
import { toItemData } from './map';

const SAVE = permissionKey(itemSave);
const EDIT = permissionKey(itemEdit);

/** An item with its own current values. Its variants' values are not here. */
interface ItemWithValues extends ItemRecord {
  readonly attributes: readonly AttributeValue[];
}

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
): WriteCommand<CreateItemInput, ItemWithValues> {
  return {
    module: 'master-data',
    entity: 'item',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createItemSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    uniqueField: { field: 'code', message: itemMasterMessages.itemCodeTaken },
    write: ({ tx, input, stamp }) => insertItemWithValues(tx, { deps, input, stamp }),
    auditedRows: ({ input }, record) => [newItemAudit(input, record)],
    toData: (record) => toItemData(record),
  };
}

function updateItemCommand(
  deps: MasterDataWriteDeps,
  id: string,
): WriteCommand<UpdateItemInput, ItemWithValues> {
  return {
    module: 'master-data',
    entity: 'item',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updateItemSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => (UUID.test(id) ? findItemWithValues(tx, id) : Promise.resolve(null)),
    write: async ({ tx, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      // Absent keeps the class and null removes it, so `??` would be wrong here.
      const { itemClass = existing.itemClass } = input;
      const classChanged = itemClass !== existing.itemClass;
      if (classChanged) {
        assertKnownClass(deps.definitions, itemClass);
      }
      const accepted = acceptAttributes(deps.definitions, 'item', input.attributes);
      const written = await persistItem(tx, {
        current: { id: existing.id, version: existing.version },
        input: { name: input.name, active: input.active, itemClass },
        stamp,
      });
      if (written === 'conflict') {
        return 'conflict';
      }
      const subject = { itemId: existing.id, variantId: null, subjectVersion: stamp.version };
      await appendAttributeValues(tx, stamp, attributeRows(accepted, subject));
      const saved = await rereadItem(tx, existing.id);
      if (classChanged || accepted.length > 0) {
        await assertItemComplete(tx, deps.definitions, saved);
      }
      await notifyItemChange({ deps, tx, tenantId: stamp.tenantId, record: saved });
      return saved;
    },
    auditedRows: ({ input, existing }, record) => [
      {
        entity: 'item',
        entityId: record.id,
        action: 'update',
        branchId: null,
        fields: [
          { field: 'name', before: existing?.name ?? null, after: record.name },
          { field: 'active', before: existing?.active ?? null, after: record.active },
          { field: 'item_class', before: existing?.itemClass ?? null, after: record.itemClass },
          ...attributeAuditFields(input.attributes, {
            before: existing?.attributes ?? [],
            after: record.attributes,
          }),
        ],
      },
    ],
    toData: (record) => toItemData(record),
  };
}

export function newItemAudit(input: CreateItemInput, record: ItemWithValues): AuditedRow {
  return {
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
      // Undefined writes no entry, so an item without a class reads as it did before classes.
      { field: 'item_class', after: record.itemClass ?? undefined },
      ...attributeAuditFields(input.attributes, { after: record.attributes }),
    ],
  };
}

/** Checks, stores and announces one new item with its values. The caller audits it. */
export async function insertItemWithValues(
  tx: AppDatabase,
  { deps, input, stamp }: { deps: MasterDataWriteDeps; input: CreateItemInput; stamp: WriteStamp },
): Promise<ItemWithValues> {
  if (!(await deps.isActiveUnit(tx, input.baseUnitId))) {
    throw invalid('baseUnitId', itemMasterMessages.unitNotFound);
  }
  assertKnownClass(deps.definitions, input.itemClass ?? null);
  const accepted = acceptAttributes(deps.definitions, 'item', input.attributes);
  const id = uuidv7();
  await insertItem(tx, {
    id,
    code: input.code,
    name: input.name,
    baseUnitId: input.baseUnitId,
    baseDecimals: input.baseDecimals,
    roundMode: input.roundMode,
    itemClass: input.itemClass,
    stamp,
  });
  const subject = { itemId: id, variantId: null, subjectVersion: stamp.version };
  await appendAttributeValues(tx, stamp, attributeRows(accepted, subject));
  const saved = await rereadItem(tx, id);
  await assertItemComplete(tx, deps.definitions, saved);
  await notifyItemChange({ deps, tx, tenantId: stamp.tenantId, record: saved });
  return saved;
}

async function findItemWithValues(tx: AppDatabase, id: string): Promise<ItemWithValues | null> {
  const found = await findItem(tx, id);
  if (!found) {
    return null;
  }
  const values = await findCurrentValues(tx, [id]);
  const ownValues = values.filter((value) => value.variantId === null);
  return { ...found, attributes: ownValues.map((value) => value.attribute) };
}

async function rereadItem(tx: AppDatabase, id: string): Promise<ItemWithValues> {
  const saved = await findItemWithValues(tx, id);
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
