import {
  handlingUnitErrors,
  issueUnitsAgainstRequestCommandSchema,
  issueUnitsAgainstRequestResultSchema,
  materialRequestErrors,
  type IssueUnitsAgainstRequestCommand,
  type IssueUnitsAgainstRequestResult,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  WriteError,
  WriteErrorCode,
  deriveCommandId,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
} from '@loomtiq/write';
import { issueProductionSave } from '../domain/permissions';
import { findHandlingUnits } from '../infra/handling-unit-repository';
import { findMovementWithLines } from '../infra/ledger-repository';
import {
  lockMaterialRequests,
  type MaterialRequestRecord,
} from '../infra/material-request-repository';
import { loadRequestLines, type RequestLineRow } from '../infra/material-request-queries';
import { insertReservations, type NewReservation } from '../infra/reservation-repository';
import { closeWhenIssued, requestRowOf } from './issue-against-request';
import { refuse, refuseWith } from './line-support';
import { issueHandlingUnitsToProductionCommand } from './move-handling-units';
import type { InventoryPorts } from './ports';
import { loadPostingLookups } from './posting-lookups';

const REQUEST_OPEN_STATE = 'open';
const REQUEST_CLOSED_STATE = 'closed';
const NESTED_STEP = 'issue_handling_units';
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

function notFound(): WriteError {
  return new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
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

/** Each body line's request line, and each unit known and of this branch, before any unit lock. */
async function requestLinesOfBody(
  tx: AppDatabase,
  input: IssueUnitsAgainstRequestCommand,
  context: { readonly request: MaterialRequestRecord; readonly branchId: string },
): Promise<RequestLineRow[]> {
  const requestLines = new Map(
    (await loadRequestLines(tx, [context.request.id])).map((line) => [line.lineId, line]),
  );
  const units = await findHandlingUnits(
    tx,
    input.lines.map((line) => line.handlingUnitId),
  );
  return input.lines.map(({ requestLineId, handlingUnitId }, index) => {
    const requestLine = requestLines.get(requestLineId);
    if (requestLine === undefined) {
      return refuse(`lines.${index}.requestLineId`, LINE_NOT_ON_REQUEST, requestLineId);
    }
    const unit = units.get(handlingUnitId);
    if (unit === undefined) {
      return refuse(`lines.${index}.handlingUnitId`, UNIT_NOT_FOUND, handlingUnitId);
    }
    if (unit.branchId !== context.branchId) {
      refuseWith(handlingUnitErrors.notHere, `lines.${index}.handlingUnitId`, handlingUnitId);
    }
    return requestLine;
  });
}

/**
 * Matches each moved key to the body line of its unit. A key of a unit nobody named sat inside a
 * named one, and a key of another item than its request line is refused; either refusal rolls
 * the whole command back, the nested move included.
 */
async function issuedKeysOf(
  tx: AppDatabase,
  ports: InventoryPorts,
  moved: {
    readonly movementId: string;
    readonly unitOfLine: ReadonlyMap<string, string>;
    readonly body: IssueUnitsAgainstRequestCommand;
    readonly requestLines: readonly RequestLineRow[];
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
  const indexOfUnit = new Map(moved.body.lines.map((line, index) => [line.handlingUnitId, index]));
  return stored.lines.map((line) => {
    const handlingUnitId = moved.unitOfLine.get(line.id) ?? '';
    const index = indexOfUnit.get(handlingUnitId);
    const requestLine = index === undefined ? undefined : moved.requestLines[index];
    if (index === undefined || requestLine === undefined) {
      return refuse('lines', NESTED_UNITS, handlingUnitId);
    }
    const key = lookups.stockKey(line.fromStockKeyId);
    if (key?.itemId !== requestLine.itemId || key.variantId !== requestLine.variantId) {
      refuse(`lines.${index}.handlingUnitId`, OTHER_ITEM, handlingUnitId);
    }
    return {
      requestLine,
      handlingUnitId,
      fromStockKeyId: line.fromStockKeyId,
      toStockKeyId: line.toStockKeyId,
      baseQuantity: line.baseQuantity,
    };
  });
}

/** One reservation per key, issued in full at once, so its request line's issued total counts it. */
function reservationOf(issued: IssuedKey, context: { branchId: string; actorName: string }) {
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
  } satisfies NewReservation;
}

function reservationRowOf(reservation: ReturnType<typeof reservationOf>): AuditedRow {
  return {
    entity: 'reservation',
    entityId: reservation.id,
    action: 'insert',
    branchId: reservation.branchId,
    fields: [
      { field: 'material_request_line_id', before: null, after: reservation.materialRequestLineId },
      { field: 'stock_key_id', before: null, after: reservation.stockKeyId },
      { field: 'reserved_base', before: null, after: reservation.reservedBase },
      { field: 'consumed_base', before: null, after: reservation.consumedBase },
      { field: 'policy_id', before: null, after: reservation.policyId },
    ],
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
      if (!scope.branchIds.includes(factory.branchId)) {
        refuse('branch', 'The branch is outside your scope.', factory.branchId);
      }
      const request = await lockOpenRequest(tx, factory.branchId, input.materialRequestId);
      const requestLines = await requestLinesOfBody(tx, input, {
        request,
        branchId: factory.branchId,
      });
      const posted = await executeNested(issueHandlingUnitsToProductionCommand(factory), {
        commandId: deriveCommandId(input.commandId, NESTED_STEP),
        businessDate: input.businessDate,
        sourceDocument: { type: 'material_request', id: request.id, code: request.number },
        lines: input.lines.map((line) => ({
          handlingUnitId: line.handlingUnitId,
          toLocationId: request.toLocationId,
        })),
      });
      const issued = await issuedKeysOf(tx, factory.ports, {
        movementId: posted.movementId,
        unitOfLine: new Map(posted.lines.map((line) => [line.lineId, line.handlingUnitId])),
        body: input,
        requestLines,
      });
      const reservations = issued.map((key) =>
        reservationOf(key, { branchId: factory.branchId, actorName: actor.label }),
      );
      await insertReservations(tx, { stamp, reservations });
      const closing = await closeWhenIssued(tx, request, stamp);
      const requestState = closing ? REQUEST_CLOSED_STATE : REQUEST_OPEN_STATE;
      return {
        result: {
          commandId: input.commandId,
          movementId: posted.movementId,
          requestState,
          lines: await resultLinesOf(tx, factory.ports, issued),
        },
        auditedRows: [
          ...reservations.map(reservationRowOf),
          ...(closing ? [requestRowOf(request, requestState)] : []),
        ],
      };
    },
  };
}
