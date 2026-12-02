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
} from '@loomtiq/write';
import { z } from 'zod';
import {
  adjustmentSave,
  issueGeneralSave,
  scrapSave,
  shipSave,
} from '../domain/permissions';
import type { InventoryPorts } from './ports';
import { postSinkMovement, type SinkCommand } from './post-sink';

export interface SinkStockFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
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
      const posted = await postSinkMovement(
        { tx: session.tx, stamp: session.stamp, actor: session.actor, input: command },
        factory,
        { type: movementType, command },
      );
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
