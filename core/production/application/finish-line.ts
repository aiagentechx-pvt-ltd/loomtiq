import { permissionKey } from '@loomtiq/auth';
import {
  finishLineCommandSchema,
  orderLineResultSchema,
  type FinishLineCommand,
  type OrderLineResult,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { judgeFinish } from '../domain';
import { dispensingSave } from '../domain/permissions';
import { finishOrderLine } from '../infra/order-repository';
import { auditedUpdate } from './audited-row';
import { holdOpenLine, LINE_FIELD } from './held-line';
import { judgedLineOf } from './judged-line';
import type { ProductionPorts } from './ports';
import { ProductionRefusal } from './refusal';

interface FinishLineOptions {
  readonly branchId: string;
  readonly ports: ProductionPorts;
}

/** Marks a line as finished, so nothing more is dispensed against it. Its order keeps its status. */
export function finishLineCommand({
  branchId,
  ports,
}: FinishLineOptions): CommandDefinition<FinishLineCommand, OrderLineResult> {
  return {
    module: 'production',
    name: 'finish_order_line',
    permission: { kind: 'catalogue', key: permissionKey(dispensingSave) },
    schema: finishLineCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: orderLineResultSchema,
    handle: async ({ tx, input: { commandId, orderLineId }, actor, stamp }) => {
      const line = await holdOpenLine(tx, { orderLineId, branchId });
      const refused = judgeFinish(await judgedLineOf(tx, line, ports), actor.id);
      if (refused !== null) {
        throw new ProductionRefusal(refused.refusal, LINE_FIELD, refused.detail);
      }
      await finishOrderLine(tx, line, { finishedByName: actor.label, stamp });
      return {
        result: { commandId, orderId: line.orderId, orderLineId: line.id },
        auditedRows: [
          auditedUpdate(
            { entity: 'production_order_line', entityId: line.id, branchId: line.branchId },
            { finished_by_name: null },
            { finished_by_name: actor.label },
          ),
        ],
      };
    },
  };
}
