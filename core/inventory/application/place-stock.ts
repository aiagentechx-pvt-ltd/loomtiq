import { permissionKey, type PermissionDefinition } from '@loomtiq/auth';
import {
  issueToProductionCommandSchema,
  placeResultSchema,
  putAwayCommandSchema,
  returnFromProductionCommandSchema,
  transferCommandSchema,
  type IssueToProductionCommand,
  type PlaceResult,
  type PutAwayCommand,
  type ReturnFromProductionCommand,
  type TransferCommand,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { z } from 'zod';
import {
  issueProductionSave,
  putAwaySave,
  returnProductionSave,
  transferSave,
} from '../domain/permissions';
import { refuse } from './line-support';
import type { InventoryPorts } from './ports';
import { postPlacement } from './post-placement';

export interface PlaceStockFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
  /** Set only by a host port that sends quantities already checked; never from a body. */
  readonly quantitiesAlreadyChecked?: true;
}

type PlacementBody =
  | PutAwayCommand
  | TransferCommand
  | IssueToProductionCommand
  | ReturnFromProductionCommand;

function placeCommand<Input extends PlacementBody>(options: {
  readonly name: string;
  readonly permission: PermissionDefinition;
  readonly schema: z.ZodType<Input>;
  readonly movementType: string;
  readonly factory: PlaceStockFactoryInput;
}): CommandDefinition<Input, PlaceResult> {
  const { name, permission, schema, movementType, factory } = options;
  return {
    module: 'inventory',
    name,
    permission: { kind: 'catalogue', key: permissionKey(permission) },
    schema,
    commandId: (input) => input.commandId,
    resultSchema: placeResultSchema,
    handle: async (session) => {
      if (!session.scope.branchIds.includes(factory.branchId)) {
        refuse('branch', 'The branch is outside your scope.', factory.branchId);
      }
      const result = await postPlacement(session, factory, movementType);
      return {
        result,
        auditedRows: [
          {
            entity: 'movement',
            entityId: result.movementId,
            action: 'insert',
            branchId: factory.branchId,
            fields: [
              { field: 'movement_type', after: movementType },
              { field: 'line_count', after: result.lineIds.length },
            ],
          },
        ],
      };
    },
  };
}

/** Puts stock away from receiving, quality or staging into storage or staging. */
export function putAwayCommand(
  factory: PlaceStockFactoryInput,
): CommandDefinition<PutAwayCommand, PlaceResult> {
  return placeCommand({
    name: 'put_away',
    permission: putAwaySave,
    schema: putAwayCommandSchema,
    movementType: 'put_away',
    factory,
  });
}

/** Moves stock between physical places in the same branch, status unchanged. */
export function transferCommand(
  factory: PlaceStockFactoryInput,
): CommandDefinition<TransferCommand, PlaceResult> {
  return placeCommand({
    name: 'transfer',
    permission: transferSave,
    schema: transferCommandSchema,
    movementType: 'transfer',
    factory,
  });
}

/** Issues available stock from storage or staging onto a production location. */
export function issueToProductionCommand(
  factory: PlaceStockFactoryInput,
): CommandDefinition<IssueToProductionCommand, PlaceResult> {
  return placeCommand({
    name: 'issue_to_production',
    permission: issueProductionSave,
    schema: issueToProductionCommandSchema,
    movementType: 'issue_production',
    factory,
  });
}

/** Returns available or held stock from production to storage, staging or quality. */
export function returnFromProductionCommand(
  factory: PlaceStockFactoryInput,
): CommandDefinition<ReturnFromProductionCommand, PlaceResult> {
  return placeCommand({
    name: 'return_from_production',
    permission: returnProductionSave,
    schema: returnFromProductionCommandSchema,
    movementType: 'return_production',
    factory,
  });
}
