import { permissionKey, type PermissionDefinition } from '@loomtiq/auth';
import {
  adjustCommandSchema,
  generalIssueCommandSchema,
  movementResultSchema,
  scrapCommandSchema,
  shipCommandSchema,
  type AdjustCommand,
  type GeneralIssueCommand,
  type MovementResult,
  type ScrapCommand,
  type ShipCommand,
} from '@loomtiq/contracts';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import { z } from 'zod';
import { adjustmentSave, issueGeneralSave, scrapSave, shipSave } from '../domain/permissions';
import { refuseTooManyDecimals } from './line-support';
import type { InventoryPorts } from './ports';
import { postSinkLines, type SinkCommand } from './post-sink';
import { loadPostingLookups } from './posting-lookups';

export interface SinkStockFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
  /**
   * Set by a host whose caller checked the quantities when it stored them, such as a dispatch when it
   * was made. It is never a body field and no route sets it.
   */
  readonly quantitiesAlreadyChecked?: true;
}

/** Only a positive adjustment adds stock; every other line takes it from its key. */
function takesStock(movementType: string, line: SinkCommand['lines'][number]): boolean {
  return movementType !== 'adjustment' || line.quantity.value.startsWith('-');
}

/** Refuses a too precise typed quantity, then posts the lines with the lookups it read. */
async function postEnteredSink(
  session: Parameters<typeof postSinkLines>[0] & Pick<CommandSession<unknown>, 'scope'>,
  factory: SinkStockFactoryInput,
  movementType: string,
): Promise<MovementResult> {
  const command = session.input;
  const lookups = await loadPostingLookups(session.tx, factory.ports, {
    stockKeyIds: command.lines.map((line) => line.stockKeyId),
    itemIds: [],
    locationIds: [],
  });
  if (factory.quantitiesAlreadyChecked !== true) {
    await refuseTooManyDecimals(
      session,
      { ...factory, unitCodes: lookups.unitCodes },
      command.lines.map((line, index) => ({
        field: `lines.${index}`,
        quantity: line.quantity,
        item: lookups.itemOfKey(line.stockKeyId),
        ...(takesStock(movementType, line) && { takenFromKeyId: line.stockKeyId }),
      })),
    );
  }
  const stored = await postSinkLines(session, factory, { type: movementType, command, lookups });
  return { commandId: command.commandId, movementId: stored.movementId, lineIds: stored.lineIds };
}

type SinkBody = ScrapCommand | GeneralIssueCommand | ShipCommand | AdjustCommand;

function sinkCommand<Input extends SinkBody>(options: {
  readonly name: string;
  readonly permission: PermissionDefinition;
  readonly schema: z.ZodType<Input>;
  readonly movementType: string;
  readonly factory: SinkStockFactoryInput;
}): CommandDefinition<Input, MovementResult> {
  const { name, permission, schema, movementType, factory } = options;
  return {
    module: 'inventory',
    name,
    permission: { kind: 'catalogue', key: permissionKey(permission) },
    schema,
    commandId: (input) => input.commandId,
    resultSchema: movementResultSchema,
    handle: async (session) => {
      if (!session.scope.branchIds.includes(factory.branchId)) {
        throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
          fields: [
            {
              field: 'branch',
              message: `The branch ${factory.branchId} is outside your scope.`,
            },
          ],
        });
      }
      const command: SinkCommand = session.input;
      const posted = await postEnteredSink({ ...session, input: command }, factory, movementType);
      return {
        result: posted,
        auditedRows: [
          {
            entity: 'movement',
            entityId: posted.movementId,
            action: 'insert',
            branchId: factory.branchId,
            fields: [
              { field: 'movement_type', after: movementType },
              { field: 'line_count', after: posted.lineIds.length },
            ],
          },
        ],
      };
    },
  };
}

/** Scraps stock of any status to the branch's scrap location. */
export function scrapCommand(
  factory: SinkStockFactoryInput,
): CommandDefinition<ScrapCommand, MovementResult> {
  return sinkCommand({
    name: 'scrap',
    permission: scrapSave,
    schema: scrapCommandSchema,
    movementType: 'scrap',
    factory,
  });
}

/** Issues available stock from storage or staging to consumption. */
export function generalIssueCommand(
  factory: SinkStockFactoryInput,
): CommandDefinition<GeneralIssueCommand, MovementResult> {
  return sinkCommand({
    name: 'issue_general',
    permission: issueGeneralSave,
    schema: generalIssueCommandSchema,
    movementType: 'issue_general',
    factory,
  });
}

/** Ships available stock from storage or staging to the customer. */
export function shipCommand(
  factory: SinkStockFactoryInput,
): CommandDefinition<ShipCommand, MovementResult> {
  return sinkCommand({
    name: 'ship',
    permission: shipSave,
    schema: shipCommandSchema,
    movementType: 'ship',
    factory,
  });
}

/**
 * Moves stock between a physical key and the adjustment location: a negative line
 * takes stock out; a positive line adds stock in.
 */
export function adjustCommand(
  factory: SinkStockFactoryInput,
): CommandDefinition<AdjustCommand, MovementResult> {
  return sinkCommand({
    name: 'adjustment',
    permission: adjustmentSave,
    schema: adjustCommandSchema,
    movementType: 'adjustment',
    factory,
  });
}
