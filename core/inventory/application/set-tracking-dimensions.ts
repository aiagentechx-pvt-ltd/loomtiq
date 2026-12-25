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

/** Sets lot, expiry and handling-unit tracking. A change that would strand on-hand stock is refused. */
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
    await upsertTrackingDimensions(tx, stamp, {
      itemId: input.itemId,
      lotTracked: input.lotTracked,
      expiryRequired: input.expiryRequired,
      handlingUnitTracked: input.handlingUnitTracked,
    });
    return {
      result: {
        commandId: input.commandId,
        itemId: input.itemId,
        lotTracked: input.lotTracked,
        expiryRequired: input.expiryRequired,
        handlingUnitTracked: input.handlingUnitTracked,
        // Not stored yet, so the answer never claims a life that was not kept (#1544 saves it).
        shelfLife: null,
        receiptMinimumLife: null,
        dispatchMinimumLife: null,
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
          ],
        },
      ],
    };
  },
};
