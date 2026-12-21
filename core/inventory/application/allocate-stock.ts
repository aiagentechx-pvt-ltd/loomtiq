import {
  allocateCommandSchema,
  allocateResultSchema,
  inventoryCommandErrors,
  type AllocateCommand,
  type AllocateResult,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
  type WriteStamp,
} from '@loomtiq/write';
import { allocationSave } from '../domain/permissions';
import { findRequestIdsOfLines, lockMaterialRequests } from '../infra/material-request-repository';
import { reserveBalance } from '../infra/posting.sql-escape';
import { insertReservations, type NewReservation } from '../infra/reservation-repository';
import { planAllocation, type AllocationPorts, type PlannedLine } from './allocation-plan';
import { refuse, refuseWith } from './line-support';

export interface AllocateFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: AllocationPorts;
}

interface Hold {
  line: PlannedLine;
  stockKeyId: string;
  quantity: string;
}

/** Every stock key a plan takes, in stock key id order across all lines, so racing commands lock alike. */
function holdsOf(lines: readonly PlannedLine[]): Hold[] {
  const holds = lines.flatMap((line) =>
    line.taken.map((taken) => ({ line, stockKeyId: taken.stockKeyId, quantity: taken.quantity })),
  );
  return holds.sort((left, right) => left.stockKeyId.localeCompare(right.stockKeyId));
}

async function reserveHolds(
  tx: AppDatabase,
  stamp: WriteStamp,
  holds: readonly Hold[],
): Promise<void> {
  for (const hold of holds) {
    const reserved = await reserveBalance(tx, {
      tenantId: stamp.tenantId,
      branchId: hold.line.branchId,
      stockKeyId: hold.stockKeyId,
      qtyBase: hold.quantity,
      actorId: stamp.actorId,
      at: stamp.at,
    });
    if (reserved === null) {
      refuseWith(
        inventoryCommandErrors.insufficientStock,
        'requestLineIds',
        `stock key ${hold.stockKeyId} no longer has ${hold.quantity} unreserved`,
      );
    }
  }
}

function reservationOf(hold: Hold, reservedByName: string): NewReservation {
  return {
    id: uuidv7(),
    branchId: hold.line.branchId,
    materialRequestLineId: hold.line.requestLineId,
    stockKeyId: hold.stockKeyId,
    reservedBase: hold.quantity,
    policyId: hold.line.policy.id,
    policyVersion: hold.line.policy.version,
    reservedByName,
  };
}

/** The audited insert of a reservation; a whole-unit issue also records what it consumed at once. */
export function reservationInsertRowOf(row: NewReservation): AuditedRow {
  return {
    entity: 'reservation',
    entityId: row.id,
    action: 'insert',
    branchId: row.branchId,
    fields: [
      { field: 'material_request_line_id', after: row.materialRequestLineId },
      { field: 'stock_key_id', after: row.stockKeyId },
      { field: 'reserved_base', after: row.reservedBase },
      { field: 'policy_id', after: row.policyId },
      { field: 'policy_version', after: row.policyVersion },
      ...(row.consumedBase === undefined
        ? []
        : [{ field: 'consumed_base', after: row.consumedBase }]),
    ],
  };
}

/**
 * Every asked line is audited, not only the reservations, so an allocate that holds nothing
 * (the line is already held, or no stock is free) still records who asked and what was short.
 */
function allocatedLineRowOf(line: PlannedLine): AuditedRow {
  return {
    entity: 'material_request_line',
    entityId: line.requestLineId,
    action: 'update',
    branchId: line.branchId,
    fields: [
      { field: 'open_need_base', before: line.need },
      { field: 'short_base', after: line.short },
    ],
  };
}

function placeOf(
  places: ReadonlyMap<string, { id: string; code: string }>,
  stockKeyId: string,
): { id: string; code: string } {
  const place = places.get(stockKeyId);
  if (place === undefined) {
    throw new Error(`Stock key ${stockKeyId} is allocated but has no place.`);
  }
  return place;
}

/** Holds the stock the policy picks for request lines, never more than the unreserved on-hand. */
export function allocateCommand(
  factory: AllocateFactoryInput,
): CommandDefinition<AllocateCommand, AllocateResult> {
  return {
    module: 'inventory',
    name: 'allocate',
    permission: { kind: 'catalogue', key: permissionKey(allocationSave) },
    schema: allocateCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: allocateResultSchema,
    handle: async ({ tx, input, scope, stamp, actor }) => {
      if (!scope.branchIds.includes(factory.branchId)) {
        refuse('branch', 'The branch is outside your scope.', factory.branchId);
      }
      await lockMaterialRequests(tx, await findRequestIdsOfLines(tx, input.requestLineIds));
      const plan = await planAllocation(tx, factory.ports, input.requestLineIds);
      if (plan.lines.some((line) => line.branchId !== factory.branchId)) {
        throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
      }
      const holds = holdsOf(plan.lines);
      await reserveHolds(tx, stamp, holds);
      const rows = holds.map((hold) => reservationOf(hold, actor.label));
      await insertReservations(tx, { stamp, reservations: rows });
      return {
        result: {
          commandId: input.commandId,
          lines: plan.lines.map((line) => ({
            requestLineId: line.requestLineId,
            policy: line.policy,
            taken: rows
              .filter((row) => row.materialRequestLineId === line.requestLineId)
              .map((row) => ({
                reservationId: row.id,
                stockKeyId: row.stockKeyId,
                location: placeOf(plan.places, row.stockKeyId),
                quantity: { value: row.reservedBase, unit: line.unit },
              })),
            short: { value: line.short, unit: line.unit },
          })),
        },
        auditedRows: [...plan.lines.map(allocatedLineRowOf), ...rows.map(reservationInsertRowOf)],
      };
    },
  };
}
