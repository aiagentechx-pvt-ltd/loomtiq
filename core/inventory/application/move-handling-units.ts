import { permissionKey, type PermissionDefinition } from '@loomtiq/auth';
import {
  moveHandlingUnitsCommandSchema,
  moveHandlingUnitsResultSchema,
  type MoveHandlingUnitsCommand,
  type MoveHandlingUnitsResult,
} from '@loomtiq/contracts';
import type { AuditedRow, CommandDefinition } from '@loomtiq/write';
import {
  issueProductionSave,
  putAwaySave,
  returnProductionSave,
  transferSave,
} from '../domain/permissions';
import { assertBranchInScope } from './create-stock';
import { postHandlingUnitMove, type UnitTakenOut } from './post-handling-unit-move';
import type { PlaceStockFactoryInput } from './place-stock';

type UnitMoveDefinition = CommandDefinition<MoveHandlingUnitsCommand, MoveHandlingUnitsResult>;

/** The parent link this move cleared; nesting is not a movement, so a reversal keeps it cleared. */
export function unitTakenOutAudit(taken: UnitTakenOut): AuditedRow {
  return {
    entity: 'handling_unit',
    entityId: taken.handlingUnitId,
    action: 'update',
    branchId: null,
    fields: [{ field: 'parent_handling_unit_id', before: taken.parentHandlingUnitId, after: null }],
  };
}

function moveUnitsCommand(options: {
  readonly name: string;
  readonly permission: PermissionDefinition;
  readonly movementType: string;
  readonly factory: PlaceStockFactoryInput;
}): UnitMoveDefinition {
  const { name, permission, movementType, factory } = options;
  return {
    module: 'inventory',
    name,
    permission: { kind: 'catalogue', key: permissionKey(permission) },
    schema: moveHandlingUnitsCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: moveHandlingUnitsResultSchema,
    handle: async (session) => {
      assertBranchInScope(session.scope, factory.branchId);
      const { result, unitsTakenOut } = await postHandlingUnitMove(session, factory, movementType);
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
          ...unitsTakenOut.map(unitTakenOutAudit),
        ],
      };
    },
  };
}

/** Puts whole handling units away from receiving, quality or staging into storage or staging. */
export function putAwayHandlingUnitsCommand(factory: PlaceStockFactoryInput): UnitMoveDefinition {
  return moveUnitsCommand({
    name: 'put_away_handling_units',
    permission: putAwaySave,
    movementType: 'put_away',
    factory,
  });
}

/** Moves whole handling units between physical places in the same branch, status unchanged. */
export function transferHandlingUnitsCommand(factory: PlaceStockFactoryInput): UnitMoveDefinition {
  return moveUnitsCommand({
    name: 'transfer_handling_units',
    permission: transferSave,
    movementType: 'transfer',
    factory,
  });
}

/** Issues whole handling units of available stock from storage or staging onto production. */
export function issueHandlingUnitsToProductionCommand(
  factory: PlaceStockFactoryInput,
): UnitMoveDefinition {
  return moveUnitsCommand({
    name: 'issue_handling_units_to_production',
    permission: issueProductionSave,
    movementType: 'issue_production',
    factory,
  });
}

/** Returns whole handling units from production to storage, staging or quality. */
export function returnHandlingUnitsFromProductionCommand(
  factory: PlaceStockFactoryInput,
): UnitMoveDefinition {
  return moveUnitsCommand({
    name: 'return_handling_units_from_production',
    permission: returnProductionSave,
    movementType: 'return_production',
    factory,
  });
}
