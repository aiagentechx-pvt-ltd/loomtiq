import { z } from 'zod';
import { lifeSpanLimits, lifeSpanUnits } from '@loomtiq/contracts';
import type { ReadShelfLifeRules } from '@loomtiq/inventory';
import { defineGroup, resolveSettings, TENANT_LEVEL, type SettingsDeps } from '@loomtiq/settings';

const SHELF_LIFE_GROUP = 'shelf_life';
const receiptShortLifeOptions = ['warn', 'refuse'] as const;
/** A setting always has a value, so an amount of zero stands for "no minimum". */
const NO_MINIMUM = 0;

/** What a tenant requires of a lot's life at receipt and at dispatch (ADR-0038 D4). An item's own minimum replaces the one here. */
export const shelfLifeGroup = defineGroup({
  key: SHELF_LIFE_GROUP,
  labelKey: 'settings.shelfLife',
  attributes: {
    receipt_short_life: {
      kind: 'enum',
      default: 'warn',
      options: receiptShortLifeOptions,
      labelKey: 'settings.shelfLife.receiptShortLife',
      levels: [TENANT_LEVEL],
    },
    dispatch_min_life_amount: {
      kind: 'integer',
      default: NO_MINIMUM,
      min: NO_MINIMUM,
      max: lifeSpanLimits.amountMax,
      labelKey: 'settings.shelfLife.dispatchMinLifeAmount',
      levels: [TENANT_LEVEL],
    },
    dispatch_min_life_unit: {
      kind: 'enum',
      default: 'day',
      options: lifeSpanUnits,
      labelKey: 'settings.shelfLife.dispatchMinLifeUnit',
      levels: [TENANT_LEVEL],
    },
  },
});

const shelfLifeValuesSchema = z.object({
  receipt_short_life: z.enum(receiptShortLifeOptions),
  dispatch_min_life_amount: z.number().int(),
  dispatch_min_life_unit: z.enum(lifeSpanUnits),
});

/** Gives inventory and shipping the tenant's rules as they apply at a branch on its business date. */
export function shelfLifeRulesPort(settings: SettingsDeps): ReadShelfLifeRules {
  return async (tx, { tenantId, branchId, at }) => {
    const values = shelfLifeValuesSchema.parse(
      await resolveSettings(tx, settings, {
        tenantId,
        group: SHELF_LIFE_GROUP,
        unitId: branchId,
        at,
      }),
    );
    const amount = values.dispatch_min_life_amount;
    return {
      receiptShortLife: values.receipt_short_life,
      dispatchMinimumLife:
        amount === NO_MINIMUM ? null : { amount, unit: values.dispatch_min_life_unit },
    };
  };
}
