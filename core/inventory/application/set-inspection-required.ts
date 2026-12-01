import type { z } from 'zod';
import { permissionKey } from '@loomtiq/auth';
import {
  itemMasterMessages,
  setInspectionRequiredSchema,
  trackingPolicyResultSchema,
  type SetInspectionRequiredInput,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { trackingPolicySave } from '../domain/permissions';
import { findItemCopy } from '../infra/item-copy-repository';
import { upsertInspectionRequired } from '../infra/tracking-policy-repository';
import { refuse } from './line-support';

type PolicyResult = z.infer<typeof trackingPolicyResultSchema>;

/** Sets whether an item needs inspection. It affects only the receipts after it. */
export const setInspectionRequiredCommand: CommandDefinition<
  SetInspectionRequiredInput,
  PolicyResult
> = {
  module: 'inventory',
  name: 'set_inspection_required',
  permission: { kind: 'catalogue', key: permissionKey(trackingPolicySave) },
  schema: setInspectionRequiredSchema,
  commandId: (input) => input.commandId,
  resultSchema: trackingPolicyResultSchema,
  handle: async ({ input, tx, stamp }) => {
    if (!(await findItemCopy(tx, input.itemId))) {
      refuse('itemId', itemMasterMessages.itemNotFound, input.itemId);
    }
    await upsertInspectionRequired(tx, stamp, {
      itemId: input.itemId,
      inspectionRequired: input.inspectionRequired,
    });
    return {
      result: {
        commandId: input.commandId,
        itemId: input.itemId,
        inspectionRequired: input.inspectionRequired,
      },
      auditedRows: [
        {
          entity: 'tracking_policy',
          entityId: input.itemId,
          action: 'update',
          branchId: null,
          fields: [{ field: 'inspection_required', after: input.inspectionRequired }],
        },
      ],
    };
  },
};
