import { permissionKey } from '@loomtiq/auth';
import {
  packCommandSchema,
  packResultSchema,
  placeResultSchema,
  unpackCommandSchema,
  type PackCommand,
  type PackResult,
  type PlaceResult,
  type UnpackCommand,
} from '@loomtiq/contracts';
import type { AuditedRow, CommandDefinition } from '@loomtiq/write';
import { packSave, unpackSave } from '../domain/permissions';
import type { StoredHandlingUnit } from '../infra/handling-unit-repository';
import { assertBranchInScope } from './create-stock';
import type { InventoryPorts } from './ports';
import { postPack, postUnpack } from './post-pack';

export interface PackStockFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

function movementAudit(
  result: PlaceResult,
  movement: { branchId: string; movementType: string },
  extraFields: AuditedRow['fields'],
): AuditedRow {
  return {
    entity: 'movement',
    entityId: result.movementId,
    action: 'insert',
    branchId: movement.branchId,
    fields: [
      { field: 'movement_type', after: movement.movementType },
      { field: 'line_count', after: result.lineIds.length },
      ...extraFields,
    ],
  };
}

/** The same row a receipt audits for a unit it made. */
function unitMadeAudit(made: StoredHandlingUnit): AuditedRow {
  return {
    entity: 'handling_unit',
    entityId: made.id,
    action: 'insert',
    branchId: null,
    fields: [
      { field: 'code', after: made.code },
      { field: 'type_key', after: made.typeKey },
      { field: 'parent_handling_unit_id', after: made.parentHandlingUnitId },
    ],
  };
}

/** Puts stock at a place into a new or existing handling unit; place and status stay. */
export function packCommand(
  factory: PackStockFactoryInput,
): CommandDefinition<PackCommand, PackResult> {
  return {
    module: 'inventory',
    name: 'pack',
    permission: { kind: 'catalogue', key: permissionKey(packSave) },
    schema: packCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: packResultSchema,
    handle: async (session) => {
      assertBranchInScope(session.scope, factory.branchId);
      const { result, unitMade } = await postPack(session, factory);
      const movement = { branchId: factory.branchId, movementType: 'pack' };
      return {
        result,
        auditedRows: [
          movementAudit(result, movement, [
            { field: 'handling_unit_id', after: result.handlingUnitId },
          ]),
          ...(unitMade === null ? [] : [unitMadeAudit(unitMade)]),
        ],
      };
    },
  };
}

/** Takes stock out of its handling unit onto loose stock at the same place and status. */
export function unpackCommand(
  factory: PackStockFactoryInput,
): CommandDefinition<UnpackCommand, PlaceResult> {
  return {
    module: 'inventory',
    name: 'unpack',
    permission: { kind: 'catalogue', key: permissionKey(unpackSave) },
    schema: unpackCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: placeResultSchema,
    handle: async (session) => {
      assertBranchInScope(session.scope, factory.branchId);
      const result = await postUnpack(session, factory);
      const movement = { branchId: factory.branchId, movementType: 'unpack' };
      return { result, auditedRows: [movementAudit(result, movement, [])] };
    },
  };
}
