import type { z } from 'zod';
import { permissionKey } from '@loomtiq/auth';
import {
  itemMasterMessages,
  setTrackingDimensionsSchema,
  trackingDimensionsResultSchema,
  trackingErrors,
  type SetTrackingDimensionsInput,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { trackingPolicySave } from '../domain/permissions';
import { findItemCopy } from '../infra/item-copy-repository';
import {
  findStrandedDimension,
  findTrackingDimensionsForItems,
  upsertTrackingDimensions,
  type LifeRules,
  type TrackingDimensions,
} from '../infra/tracking-policy-repository';
import { refuse, refuseWith } from './line-support';

type DimensionsResult = z.infer<typeof trackingDimensionsResultSchema>;

const notTracked: TrackingDimensions = {
  lotTracked: false,
  expiryRequired: false,
  handlingUnitTracked: false,
};

/** The policy is one row per tenant, so only a scope that covers every branch may set it. */
const trackingDimensionsNeedCorporateScope =
  'Setting tracking dimensions needs a scope that covers every branch of the tenant.';

function changeDirection(stored: boolean, next: boolean): 'on' | 'off' | null {
  if (stored === next) {
    return null;
  }
  if (next) {
    return 'on';
  }
  return 'off';
}

/** The command states the whole policy, so a span left out is cleared. */
function lifeRulesOf(input: SetTrackingDimensionsInput): LifeRules {
  return {
    shelfLife: input.shelfLife ?? null,
    receiptMinimumLife: input.receiptMinimumLife ?? null,
    dispatchMinimumLife: input.dispatchMinimumLife ?? null,
  };
}

function lifeAuditFields({ shelfLife, receiptMinimumLife, dispatchMinimumLife }: LifeRules) {
  return [
    { field: 'shelf_life_amount', after: shelfLife?.amount ?? null },
    { field: 'shelf_life_unit', after: shelfLife?.unit ?? null },
    { field: 'receipt_min_life_amount', after: receiptMinimumLife?.amount ?? null },
    { field: 'receipt_min_life_unit', after: receiptMinimumLife?.unit ?? null },
    { field: 'dispatch_min_life_amount', after: dispatchMinimumLife?.amount ?? null },
    { field: 'dispatch_min_life_unit', after: dispatchMinimumLife?.unit ?? null },
  ];
}

/** Sets lot, expiry and handling-unit tracking, shelf life and the two minimum lives. A change that would strand on-hand stock is refused. */
export const setTrackingDimensionsCommand: CommandDefinition<
  SetTrackingDimensionsInput,
  DimensionsResult
> = {
  module: 'inventory',
  name: 'set_tracking_dimensions',
  permission: { kind: 'catalogue', key: permissionKey(trackingPolicySave) },
  schema: setTrackingDimensionsSchema,
  commandId: (input) => input.commandId,
  resultSchema: trackingDimensionsResultSchema,
  handle: async ({ input, tx, stamp, auth }) => {
    if (auth.assignment.level !== 'corporate') {
      refuse('itemId', trackingDimensionsNeedCorporateScope, input.itemId);
    }
    if (!(await findItemCopy(tx, input.itemId))) {
      refuse('itemId', itemMasterMessages.itemNotFound, input.itemId);
    }
    const stored = {
      ...notTracked,
      ...(await findTrackingDimensionsForItems(tx, [input.itemId])).get(input.itemId),
    };
    const lotChange = changeDirection(stored.lotTracked, input.lotTracked);
    const handlingUnitChange = changeDirection(
      stored.handlingUnitTracked,
      input.handlingUnitTracked,
    );
    if (lotChange !== null || handlingUnitChange !== null) {
      const stranded = await findStrandedDimension(tx, input.itemId, {
        lotChange,
        handlingUnitChange,
      });
      if (stranded !== null) {
        refuseWith(trackingErrors.trackingChangeStrandsStock, stranded, input.itemId);
      }
    }
    const lifeRules = lifeRulesOf(input);
    await upsertTrackingDimensions(tx, stamp, {
      itemId: input.itemId,
      lotTracked: input.lotTracked,
      expiryRequired: input.expiryRequired,
      handlingUnitTracked: input.handlingUnitTracked,
      ...lifeRules,
    });
    return {
      result: {
        commandId: input.commandId,
        itemId: input.itemId,
        lotTracked: input.lotTracked,
        expiryRequired: input.expiryRequired,
        handlingUnitTracked: input.handlingUnitTracked,
        ...lifeRules,
        // The policy saves its lot conversion with #1567 (ADR-0037 D1); until then it names none.
        lotConversion: null,
      },
      auditedRows: [
        {
          entity: 'tracking_policy',
          entityId: input.itemId,
          action: 'update',
          branchId: null,
          fields: [
            { field: 'lot_tracked', after: input.lotTracked },
            { field: 'expiry_required', after: input.expiryRequired },
            { field: 'handling_unit_tracked', after: input.handlingUnitTracked },
            ...lifeAuditFields(lifeRules),
          ],
        },
      ],
    };
  },
};
