import { permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand, type CommandDefinition, type WriteCaller } from '@loomtiq/write';
import { z } from 'zod';
import { moduleName } from '../domain/name';
import { supplierPeriodSave } from '../domain/permissions';
import { deleteSupplierPeriods } from '../infra/supplier-period-repository';
import { projectSupplierPeriods } from './project-supplier-period';

const discardSchema = z.object({ commandId: z.uuidv7() });
const discardResultSchema = z.object({ discarded: z.number().int().min(0) });

const discardSupplierPeriodsCommand: CommandDefinition<
  z.infer<typeof discardSchema>,
  z.infer<typeof discardResultSchema>
> = {
  module: moduleName,
  name: 'discard_supplier_periods',
  permission: { kind: 'catalogue', key: permissionKey(supplierPeriodSave) },
  schema: discardSchema,
  commandId: (input) => input.commandId,
  resultSchema: discardResultSchema,
  handle: async ({ tx, input }) => {
    const discarded = await deleteSupplierPeriods(tx);
    return {
      result: { discarded },
      auditedRows: [
        {
          entity: 'supplier_period_stat',
          // The rows go together, so the command stands for them all.
          entityId: input.commandId,
          action: 'delete',
          branchId: null,
          // No outcome says deleted, and without one the row would say created.
          outcome: 'updated',
          fields: [{ field: 'rows_deleted', after: discarded }],
        },
      ],
    };
  },
};

/**
 * Makes the caller's supplier figures again from every event of the outbox, for when the rule of a
 * figure changed, and returns how many events they hold. Until it ends the figures are partly
 * filled. One that stopped half way is run again, from the start. The caller is a system caller of
 * one tenant that holds only `quality.supplier-period.save`.
 */
export async function rebuildSupplierPeriods(
  caller: WriteCaller,
  stop: AbortSignal,
): Promise<number> {
  await executeCommand(caller, discardSupplierPeriodsCommand, { commandId: uuidv7() });
  return projectSupplierPeriods(caller, { from: 'first', stop });
}
