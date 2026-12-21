import {
  finishCountingCommandSchema,
  stockCountChangeResultSchema,
  stockCountErrors,
  type FinishCountingCommand,
  type StockCountChangeResult,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import { type AuditedRow, type CommandDefinition, type CommandSession } from '@loomtiq/write';
import { stockCountEdit } from '../domain/permissions';
import { stockCountAllows } from '../domain/stock-count';
import {
  changeStockCountState,
  findStockWithoutLine,
  findUncountedLines,
  type StockCountRecord,
} from '../infra/stock-count-repository';
import { assertBranchInScope } from './create-stock';
import { refuseWith } from './line-support';
import { lockedStockCountOf, stockCountVersionConflict } from './stock-count-lock';
import type { InventoryPorts } from './ports';

const REVIEW_STATE = 'review' as const;

export interface FinishCountingFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports?: Pick<InventoryPorts, 'countAwaitingReview'>;
}

type Session = CommandSession<FinishCountingCommand>;

function finishedRowOf(count: StockCountRecord, finishedByName: string): AuditedRow {
  return {
    entity: 'stock_count',
    entityId: count.id,
    action: 'update',
    branchId: count.branchId,
    fields: [
      { field: 'state', before: count.state, after: REVIEW_STATE },
      { field: 'finished_by_name', before: null, after: finishedByName },
    ],
  };
}

async function finishCount(session: Session, factory: FinishCountingFactoryInput) {
  const { input, tx, stamp, actor } = session;
  assertBranchInScope(session.scope, factory.branchId);
  const count = await lockedStockCountOf(tx, input.stockCountId, factory.branchId);
  if (!stockCountAllows(count.state, 'finish')) {
    refuseWith(stockCountErrors.stateNotAllowed, 'stockCountId', `${count.number} ${count.state}`);
  }
  if (count.version !== input.expectedVersion) {
    throw stockCountVersionConflict(count);
  }
  const appeared = await findStockWithoutLine(tx, count.id);
  if (appeared) {
    refuseWith(
      stockCountErrors.scopeChanged,
      'stockCountId',
      `${count.number} ${appeared.stockKeyId} ${appeared.placeCode}`,
    );
  }
  const uncounted = await findUncountedLines(tx, count.id);
  if (uncounted.length > 0) {
    const lineNumbers = uncounted.map((line) => String(line.lineNo)).join(' ');
    refuseWith(
      stockCountErrors.linesUncounted,
      'stockCountId',
      `${count.number} ${uncounted.length} ${lineNumbers}`,
    );
  }
  const written = await changeStockCountState(tx, {
    current: count,
    stamp,
    next: {
      state: REVIEW_STATE,
      finishedAt: stamp.at,
      finishedByName: actor.label,
    },
  });
  if (written === 'conflict') {
    throw stockCountVersionConflict(count);
  }
  const tell = factory.ports?.countAwaitingReview;
  if (tell) {
    session.afterCommit?.(() =>
      tell({
        tenantId: stamp.tenantId,
        branchId: factory.branchId,
        stockCountId: count.id,
        number: count.number,
      }),
    );
  }
  return {
    result: {
      commandId: input.commandId,
      stockCountId: count.id,
      state: REVIEW_STATE,
      version: count.version + 1,
    },
    auditedRows: [finishedRowOf(count, actor.label)],
  };
}

/** Ends counting on a stock count whose every line is counted and whose scope has not changed. */
export function finishCountingCommand(
  factory: FinishCountingFactoryInput,
): CommandDefinition<FinishCountingCommand, StockCountChangeResult> {
  return {
    module: 'inventory',
    name: 'finish_counting',
    permission: { kind: 'catalogue', key: permissionKey(stockCountEdit) },
    schema: finishCountingCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: stockCountChangeResultSchema,
    handle: async (session) => finishCount(session, factory),
  };
}
