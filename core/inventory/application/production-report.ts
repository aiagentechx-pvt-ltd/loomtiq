import { permissionKey } from '@loomtiq/auth';
import {
  productionReportCommandSchema,
  productionResultSchema,
  type ProductionReportCommand,
  type ProductionResult,
} from '@loomtiq/contracts';
import { type CommandDefinition } from '@loomtiq/write';
import { productionSave } from '../domain/permissions';
import { assertBranchInScope, madeLotAuditRows, madeUnitAuditRows } from './create-stock';
import type { InventoryPorts } from './ports';
import { postProduction } from './post-production';

export interface ProductionReportFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

/** Reports consumption from WIP and/or output from production_output in one movement. */
export function productionReportCommand(
  factory: ProductionReportFactoryInput,
): CommandDefinition<ProductionReportCommand, ProductionResult> {
  return {
    module: 'inventory',
    name: 'production',
    permission: { kind: 'catalogue', key: permissionKey(productionSave) },
    schema: productionReportCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: productionResultSchema,
    handle: async (session) => {
      assertBranchInScope(session.scope, factory.branchId);
      const posted = await postProduction(session, factory);
      const result = productionResultSchema.parse({
        commandId: session.input.commandId,
        movementId: posted.movementId,
        lineIds: posted.lineIds,
        consumed: posted.consumed,
        produced: posted.produced,
      });
      return {
        result,
        auditedRows: [
          {
            entity: 'movement',
            entityId: posted.movementId,
            action: 'insert',
            branchId: factory.branchId,
            fields: [
              { field: 'movement_type', after: 'production' },
              { field: 'line_count', after: posted.lineIds.length },
            ],
          },
          ...madeLotAuditRows(posted.lotsMade),
          ...madeUnitAuditRows(posted.unitsMade),
        ],
      };
    },
  };
}
