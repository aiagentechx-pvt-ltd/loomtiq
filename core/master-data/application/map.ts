import {
  itemSchema,
  itemVariantSchema,
  masterPartySchema,
  type ItemData,
  type ItemVariantData,
  type MasterPartyData,
} from '@loomtiq/contracts';
import type { ItemRecord, ItemVariantRecord } from '../infra/item-repository';
import type { PartyRecord } from '../infra/party-repository';
import { timestamps } from './deps';

export function toItemData(record: ItemRecord): ItemData {
  return itemSchema.parse({
    id: record.id,
    code: record.code,
    name: record.name,
    baseUnitId: record.baseUnitId,
    baseDecimals: record.baseDecimals,
    roundMode: record.roundMode,
    // The column arrives with #1455; until then no item has a class.
    itemClass: null,
    active: record.active,
    ...timestamps(record),
  });
}

export function toVariantData(record: ItemVariantRecord): ItemVariantData {
  return itemVariantSchema.parse({
    id: record.id,
    itemId: record.itemId,
    code: record.code,
    label: record.label,
    sku: record.sku,
    gtin: record.gtin,
    active: record.active,
    ...timestamps(record),
  });
}

export function toPartyData(record: PartyRecord): MasterPartyData {
  return masterPartySchema.parse({
    id: record.id,
    code: record.code,
    name: record.name,
    role: record.role,
    active: record.active,
    ...timestamps(record),
  });
}
