import { defineGroup, TENANT_LEVEL, type GroupDefinition } from '@loomtiq/settings';
import { unitLevels } from '@loomtiq/contracts';
import { shelfLifeGroup } from './shelf-life';
import { standardLimitsGroup, type StandardWithLimits } from './standard-limits';

const everyLevel = [TENANT_LEVEL, ...unitLevels];

/**
 * POL-3: negative stock is a scoped setting per warehouse type, forbidden by default. The subject is
 * the warehouse type code. The warehouse type list is not validated until the reference master exists.
 * The inventory masters declare their own groups here as they arrive.
 */
export const negativeStockGroup = defineGroup({
  key: 'negative_stock',
  labelKey: 'settings.negativeStock',
  subject: { kind: 'warehouse_type', labelKey: 'settings.subject.warehouseType' },
  attributes: {
    allowed: {
      kind: 'boolean',
      default: false,
      labelKey: 'settings.negativeStock.allowed',
      levels: everyLevel,
    },
  },
});

/** Every group the host declares. The limits group is there only when a standard of the pack has limits. */
export function declaredGroups(standards: readonly StandardWithLimits[]): GroupDefinition[] {
  const limitGroups = standards.length > 0 ? [standardLimitsGroup(standards)] : [];
  return [negativeStockGroup, ...limitGroups, shelfLifeGroup];
}
