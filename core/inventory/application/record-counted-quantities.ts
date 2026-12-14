import {
  recordCountedQuantitiesCommandSchema,
  recordCountedQuantitiesResultSchema,
  stockCountErrors,
  type RecordCountedQuantitiesCommand,
  type RecordCountedQuantitiesResult,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import { type AuditedRow, type CommandDefinition, type CommandSession } from '@loomtiq/write';
import { stockCountEdit } from '../domain/permissions';
import { stockCountAllows } from '../domain/stock-count';
import { findItemCopies } from '../infra/item-copy-repository';
import {
  changeStockCountState,
  findCountLines,
  recordCountedLine,
  type CountLineRecord,
} from '../infra/stock-count-repository';
import { assertBranchInScope } from './create-stock';
import { baseQuantityOf, refuseWith } from './line-support';
import type { InventoryPorts } from './ports';
import { lockedStockCountOf, stockCountVersionConflict } from './stock-count-lock';

const COUNTING_STATE = 'counting';

export interface RecordCountedQuantitiesFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

type Session = CommandSession<RecordCountedQuantitiesCommand>;

function linesOnCount(
  namedIds: readonly string[],
  found: readonly CountLineRecord[],
  stockCountId: string,
): Map<string, CountLineRecord> {
  const byId = new Map(found.map((line) => [line.id, line]));
  for (const lineId of namedIds) {
    const line = byId.get(lineId);
    if (!line || line.stockCountId !== stockCountId) {
      refuseWith(stockCountErrors.lineNotOnCount, 'lines', lineId);
    }
  }
  return byId;
}

function auditedLineOf(line: CountLineRecord, countedBase: string, branchId: string): AuditedRow {
  return {
    entity: 'stock_count_line',
    entityId: line.id,
    action: 'update',
    branchId,
    fields: [{ field: 'counted_base', before: line.countedBase, after: countedBase }],
  };
}

async function convertedLinesOf(
  tx: AppDatabase,
  conversion: {
    factory: RecordCountedQuantitiesFactoryInput;
    input: RecordCountedQuantitiesCommand;
    found: readonly CountLineRecord[];
    byId: ReadonlyMap<string, CountLineRecord>;
  },
) {
  const { factory, input, found, byId } = conversion;
  const items = await findItemCopies(tx, [...new Set(found.map((line) => line.itemId))]);
  const unitCodes = await factory.ports.unitCodes(tx, [
    ...new Set([...items.values()].map((item) => item.baseUnitId)),
  ]);
  return input.lines.map((line, index) => {
    const stored = byId.get(line.countLineId);
    if (!stored) {
      refuseWith(stockCountErrors.lineNotOnCount, 'lines', line.countLineId);
    }
    const item = items.get(stored.itemId);
    if (!item) {
      throw new Error(
        `Stock count line ${stored.id} names item ${stored.itemId}, which has no item copy.`,
      );
    }
    const base = baseQuantityOf(unitCodes, {
      quantity: line.counted,
      item,
      field: `lines.${index}`,
    });
    return {
      stored,
      countedValue: line.counted.value,
      countedUnit: line.counted.unit,
      countedBase: base.baseQuantity.value,
    };
  });
}

async function recordCounted(session: Session, factory: RecordCountedQuantitiesFactoryInput) {
  const { input, tx, stamp, actor } = session;
  assertBranchInScope(session.scope, factory.branchId);
  const count = await lockedStockCountOf(tx, input.stockCountId, factory.branchId);
  if (!stockCountAllows(count.state, 'record')) {
    refuseWith(stockCountErrors.stateNotAllowed, 'stockCountId', `${count.number} ${count.state}`);
  }
  const namedIds = input.lines.map((line) => line.countLineId);
  const found = await findCountLines(tx, namedIds);
  const byId = linesOnCount(namedIds, found, count.id);
  const recorded = await convertedLinesOf(tx, { factory, input, found, byId });
  await recordCountedLine(tx, {
    stamp,
    stockCountId: count.id,
    lines: recorded.map((line) => ({
      id: line.stored.id,
      countedValue: line.countedValue,
      countedUnit: line.countedUnit,
      countedBase: line.countedBase,
      countedByName: actor.label,
    })),
  });
  const written = await changeStockCountState(tx, {
    current: count,
    stamp,
    next: { state: COUNTING_STATE },
  });
  if (written === 'conflict') {
    throw stockCountVersionConflict(count);
  }
  return {
    result: {
      commandId: input.commandId,
      stockCountId: count.id,
      lineCount: recorded.length,
      version: count.version + 1,
    },
    auditedRows: recorded.map((line) =>
      auditedLineOf(line.stored, line.countedBase, count.branchId),
    ),
  };
}

/** Stores counted quantities on lines of a stock count that is still counting. */
export function recordCountedQuantitiesCommand(
  factory: RecordCountedQuantitiesFactoryInput,
): CommandDefinition<RecordCountedQuantitiesCommand, RecordCountedQuantitiesResult> {
  return {
    module: 'inventory',
    name: 'record_counted_quantities',
    permission: { kind: 'catalogue', key: permissionKey(stockCountEdit) },
    schema: recordCountedQuantitiesCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: recordCountedQuantitiesResultSchema,
    handle: async (session) => recordCounted(session, factory),
  };
}
