import {
  moveHandlingUnitsCommandSchema,
  putAwayCommandSchema,
  type PutAwayQueueRow,
} from '@loomtiq/contracts';
import type { useIntentCommandId } from '@loomtiq/ui/form';
import type { HandlingUnitApi } from './http-handling-unit-api';
import type { InventoryCommandApi } from './http-inventory-command-api';

type IntentIds = ReturnType<typeof useIntentCommandId>;

/** What sends the commands. Without `unitCommands` a pallet cannot be sent. */
export interface PutAwayApis {
  commands: Pick<InventoryCommandApi, 'putAway'>;
  unitCommands?: Pick<HandlingUnitApi, 'putAwayUnits'>;
}

interface PutAwayPlan {
  picked: readonly PutAwayQueueRow[];
  /** The place id each picked row goes to, by row key. */
  placeIds: ReadonlyMap<string, string>;
  businessDate: string;
  /** One id per command, kept while a retry may follow (ADR-0008). */
  unitIds: IntentIds;
  lineIds: IntentIds;
  apis: PutAwayApis;
}

/** One command to send, and the row keys of its lines in line order. */
export interface PutAwaySend {
  rowKeys: readonly string[];
  send: () => Promise<unknown>;
}

/**
 * The sends for the picked rows: the pallets move with the whole-unit command and the loose lines
 * with the line command, each with its own id. Each row goes to its own place, and a command's id
 * is made from its lines and its business date, so a changed place, or a retry after the
 * branch's midnight, is a new command. Null when a row has no place or
 * cannot be sent as picked.
 */
export function putAwaySends(plan: PutAwayPlan): PutAwaySend[] | null {
  const { picked, businessDate } = plan;
  const unitLines: { handlingUnitId: string; toLocationId: string }[] = [];
  const unitRowKeys: string[] = [];
  const stockRowKeys: string[] = [];
  const stockLines: {
    stockKeyId: string;
    quantity: PutAwayQueueRow['contents'][number]['quantity'] | undefined;
    toLocationId: string;
  }[] = [];
  for (const row of picked) {
    const toLocationId = plan.placeIds.get(row.rowKey);
    if (toLocationId === undefined) {
      return null;
    }
    if (row.kind === 'handling_unit') {
      unitLines.push({ handlingUnitId: row.handlingUnit.id, toLocationId });
      unitRowKeys.push(row.rowKey);
    } else {
      stockLines.push({
        stockKeyId: row.stockKeyId,
        quantity: row.contents[0]?.quantity,
        toLocationId,
      });
      stockRowKeys.push(row.rowKey);
    }
  }
  const sends: PutAwaySend[] = [];
  if (unitLines.length > 0) {
    const { unitCommands } = plan.apis;
    const command = moveHandlingUnitsCommandSchema.safeParse({
      commandId: plan.unitIds.commandIdFor(JSON.stringify({ lines: unitLines, businessDate })),
      businessDate,
      lines: unitLines,
    });
    if (!command.success || unitCommands === undefined) {
      return null;
    }
    sends.push({ rowKeys: unitRowKeys, send: () => unitCommands.putAwayUnits(command.data) });
  }
  if (stockLines.length > 0) {
    const command = putAwayCommandSchema.safeParse({
      commandId: plan.lineIds.commandIdFor(JSON.stringify({ lines: stockLines, businessDate })),
      businessDate,
      lines: stockLines,
    });
    if (!command.success) {
      return null;
    }
    sends.push({ rowKeys: stockRowKeys, send: () => plan.apis.commands.putAway(command.data) });
  }
  return sends.length === 0 ? null : sends;
}
