import {
  allocationErrors,
  issueAgainstRequestCommandSchema,
  issueAgainstRequestResultSchema,
  materialRequestErrors,
  type PlaceResult,
  type IssueAgainstRequestCommand,
  type IssueAgainstRequestResult,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal, compareDecimal } from '@loomtiq/decimal';
import {
  WriteError,
  WriteErrorCode,
  deriveCommandId,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
  type WriteStamp,
} from '@loomtiq/write';
import { issueProductionSave } from '../domain/permissions';
import {
  closeMaterialRequestRow,
  lockMaterialRequests,
  type MaterialRequestRecord,
} from '../infra/material-request-repository';
import { loadRequestLines } from '../infra/material-request-queries';
import { unreserveBalance } from '../infra/posting.sql-escape';
import {
  consumeReservationRow,
  findReleasableReservations,
  findReleasableReservationsOfRequest,
  type ReleasableReservation,
} from '../infra/reservation-repository';
import {
  baseQuantityOf,
  refuse,
  refuseTooManyDecimals,
  refuseWith,
  type TypedQuantity,
} from './line-support';
import { issueToProductionCommand } from './place-stock';
import type { InventoryPorts } from './ports';
import { loadPostingLookups } from './posting-lookups';
import { compareLockOrder, heldOf, isOpen } from './release-reservations';

export const REQUEST_OPEN_STATE = 'open';
export const REQUEST_CLOSED_STATE = 'closed';
const NESTED_STEP = 'issue_production';

export interface IssueAgainstRequestFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

interface IssueLine {
  reservation: ReleasableReservation;
  /** In the item's base unit. */
  quantity: { value: string; unit: string };
}

export function notFound(): WriteError {
  return new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
}

function postedLineOf(posted: PlaceResult, index: number): PlaceResult['lines'][number] {
  const line = posted.lines[index];
  if (line === undefined) {
    throw new Error(`The issue posted ${posted.lines.length} lines; line ${index} is missing.`);
  }
  return line;
}

export function requestRowOf(request: MaterialRequestRecord, state: string): AuditedRow {
  return {
    entity: 'material_request',
    entityId: request.id,
    action: 'update',
    branchId: request.branchId,
    fields: [{ field: 'state', before: request.state, after: state }],
  };
}

/** The typed quantities of the lines whose reservation was found; a line may draw its whole hold. */
function quantitiesHeld(
  lines: IssueAgainstRequestCommand['lines'],
  byId: ReadonlyMap<string, ReleasableReservation>,
): TypedQuantity[] {
  return lines.flatMap((line, index) => {
    const reservation = byId.get(line.reservationId);
    if (reservation === undefined) {
      return [];
    }
    return [
      {
        field: `lines.${index}`,
        quantity: line.quantity,
        takenFromKeyId: reservation.stockKeyId,
        holdBase: heldOf(reservation),
      },
    ];
  });
}

/** The named reservations, each open, of this request's lines, and asking for no more than it holds. */
async function issueLinesOf(
  tx: AppDatabase,
  factory: IssueAgainstRequestFactoryInput,
  asked: { input: IssueAgainstRequestCommand; lineIds: ReadonlySet<string> },
): Promise<IssueLine[]> {
  const { input, lineIds } = asked;
  const found = await findReleasableReservations(
    tx,
    input.lines.map((line) => line.reservationId),
  );
  const byId = new Map(found.map((reservation) => [reservation.id, reservation]));
  const lookups = await loadPostingLookups(tx, factory.ports, {
    stockKeyIds: found.map((reservation) => reservation.stockKeyId),
    itemIds: [],
    locationIds: [],
  });
  await refuseTooManyDecimals(
    tx,
    { ports: factory.ports, unitCodes: lookups.unitCodes },
    quantitiesHeld(input.lines, byId),
  );
  const lines: IssueLine[] = [];
  for (const [index, line] of input.lines.entries()) {
    const reservation = byId.get(line.reservationId);
    if (reservation === undefined || reservation.branchId !== factory.branchId) {
      throw notFound();
    }
    if (!lineIds.has(reservation.materialRequestLineId) || !isOpen(reservation)) {
      refuseWith(
        allocationErrors.reservationNotOpen,
        `lines.${index}.reservationId`,
        reservation.id,
      );
    }
    const field = `lines.${index}`;
    const { item } = lookups.stockKeyWithPlace({
      branchId: factory.branchId,
      stockKeyId: reservation.stockKeyId,
      field,
    });
    const { baseQuantity } = baseQuantityOf(lookups.unitCodes, {
      quantity: line.quantity,
      item,
      field,
    });
    if (compareDecimal(baseQuantity.value, heldOf(reservation)) > 0) {
      refuseWith(allocationErrors.issueExceedsReservation, `${field}.quantity`, baseQuantity.value);
    }
    lines.push({ reservation, quantity: baseQuantity });
  }
  return lines;
}

/**
 * Records the issue on each reservation and lowers its balance's reserved quantity, in stock key
 * id order, then reservation id.
 */
async function consumeHolds(
  tx: AppDatabase,
  stamp: WriteStamp,
  lines: readonly IssueLine[],
): Promise<AuditedRow[]> {
  const ordered = [...lines.entries()].sort(([, left], [, right]) =>
    compareLockOrder(left.reservation, right.reservation),
  );
  for (const [index, { reservation, quantity }] of ordered) {
    const written = await consumeReservationRow(tx, {
      current: reservation,
      consumedBase: addDecimal(reservation.consumedBase, quantity.value),
      stamp,
    });
    if (written === 'conflict') {
      refuseWith(
        allocationErrors.reservationNotOpen,
        `lines.${index}.reservationId`,
        reservation.id,
      );
    }
    const reserved = await unreserveBalance(tx, {
      tenantId: stamp.tenantId,
      branchId: reservation.branchId,
      stockKeyId: reservation.stockKeyId,
      qtyBase: quantity.value,
      actorId: stamp.actorId,
      at: stamp.at,
    });
    if (reserved === null) {
      throw new Error(
        `Stock key ${reservation.stockKeyId} holds less than ${quantity.value} reserved: the balance and reservation ${reservation.id} disagree.`,
      );
    }
  }
  return lines.map(({ reservation, quantity }) => ({
    entity: 'reservation',
    entityId: reservation.id,
    action: 'update',
    branchId: reservation.branchId,
    fields: [
      {
        field: 'consumed_base',
        before: reservation.consumedBase,
        after: addDecimal(reservation.consumedBase, quantity.value),
      },
    ],
  }));
}

/** True when what the reservations have issued covers the requested quantity of every line. */
async function everyLineIssued(tx: AppDatabase, request: MaterialRequestRecord): Promise<boolean> {
  const [lines, reservations] = await Promise.all([
    loadRequestLines(tx, [request.id]),
    findReleasableReservationsOfRequest(tx, request.id),
  ]);
  return lines.every((line) => {
    const issued = reservations
      .filter((reservation) => reservation.materialRequestLineId === line.lineId)
      .reduce((total, reservation) => addDecimal(total, reservation.consumedBase), '0');
    return compareDecimal(issued, line.requestedBase) >= 0;
  });
}

/** Closes the request when every line is issued; says whether it did. */
export async function closeWhenIssued(
  tx: AppDatabase,
  request: MaterialRequestRecord,
  stamp: WriteStamp,
): Promise<boolean> {
  if (!(await everyLineIssued(tx, request))) {
    return false;
  }
  const written = await closeMaterialRequestRow(tx, { current: request, stamp });
  if (written === 'conflict') {
    refuseWith(materialRequestErrors.requestNotOpen, 'materialRequestId', request.id);
  }
  return true;
}

/**
 * Issues allocated stock to the request's place: lets go of the hold, posts one production issue
 * that names the request, and closes the request once every line is issued. It cannot be reversed.
 */
export function issueAgainstRequestCommand(
  factory: IssueAgainstRequestFactoryInput,
): CommandDefinition<IssueAgainstRequestCommand, IssueAgainstRequestResult> {
  return {
    module: 'inventory',
    name: 'issue_against_request',
    permission: { kind: 'catalogue', key: permissionKey(issueProductionSave) },
    schema: issueAgainstRequestCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: issueAgainstRequestResultSchema,
    handle: async ({ tx, input, scope, stamp, executeNested }) => {
      if (!scope.branchIds.includes(factory.branchId)) {
        refuse('branch', 'The branch is outside your scope.', factory.branchId);
      }
      const [request] = await lockMaterialRequests(tx, [input.materialRequestId]);
      if (!request || request.branchId !== factory.branchId) {
        throw notFound();
      }
      if (request.state !== REQUEST_OPEN_STATE) {
        refuseWith(materialRequestErrors.requestNotOpen, 'materialRequestId', request.state);
      }
      const requestLines = await loadRequestLines(tx, [request.id]);
      const lines = await issueLinesOf(tx, factory, {
        input,
        lineIds: new Set(requestLines.map((line) => line.lineId)),
      });
      const consumedRows = await consumeHolds(tx, stamp, lines);
      const posted = await executeNested(
        issueToProductionCommand({ ...factory, quantitiesAlreadyChecked: true }),
        {
          commandId: deriveCommandId(input.commandId, NESTED_STEP),
          businessDate: input.businessDate,
          sourceDocument: { type: 'material_request', id: request.id, code: request.number },
          lines: lines.map(({ reservation, quantity }) => ({
            stockKeyId: reservation.stockKeyId,
            quantity,
            toLocationId: request.toLocationId,
          })),
        },
      );
      const closing = await closeWhenIssued(tx, request, stamp);
      const requestState = closing ? REQUEST_CLOSED_STATE : REQUEST_OPEN_STATE;
      return {
        result: {
          commandId: input.commandId,
          movementId: posted.movementId,
          requestState,
          lines: lines.map(({ reservation }, index) => ({
            reservationId: reservation.id,
            ...postedLineOf(posted, index),
          })),
        },
        auditedRows: closing
          ? [...consumedRows, requestRowOf(request, requestState)]
          : consumedRows,
      };
    },
  };
}
