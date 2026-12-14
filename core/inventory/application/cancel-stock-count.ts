import {
  cancelStockCountCommandSchema,
  stockCountChangeResultSchema,
  stockCountErrors,
  type CancelStockCountCommand,
  type StockCountChangeResult,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import { type AuditedRow, type CommandDefinition, type CommandSession } from '@loomtiq/write';
import { stockCountCancel } from '../domain/permissions';
import { stockCountAllows } from '../domain/stock-count';
import {
  changeStockCountState,
  releaseCountFreeze,
  type StockCountRecord,
} from '../infra/stock-count-repository';
import { assertBranchInScope } from './create-stock';
import { refuseWith } from './line-support';
import { lockedStockCountOf, stockCountVersionConflict } from './stock-count-lock';

const CANCELLED_STATE = 'cancelled' as const;

export interface CancelStockCountFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
}

type Session = CommandSession<CancelStockCountCommand>;

function cancelledRowOf(count: StockCountRecord, reasonCode: string): AuditedRow {
  return {
    entity: 'stock_count',
    entityId: count.id,
    action: 'update',
    branchId: count.branchId,
    fields: [
      { field: 'state', before: count.state, after: CANCELLED_STATE },
      { field: 'cancel_reason_code', before: null, after: reasonCode },
    ],
  };
}

async function cancelCount(session: Session, factory: CancelStockCountFactoryInput) {
  const { input, tx, stamp } = session;
  assertBranchInScope(session.scope, factory.branchId);
  const count = await lockedStockCountOf(tx, input.stockCountId, factory.branchId);
  if (!stockCountAllows(count.state, 'cancel')) {
    refuseWith(stockCountErrors.stateNotAllowed, 'stockCountId', `${count.number} ${count.state}`);
  }
  if (count.version !== input.expectedVersion) {
    throw stockCountVersionConflict(count);
  }
  const written = await changeStockCountState(tx, {
    current: count,
    stamp,
    next: { state: CANCELLED_STATE, cancelReasonCode: input.reasonCode },
  });
  if (written === 'conflict') {
    throw stockCountVersionConflict(count);
  }
  await releaseCountFreeze(tx, { stockCountId: count.id, stamp });
  return {
    result: {
      commandId: input.commandId,
      stockCountId: count.id,
      state: CANCELLED_STATE,
      version: count.version + 1,
    },
    auditedRows: [cancelledRowOf(count, input.reasonCode)],
  };
}

/** Cancels a counting or review stock count with a reason and releases its freeze. */
export function cancelStockCountCommand(
  factory: CancelStockCountFactoryInput,
): CommandDefinition<CancelStockCountCommand, StockCountChangeResult> {
  return {
    module: 'inventory',
    name: 'cancel_stock_count',
    permission: { kind: 'catalogue', key: permissionKey(stockCountCancel) },
    schema: cancelStockCountCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: stockCountChangeResultSchema,
    handle: async (session) => cancelCount(session, factory),
  };
}
