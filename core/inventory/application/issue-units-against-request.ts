import {
  issueUnitsAgainstRequestCommandSchema,
  issueUnitsAgainstRequestResultSchema,
  materialRequestErrors,
  type IssueUnitsAgainstRequestCommand,
  type IssueUnitsAgainstRequestResult,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  deriveCommandId,
  type AuditedRow,
  type CommandDefinition,
  type WriteStamp,
} from '@loomtiq/write';
import { issueProductionSave } from '../domain/permissions';
import { materialRequestDocument } from '../domain/reserved-document-type';
import { findMovementWithLines } from '../infra/ledger-repository';
import {
  lockMaterialRequests,
  type MaterialRequestRecord,
} from '../infra/material-request-repository';
import { loadRequestLines, type RequestLineRow } from '../infra/material-request-queries';
import {
  insertReservations,
  lockReservationsOfRequest,
  type NewReservation,
  type ReleasableReservation,
} from '../infra/reservation-repository';
import { reservationInsertRowOf } from './allocate-stock';
import { assertBranchInScope } from './create-stock';
import { refuseUnitsUnknownOrElsewhere } from './handling-unit-contents';
import {
  closeWhenIssued,
  notFound,
  REQUEST_CLOSED_STATE,
  REQUEST_OPEN_STATE,
  requestRowOf,
  tellRequestOwner,
} from './issue-against-request';
import { refuse, refuseWith } from './line-support';
import type { BalanceSession } from './balance-changes';
import { lockStockToIssueUnits } from './lock-stock-first';
import { issueHandlingUnitsToProductionCommand } from './move-handling-units';
import type { InventoryPorts } from './ports';
import { loadPostingLookups } from './posting-lookups';
import { isOpen, releaseOpenReservations } from './release-reservations';

const NESTED_STEP = 'issue_handling_units';
/** Why a hold still open when the request closes is let go. */
const LEFTOVER_HOLD_REASON = 'request_issued';
const UNIT_NOT_FOUND = 'The handling unit was not found.';
const LINE_NOT_ON_REQUEST = 'The request line is not on this material request.';
const OTHER_ITEM = 'The handling unit holds another item than the request line.';
const NESTED_UNITS = 'Issue the units that hold the stock, not the unit they sit in.';

/**
 * A whole-unit issue is not chosen by an allocation policy. Its reservation rows name this one,
 * so the request's issued totals and history read them like any other (INV-M2-T23b).
 */
export const WHOLE_UNIT_ISSUE_POLICY = { id: 'whole_unit_issue', version: 1 } as const;

export interface IssueUnitsAgainstRequestFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

/** One stock key the nested move took, and the request line it counts for. */
interface IssuedKey {
  readonly requestLine: RequestLineRow;
  readonly handlingUnitId: string;
  readonly fromStockKeyId: string;
  readonly toStockKeyId: string;
  readonly baseQuantity: string;
}

async function lockOpenRequest(
  tx: AppDatabase,
  branchId: string,
  requestId: string,
): Promise<MaterialRequestRecord> {
  const [request] = await lockMaterialRequests(tx, [requestId]);
  if (!request || request.branchId !== branchId) {
    throw notFound();
  }
  if (request.state !== REQUEST_OPEN_STATE) {
    refuseWith(materialRequestErrors.requestNotOpen, 'materialRequestId', request.state);
  }
  return request;
}

/** A named unit's body line: its position (for refusal fields) and its request line. */
interface UnitLine {
  readonly index: number;
  readonly requestLine: RequestLineRow;
}

/**
 * Each named unit's request line, by unit id, with every unit known and of this branch, before
 * any unit lock.
 */
async function unitLinesOfBody(
  tx: AppDatabase,
  input: IssueUnitsAgainstRequestCommand,
  context: { readonly request: MaterialRequestRecord; readonly branchId: string },
): Promise<Map<string, UnitLine>> {
  const requestLines = new Map(
    (await loadRequestLines(tx, [context.request.id])).map((line) => [line.lineId, line]),
  );
  await refuseUnitsUnknownOrElsewhere(
    tx,
    input.lines.map((line, index) => ({
      handlingUnitId: line.handlingUnitId,
      field: `lines.${index}.handlingUnitId`,
      notFoundMessage: UNIT_NOT_FOUND,
    })),
    context.branchId,
  );
  const unitLines = new Map<string, UnitLine>();
  for (const [index, { requestLineId, handlingUnitId }] of input.lines.entries()) {
    const requestLine = requestLines.get(requestLineId);
    if (requestLine === undefined) {
      return refuse(`lines.${index}.requestLineId`, LINE_NOT_ON_REQUEST, requestLineId);
    }
    unitLines.set(handlingUnitId, { index, requestLine });
  }
  return unitLines;
}

/** The body line of the unit a moved line came from; a unit nobody named sat inside a named one. */
function unitLineOf(
  unitLines: ReadonlyMap<string, UnitLine>,
  moved: { readonly lineId: string; readonly handlingUnitId: string | undefined },
): UnitLine & { readonly handlingUnitId: string } {
  if (moved.handlingUnitId === undefined) {
    throw new Error(`Moved line ${moved.lineId} names no handling unit.`);
  }
  const unitLine = unitLines.get(moved.handlingUnitId);
  if (unitLine === undefined) {
    return refuse('lines', NESTED_UNITS, moved.handlingUnitId);
  }
  return { ...unitLine, handlingUnitId: moved.handlingUnitId };
}

function refuseOtherItem(
  key: { readonly itemId: string; readonly variantId: string | null } | undefined,
  unitLine: UnitLine & { readonly handlingUnitId: string },
): void {
  const { requestLine } = unitLine;
  if (key?.itemId !== requestLine.itemId || key.variantId !== requestLine.variantId) {
    refuse(`lines.${unitLine.index}.handlingUnitId`, OTHER_ITEM, unitLine.handlingUnitId);
  }
}

/**
 * Reads the posted movement back and counts each moved key on its unit's request line. A refusal
 * here rolls the whole command back, the nested move included.
 */
async function issuedKeysOf(
  tx: AppDatabase,
  ports: InventoryPorts,
  moved: {
    readonly movementId: string;
    readonly unitOfLine: ReadonlyMap<string, string>;
    readonly unitLines: ReadonlyMap<string, UnitLine>;
  },
): Promise<IssuedKey[]> {
  const stored = await findMovementWithLines(tx, moved.movementId);
  if (stored === null) {
    throw new Error(`Movement ${moved.movementId} was posted but cannot be read back.`);
  }
  const lookups = await loadPostingLookups(tx, ports, {
    stockKeyIds: stored.lines.map((line) => line.fromStockKeyId),
    itemIds: [],
    locationIds: [],
  });
  return stored.lines.map((line) => {
    const unitLine = unitLineOf(moved.unitLines, {
      lineId: line.id,
      handlingUnitId: moved.unitOfLine.get(line.id),
    });
    refuseOtherItem(lookups.stockKey(line.fromStockKeyId), unitLine);
    return {
      requestLine: unitLine.requestLine,
      handlingUnitId: unitLine.handlingUnitId,
      fromStockKeyId: line.fromStockKeyId,
      toStockKeyId: line.toStockKeyId,
      baseQuantity: line.baseQuantity,
    };
  });
}

/**
 * Without an open hold the units' movement is the only posting, and it takes its own locks. With one,
 * the holds may be let go after it, so their balances are locked together with the units' stock.
 */
async function lockUnitsAndHeldStock(
  session: BalanceSession,
  issue: {
    readonly request: MaterialRequestRecord;
    readonly openHolds: readonly ReleasableReservation[];
    readonly lines: IssueUnitsAgainstRequestCommand['lines'];
  },
): Promise<void> {
  const { request, openHolds, lines } = issue;
  if (openHolds.length === 0) {
    return;
  }
  await lockStockToIssueUnits(session, {
    branchId: request.branchId,
    lines,
    toLocationId: request.toLocationId,
    heldKeyIds: openHolds.map((hold) => hold.stockKeyId),
  });
}

/**
 * Rolls can cover a line that also holds loose stock (allocation reserves loose stock only). When
 * the rolls close the request, every hold still open is let go, as cancel does, so no stock stays
 * reserved for a closed request. The holds were read, and their balances locked, before the units moved.
 */
async function releaseLeftoverHolds(
  tx: AppDatabase,
  stamp: WriteStamp,
  leftover: {
    readonly request: MaterialRequestRecord;
    readonly openHolds: readonly ReleasableReservation[];
  },
): Promise<AuditedRow[]> {
  const { request, openHolds } = leftover;
  const { auditedRows } = await releaseOpenReservations(tx, {
    stamp,
    reasonCode: LEFTOVER_HOLD_REASON,
    branchId: request.branchId,
    reservations: openHolds,
    conflictField: 'materialRequestId',
  });
  return auditedRows;
}

/** One reservation per key, issued in full at once, so its request line's issued total counts it. */
function reservationOf(
  issued: IssuedKey,
  context: { branchId: string; actorName: string },
): NewReservation {
  return {
    id: uuidv7(),
    branchId: context.branchId,
    materialRequestLineId: issued.requestLine.lineId,
    stockKeyId: issued.fromStockKeyId,
    reservedBase: issued.baseQuantity,
    consumedBase: issued.baseQuantity,
    policyId: WHOLE_UNIT_ISSUE_POLICY.id,
    policyVersion: WHOLE_UNIT_ISSUE_POLICY.version,
    reservedByName: context.actorName,
  };
}

/** The result line of each issued key, its quantity in the request line's base unit. */
async function resultLinesOf(
  tx: AppDatabase,
  ports: InventoryPorts,
  issued: readonly IssuedKey[],
): Promise<IssueUnitsAgainstRequestResult['lines']> {
  const unitIds = [...new Set(issued.map((key) => key.requestLine.baseUnitId))];
  const codes = await ports.unitCodes(tx, unitIds);
  return issued.map((key) => {
    const unit = codes.get(key.requestLine.baseUnitId);
    if (unit === undefined) {
      throw new Error(
        `Base unit ${key.requestLine.baseUnitId} of request line ${key.requestLine.lineId} has no unit code.`,
      );
    }
    return {
      requestLineId: key.requestLine.lineId,
      handlingUnitId: key.handlingUnitId,
      fromStockKeyId: key.fromStockKeyId,
      toStockKeyId: key.toStockKeyId,
      issued: { value: key.baseQuantity, unit },
    };
  });
}

/**
 * Issues whole handling units (rolls) to the request's place against its lines, with no
 * reservation first: the units move with T14's issue, each moved key is counted on its line, and
 * the request closes once every line is issued. A roll is issued whole, so a line may be over-issued;
 * the rest comes back with a return from production.
 */
export function issueUnitsAgainstRequestCommand(
  factory: IssueUnitsAgainstRequestFactoryInput,
): CommandDefinition<IssueUnitsAgainstRequestCommand, IssueUnitsAgainstRequestResult> {
  return {
    module: 'inventory',
    name: 'issue_units_against_request',
    permission: { kind: 'catalogue', key: permissionKey(issueProductionSave) },
    schema: issueUnitsAgainstRequestCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: issueUnitsAgainstRequestResultSchema,
    handle: async ({ tx, input, scope, stamp, actor, executeNested }) => {
      assertBranchInScope(scope, factory.branchId);
      const request = await lockOpenRequest(tx, factory.branchId, input.materialRequestId);
      const openHolds = (await lockReservationsOfRequest(tx, request.id)).filter(isOpen);
      const unitLines = await unitLinesOfBody(tx, input, {
        request,
        branchId: factory.branchId,
      });
      await lockUnitsAndHeldStock({ tx, stamp }, { request, openHolds, lines: input.lines });
      const posted = await executeNested(issueHandlingUnitsToProductionCommand(factory), {
        commandId: deriveCommandId(input.commandId, NESTED_STEP),
        businessDate: input.businessDate,
        sourceDocument: materialRequestDocument(request),
        lines: input.lines.map((line) => ({
          handlingUnitId: line.handlingUnitId,
          toLocationId: request.toLocationId,
        })),
      });
      const issued = await issuedKeysOf(tx, factory.ports, {
        movementId: posted.movementId,
        unitOfLine: new Map(posted.lines.map((line) => [line.lineId, line.handlingUnitId])),
        unitLines,
      });
      const reservations = issued.map((key) =>
        reservationOf(key, { branchId: factory.branchId, actorName: actor.label }),
      );
      await insertReservations(tx, { stamp, reservations });
      const closing = await closeWhenIssued(tx, request, stamp);
      const releasedRows = closing
        ? await releaseLeftoverHolds(tx, stamp, { request, openHolds })
        : [];
      const requestState = closing ? REQUEST_CLOSED_STATE : REQUEST_OPEN_STATE;
      await tellRequestOwner(factory.ports, { tx, stamp, request, movementId: posted.movementId });
      return {
        result: {
          commandId: input.commandId,
          movementId: posted.movementId,
          requestState,
          lines: await resultLinesOf(tx, factory.ports, issued),
        },
        auditedRows: [
          ...reservations.map(reservationInsertRowOf),
          ...releasedRows,
          ...(closing ? [requestRowOf(request, requestState)] : []),
        ],
      };
    },
  };
}
