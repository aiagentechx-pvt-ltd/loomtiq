import { uuidv7 } from '@loomtiq/db';
import type { ItemData, ItemVariantData } from '@loomtiq/contracts';

const stamp = {
  createdAt: '2026-01-15T10:00:00.000Z',
  createdBy: '01900000-0000-7000-8000-000000000001',
  updatedAt: '2026-01-15T10:00:00.000Z',
  updatedBy: '01900000-0000-7000-8000-000000000001',
};

export function sampleItem(overrides: Partial<ItemData> = {}): ItemData {
  return {
    id: overrides.id ?? uuidv7(),
    code: overrides.code ?? 'BOLT',
    name: overrides.name ?? 'Bolt',
    baseUnitId: overrides.baseUnitId ?? uuidv7(),
    baseDecimals: overrides.baseDecimals ?? 0,
    roundMode: overrides.roundMode ?? 'half-up',
    itemClass: overrides.itemClass ?? null,
    active: overrides.active ?? true,
    version: overrides.version ?? 1,
    createdAt: overrides.createdAt ?? stamp.createdAt,
    createdBy: overrides.createdBy ?? stamp.createdBy,
    updatedAt: overrides.updatedAt ?? stamp.updatedAt,
    updatedBy: overrides.updatedBy ?? stamp.updatedBy,
  };
}

export function sampleVariant(
  itemId: string,
  overrides: Partial<ItemVariantData> = {},
): ItemVariantData {
  return {
    id: overrides.id ?? uuidv7(),
    itemId,
    code: overrides.code ?? 'M8',
    label: overrides.label ?? 'M8 hex',
    sku: overrides.sku ?? null,
    gtin: overrides.gtin ?? null,
    active: overrides.active ?? true,
    version: overrides.version ?? 1,
    createdAt: overrides.createdAt ?? stamp.createdAt,
    createdBy: overrides.createdBy ?? stamp.createdBy,
    updatedAt: overrides.updatedAt ?? stamp.updatedAt,
    updatedBy: overrides.updatedBy ?? stamp.updatedBy,
  };
}
