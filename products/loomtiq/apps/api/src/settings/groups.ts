import { defineGroup, TENANT_LEVEL, type GroupDefinition } from '@loomtiq/settings';
import { unitLevels } from '@loomtiq/contracts';
import { qualityWorklistGroup } from './quality-worklist';
import { shelfLifeGroup } from './shelf-life';
import { samplingNumbersGroup, type StandardWithPlan } from './sampling-numbers';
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

/**
 * Every group the host declares. The groups of limits and of sampling numbers are there only when a
 * standard of the pack has limits, or a plan.
 */
export function declaredGroups(
  standardsWithLimits: readonly StandardWithLimits[],
  standardsWithPlan: readonly StandardWithPlan[],
): GroupDefinition[] {
  return [
    negativeStockGroup,
    ...(standardsWithLimits.length > 0 ? [standardLimitsGroup(standardsWithLimits)] : []),
    ...(standardsWithPlan.length > 0 ? [samplingNumbersGroup(standardsWithPlan)] : []),
    shelfLifeGroup,
    qualityWorklistGroup,
  ];
}
