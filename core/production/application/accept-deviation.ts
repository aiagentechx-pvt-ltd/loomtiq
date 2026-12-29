import { permissionKey } from '@loomtiq/auth';
import {
  acceptDeviationCommandSchema,
  orderLineResultSchema,
  productionFloorErrors,
  type AcceptDeviationCommand,
  type OrderLineResult,
} from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import type { Quantity } from '@loomtiq/quantity';
import type { CommandDefinition, CommandSession } from '@loomtiq/write';
import { judgeNewLimit } from '../domain';
import { dispensingApprove } from '../domain/permissions';
import { insertDeviation } from '../infra/dispensing-repository';
import type { OrderLineRow } from '../infra/order-repository';
import { baseQuantityFor, holdOpenLine, LINE_FIELD } from './held-line';
import { judgedLineOf } from './judged-line';
import { auditedDeviation } from './order-audit';
import type { ProductionPorts } from './ports';
import { ProductionRefusal, refuseField } from './refusal';

const LIMIT_FIELD = 'limit.quantity';

interface AcceptDeviationOptions {
  readonly branchId: string;
  readonly ports: ProductionPorts;
}

type DeviationSession = CommandSession<AcceptDeviationCommand>;

/** The new limit in the base unit, when the item can be weighed to it and the lower limit stays at or below the upper one. */
async function acceptableLimit(
  { tx, input: { limit } }: DeviationSession,
  line: OrderLineRow,
  ports: ProductionPorts,
): Promise<Quantity> {
  const quantity = baseQuantityFor(limit.quantity, line, LIMIT_FIELD);
  const judgedLine = await judgedLineOf(tx, line, ports);
  const { baseDecimals } = judgedLine;
  if (parseDecimal(quantity.value).decimalPlaces() > baseDecimals) {
    refuseField(
      LIMIT_FIELD,
      `${quantity.value} ${quantity.unit} has more than the ${baseDecimals} decimals of this item.`,
    );
  }
  const judged = judgeNewLimit(judgedLine, limit.side, quantity);
  if (judged.kind === 'no_limits') {
    refuseField(
      LINE_FIELD,
      `Line ${line.lineNumber} is linked by a lot attribute. It has no limits.`,
    );
  }
  if (judged.kind === 'reversed') {
    const { limitsReversed } = productionFloorErrors;
    throw new ProductionRefusal(limitsReversed, LIMIT_FIELD, judged.detail);
  }
  return quantity;
}

/** Accepts a new limit for one side of a line, with a reason. The next dispensing or the finish is judged against it (ADR-0039 D5). */
export function acceptDeviationCommand({
  branchId,
  ports,
}: AcceptDeviationOptions): CommandDefinition<AcceptDeviationCommand, OrderLineResult> {
  return {
    module: 'production',
    name: 'accept_deviation',
    permission: { kind: 'catalogue', key: permissionKey(dispensingApprove) },
    schema: acceptDeviationCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: orderLineResultSchema,
    handle: async (session) => {
      const { tx, input, actor, stamp } = session;
      const { commandId, orderLineId, limit, reason } = input;
      const { line } = await holdOpenLine(tx, { orderLineId, branchId });
      const quantity = await acceptableLimit(session, line, ports);
      const row = await insertDeviation(tx, line, {
        side: limit.side,
        limitValue: quantity.value,
        limitUnit: quantity.unit,
        reason,
        createdByName: actor.label,
        stamp,
      });
      return {
        result: { commandId, orderId: line.orderId, orderLineId: line.id },
        auditedRows: [auditedDeviation(row)],
      };
    },
  };
}
