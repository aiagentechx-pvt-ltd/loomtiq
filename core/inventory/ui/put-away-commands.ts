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
interface PutAwayApis {
  commands: Pick<InventoryCommandApi, 'putAway'>;
  unitCommands?: Pick<HandlingUnitApi, 'putAwayUnits'>;
}

interface PutAwayPlan {
  picked: readonly PutAwayQueueRow[];
  toLocationId: string;
  businessDate: string;
  /** One id per command, kept while a retry may follow (ADR-0008). */
  unitIds: IntentIds;
  lineIds: IntentIds;
  apis: PutAwayApis;
}

/**
 * The sends for the picked rows: the pallets move with the whole-unit command and the loose lines
 * with the line command, each with its own id. Null when a row cannot be sent as picked.
 */
export function putAwaySends(plan: PutAwayPlan): (() => Promise<unknown>)[] | null {
  const { picked, toLocationId, businessDate } = plan;
  const unitLines = picked.flatMap((row) =>
    row.kind === 'handling_unit' ? [{ handlingUnitId: row.handlingUnit.id, toLocationId }] : [],
  );
  const stockLines = picked.flatMap((row) =>
    row.kind === 'stock_line'
      ? [{ stockKeyId: row.stockKeyId, quantity: row.contents[0]?.quantity, toLocationId }]
      : [],
  );
  const sends: (() => Promise<unknown>)[] = [];
  if (unitLines.length > 0) {
    const { unitCommands } = plan.apis;
    const command = moveHandlingUnitsCommandSchema.safeParse({
      commandId: plan.unitIds.commandIdFor(JSON.stringify(unitLines)),
      businessDate,
      lines: unitLines,
    });
    if (!command.success || unitCommands === undefined) {
      return null;
    }
    sends.push(() => unitCommands.putAwayUnits(command.data));
  }
  if (stockLines.length > 0) {
    const command = putAwayCommandSchema.safeParse({
      commandId: plan.lineIds.commandIdFor(JSON.stringify(stockLines)),
      businessDate,
      lines: stockLines,
    });
    if (!command.success) {
      return null;
    }
    sends.push(() => plan.apis.commands.putAway(command.data));
  }
  return sends.length === 0 ? null : sends;
}
