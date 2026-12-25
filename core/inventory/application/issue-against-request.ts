import {
  allocationErrors,
  issueAgainstRequestCommandSchema,
  issueAgainstRequestResultSchema,
  materialRequestErrors,
  type PlaceResult,
  type IssueAgainstRequestCommand,
  type IssueAgainstRequestResult,
  type SourceDocument,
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
  type CommandSession,
  type WriteStamp,
} from '@loomtiq/write';
import { issueProductionSave } from '../domain/permissions';
import { materialRequestDocument } from '../domain/reserved-document-type';
import {
  closeMaterialRequestRow,
  lockMaterialRequests,
  type MaterialRequestRecord,
} from '../infra/material-request-repository';
import { loadRequestLines } from '../infra/material-request-queries';
import {
  changeReservations,
  findReleasableReservations,
  findReleasableReservationsOfRequest,
  lockReservationsOfRequest,
  type ReleasableReservation,
} from '../infra/reservation-repository';
import { internStockKeysInOrder, type StockKeyRecord } from '../infra/stock-key-repository';
import { changeBalancesTogether, lockBalancesFirst } from './balance-changes';
import { assertBranchInScope } from './create-stock';
import {
  baseQuantityOf,
  refuseTooManyDecimals,
  type ItemsRead,
  refuseWith,
  type TypedQuantity,
} from './line-support';
import { dimensionsWithLocation } from './move-stock';
import { issueToProductionCommand } from './place-stock';
import type { InventoryPorts } from './ports';
import { loadPostingLookups } from './posting-lookups';
import {
  compareLockOrder,
  heldOf,
  isOpen,
  releaseOpenReservations,
  unreservingStep,
} from './release-reservations';

export const REQUEST_OPEN_STATE = 'open';
export const REQUEST_CLOSED_STATE = 'closed';
const NESTED_STEP = 'issue_production';
/** Why a hold still open when the request closes is let go. */
const LEFTOVER_HOLD_REASON = 'request_issued';

export interface IssueAgainstRequestFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

interface IssueLine {
  reservation: ReleasableReservation;
  stockKey: StockKeyRecord;
  /** In the item's base unit. */
  quantity: { value: string; unit: string };
}

interface RequestIssue {
  readonly request: MaterialRequestRecord;
  /** Every hold of the request that is open, those of the lines among them. */
  readonly openHolds: readonly ReleasableReservation[];
  readonly lines: readonly IssueLine[];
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
  items: ItemsRead,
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
        item: items.itemOfKey(reservation.stockKeyId),
        takenFromKeyId: reservation.stockKeyId,
        holdBase: heldOf(reservation),
      },
    ];
  });
}

/** The named reservations, each open, of this request's lines, and asking for no more than it holds. */
async function issueLinesOf(
  session: Pick<CommandSession<IssueAgainstRequestCommand>, 'tx' | 'scope' | 'input'>,
  factory: IssueAgainstRequestFactoryInput,
  lineIds: ReadonlySet<string>,
): Promise<IssueLine[]> {
  const { tx, input } = session;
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
    session,
    { ...factory, unitCodes: lookups.unitCodes },
    quantitiesHeld(input.lines, byId, lookups),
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
    const { key, item } = lookups.stockKeyWithPlace({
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
    lines.push({ reservation, stockKey: key, quantity: baseQuantity });
  }
  return lines;
}

/**
 * Locks every balance the command can change, in one stock key order: the keys of the request's open
 * holds, because the holds left over are let go when the issue closes the request, and the keys at the
 * request's place that the nested issue adds to. Locked apart, a return onto the same keys could hold
 * one of the second set while it waits for one of the first.
 * Keys that place does not have yet are made first, because only a key that exists can be locked.
 */
async function lockBalancesOfIssue(
  tx: AppDatabase,
  stamp: WriteStamp,
  issue: RequestIssue,
): Promise<void> {
  const { request, openHolds, lines } = issue;
  const destinations = await internStockKeysInOrder(
    tx,
    stamp,
    lines.map((line) => dimensionsWithLocation(line.stockKey, request.toLocationId)),
  );
  await lockBalancesFirst({ tx, stamp }, request.branchId, [
    ...openHolds.map((hold) => hold.stockKeyId),
    ...destinations.values(),
  ]);
}

/**
 * Records the issue on each reservation, locks every balance the whole command can change, then lowers
 * what the held keys reserve. The nested issue's balances are locked here too, so that all are taken
 * in one key order.
 */
async function consumeHolds(
  tx: AppDatabase,
  stamp: WriteStamp,
  issue: RequestIssue,
): Promise<AuditedRow[]> {
  const { request, lines } = issue;
  const ordered = [...lines.entries()].sort(([, left], [, right]) =>
    compareLockOrder(left.reservation, right.reservation),
  );
  const written = await changeReservations(tx, {
    stamp,
    changes: ordered.map(([, { reservation, quantity }]) => ({
      id: reservation.id,
      version: reservation.version,
      consumedBase: addDecimal(reservation.consumedBase, quantity.value),
      releasedBase: reservation.releasedBase,
    })),
  });
  for (const [index, { reservation }] of ordered) {
    if (!written.has(reservation.id)) {
      refuseWith(
        allocationErrors.reservationNotOpen,
        `lines.${index}.reservationId`,
        reservation.id,
      );
    }
  }
  await lockBalancesOfIssue(tx, stamp, issue);
  await changeBalancesTogether(
    { tx, stamp },
    request.branchId,
    ordered.map(([, { reservation, quantity }]) => unreservingStep(reservation, quantity.value)),
  );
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
async function everyLineIssued(
  tx: AppDatabase,
  request: MaterialRequestRecord,
  reservations: readonly ReleasableReservation[],
): Promise<boolean> {
  const lines = await loadRequestLines(tx, [request.id]);
  return lines.every((line) => {
    const issued = reservations
      .filter((reservation) => reservation.materialRequestLineId === line.lineId)
      .reduce((total, reservation) => addDecimal(total, reservation.consumedBase), '0');
    return compareDecimal(issued, line.requestedBase) >= 0;
  });
}

/**
 * Closes the request when every line is issued, and says which state it is in. Whole units can cover
 * a line that also holds loose stock, so every hold still open is let go then, as cancel does, and no
 * stock stays reserved for a closed request. The caller locked the reservations of the request and
 * the balances of the open ones before it moved any stock. The reservations are read again here,
 * because the issue may have drawn on one of them.
 */
export async function closeWhenIssued(
  tx: AppDatabase,
  request: MaterialRequestRecord,
  stamp: WriteStamp,
): Promise<{
  requestState: IssueAgainstRequestResult['requestState'];
  auditedRows: AuditedRow[];
}> {
  const reservations = await findReleasableReservationsOfRequest(tx, request.id);
  if (!(await everyLineIssued(tx, request, reservations))) {
    return { requestState: REQUEST_OPEN_STATE, auditedRows: [] };
  }
  const { auditedRows: releasedRows } = await releaseOpenReservations(tx, {
    stamp,
    reasonCode: LEFTOVER_HOLD_REASON,
    branchId: request.branchId,
    reservations: reservations.filter(isOpen),
    conflictField: 'materialRequestId',
  });
  const written = await closeMaterialRequestRow(tx, { current: request, stamp });
  if (written === 'conflict') {
    refuseWith(materialRequestErrors.requestNotOpen, 'materialRequestId', request.id);
  }
  return {
    requestState: REQUEST_CLOSED_STATE,
    auditedRows: [...releasedRows, requestRowOf(request, REQUEST_CLOSED_STATE)],
  };
}

/** The document the request serves, or null when it serves none. */
export function servedDocumentOf(request: MaterialRequestRecord): SourceDocument | null {
  const { forDocumentType: type, forDocumentId: id, forDocumentCode: code } = request;
  return type === null || code === null ? null : { type, id, code };
}

/** Tells the owner of the request about the issue, when the host wired one. */
export async function tellRequestOwner(
  ports: InventoryPorts,
  issued: {
    readonly tx: AppDatabase;
    readonly stamp: WriteStamp;
    readonly request: MaterialRequestRecord;
    readonly movementId: string;
  },
): Promise<void> {
  await ports.requestIssued?.(issued.tx, {
    materialRequestId: issued.request.id,
    forDocument: servedDocumentOf(issued.request),
    movementId: issued.movementId,
    stamp: issued.stamp,
  });
}

/**
 * Issues allocated stock to the request's place: lets go of the hold, posts one production issue
 * that names the request, and, once every line is issued, closes the request and lets go of every
 * hold still open. It cannot be reversed.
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
      assertBranchInScope(scope, factory.branchId);
      const [request] = await lockMaterialRequests(tx, [input.materialRequestId]);
      if (!request || request.branchId !== factory.branchId) {
        throw notFound();
      }
      if (request.state !== REQUEST_OPEN_STATE) {
        refuseWith(materialRequestErrors.requestNotOpen, 'materialRequestId', request.state);
      }
      const openHolds = (await lockReservationsOfRequest(tx, request.id)).filter(isOpen);
      const requestLines = await loadRequestLines(tx, [request.id]);
      const lines = await issueLinesOf(
        { tx, scope, input },
        factory,
        new Set(requestLines.map((line) => line.lineId)),
      );
      const consumedRows = await consumeHolds(tx, stamp, { request, openHolds, lines });
      const posted = await executeNested(
        issueToProductionCommand({ ...factory, quantitiesAlreadyChecked: true }),
        {
          commandId: deriveCommandId(input.commandId, NESTED_STEP),
          businessDate: input.businessDate,
          sourceDocument: materialRequestDocument(request),
          lines: lines.map(({ reservation, quantity }) => ({
            stockKeyId: reservation.stockKeyId,
            quantity,
            toLocationId: request.toLocationId,
          })),
        },
      );
      const { requestState, auditedRows: closingRows } = await closeWhenIssued(tx, request, stamp);
      await tellRequestOwner(factory.ports, { tx, stamp, request, movementId: posted.movementId });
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
        auditedRows: [...consumedRows, ...closingRows],
      };
    },
  };
}
