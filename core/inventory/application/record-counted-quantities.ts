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
import { baseQuantityOf, refuseTooManyDecimals, refuseWith } from './line-support';
import type { InventoryPorts } from './ports';
import { lockedStockCountOf, stockCountVersionConflict } from './stock-count-lock';

const COUNTING_STATE = 'counting';

export interface RecordCountedQuantitiesFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

type Session = CommandSession<RecordCountedQuantitiesCommand>;

type NamedLine = RecordCountedQuantitiesCommand['lines'][number];

interface StoredNamedLine {
  readonly named: NamedLine;
  readonly stored: CountLineRecord;
}

/** Pairs each named line with its stored line, refusing a missing or foreign one. */
function linesOnCount(
  namedLines: readonly NamedLine[],
  found: readonly CountLineRecord[],
  stockCountId: string,
): StoredNamedLine[] {
  const byId = new Map(found.map((line) => [line.id, line]));
  return namedLines.map((named) => {
    const stored = byId.get(named.countLineId);
    if (!stored || stored.stockCountId !== stockCountId) {
      refuseWith(stockCountErrors.lineNotOnCount, 'lines', named.countLineId);
    }
    return { named, stored };
  });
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
    onCount: readonly StoredNamedLine[];
  },
) {
  const { factory, onCount } = conversion;
  const items = await findItemCopies(tx, [...new Set(onCount.map(({ stored }) => stored.itemId))]);
  const unitCodes = await factory.ports.unitCodes(tx, [
    ...new Set([...items.values()].map((item) => item.baseUnitId)),
  ]);
  await refuseTooManyDecimals(
    tx,
    { ports: factory.ports, unitCodes },
    onCount.map(({ named, stored }, index) => ({
      field: `lines.${index}`,
      quantity: named.counted,
      takenFromKeyId: stored.stockKeyId,
      isCounted: true,
    })),
  );
  return onCount.map(({ named, stored }, index) => {
    const item = items.get(stored.itemId);
    if (!item) {
      throw new Error(
        `Stock count line ${stored.id} names item ${stored.itemId}, which has no item copy.`,
      );
    }
    const base = baseQuantityOf(unitCodes, {
      quantity: named.counted,
      item,
      field: `lines.${index}`,
    });
    return {
      stored,
      countedValue: named.counted.value,
      countedUnit: named.counted.unit,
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
  const onCount = linesOnCount(input.lines, found, count.id);
  const recorded = await convertedLinesOf(tx, { factory, onCount });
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
