import {
  inspectionMoveErrors,
  inspectionMoveSourceType,
  movableRequestStates,
  moveToInspectionResultSchema,
  moveToInspectionSchema,
  placeResultSchema,
  type MoveToInspectionInput,
  type MoveToInspectionResult,
  type TransferCommand,
} from '@loomtiq/contracts';
import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import {
  deriveCommandId,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import { inspectionMoveSave } from '../domain/permissions';
import {
  findRequestToMove,
  moveRequestStock,
  type RequestToMove,
} from '../infra/request-repository';
import type { HeldStock } from './disposition-support';
import type { QualityPorts } from './ports';
import { refuseShortStock, refuseUncoveredStock } from './uncovered-stock';

const MOVE_PURPOSE = 'move-to-inspection';
const INSPECTION_LOCATION_TYPE = 'quality';

export interface MoveToInspectionFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: Pick<
    QualityPorts,
    'transferStock' | 'lookupStockLocationType' | 'findUncoveredStock' | 'findShortStock'
  >;
}

type Movable = RequestToMove & { stockKeyId: string };

function conflict(): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict));
}

function refuse(field: string, message: string): never {
  throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}

function loadMovable(found: RequestToMove | null, input: MoveToInspectionInput): Movable {
  if (!found) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  if (found.version !== input.expectedRequestVersion) {
    throw conflict();
  }
  if (!movableRequestStates.some((state) => state === found.state)) {
    refuse('requestId', inspectionMoveErrors.requestNotMovable.message);
  }
  if (found.unitCount > 0) {
    refuse('requestId', inspectionMoveErrors.unitsNotMovable.message);
  }
  if (found.stockKeyId === null) {
    refuse('requestId', inspectionMoveErrors.noStock.message);
  }
  return { ...found, stockKeyId: found.stockKeyId };
}

function transferBody(input: MoveToInspectionInput, request: Movable): TransferCommand {
  return {
    commandId: deriveCommandId(input.commandId, MOVE_PURPOSE),
    businessDate: input.businessDate,
    ...(input.note === undefined ? {} : { note: input.note }),
    sourceDocument: { type: inspectionMoveSourceType, id: request.id, code: request.number },
    lines: [
      {
        stockKeyId: request.stockKeyId,
        quantity: { value: request.lotValue, unit: request.lotUnit },
        toLocationId: input.toLocationId,
      },
    ],
  };
}

/** The lot as it lay on its old stock key. */
function heldLotOf(request: Movable): HeldStock {
  return {
    stockKeyId: request.stockKeyId,
    handlingUnitCode: request.lotCode,
    quantity: { value: request.lotValue, unit: request.lotUnit },
  };
}

/** Moves the lot through inventory and returns the movement and the lot's new stock key. */
async function transferLot(
  session: CommandSession<MoveToInspectionInput>,
  factory: MoveToInspectionFactoryInput,
  request: Movable,
): Promise<{ movementId: string; stockKeyId: string }> {
  const { transferStock } = factory.ports;
  if (!transferStock) {
    throw new Error(
      'Moving a lot to inspection needs the transferStock port, and the host did not wire it.',
    );
  }
  const result = placeResultSchema.parse(
    await transferStock({
      executeNested: session.executeNested,
      branchId: factory.branchId,
      command: transferBody(session.input, request),
    }),
  );
  const line = result.lines[0];
  if (!line) {
    throw new Error(`The transfer of stock key ${request.stockKeyId} returned no line.`);
  }
  return { movementId: result.movementId, stockKeyId: line.toStockKeyId };
}

function auditedMove(input: {
  branchId: string;
  request: Movable;
  moved: { movementId: string; stockKeyId: string };
  state: string;
}): readonly AuditedRow[] {
  const { branchId, request, moved, state } = input;
  return [
    {
      entity: 'inspection_request',
      entityId: request.id,
      action: 'update',
      branchId,
      fields: [
        { field: 'stock_key_id', before: request.stockKeyId, after: moved.stockKeyId },
        { field: 'movement_id', after: moved.movementId },
        ...(state === request.state
          ? []
          : [{ field: 'state', before: request.state, after: state }]),
      ],
    },
  ];
}

export function moveToInspectionCommand(
  factory: MoveToInspectionFactoryInput,
): CommandDefinition<MoveToInspectionInput, MoveToInspectionResult> {
  return {
    module: 'quality',
    name: 'move_to_inspection',
    permission: { kind: 'catalogue', key: permissionKey(inspectionMoveSave) },
    schema: moveToInspectionSchema,
    commandId: (input) => input.commandId,
    resultSchema: moveToInspectionResultSchema,
    handle: async (session) => {
      const { input, tx, stamp, scope } = session;
      if (!scope.branchIds.includes(factory.branchId)) {
        throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside your scope.');
      }
      const request = loadMovable(await findRequestToMove(tx, input.requestId), input);
      const moved = await transferLot(session, factory, request);
      const placeType = await factory.ports.lookupStockLocationType(tx, moved.stockKeyId);
      if (placeType !== INSPECTION_LOCATION_TYPE) {
        refuse('toLocationId', inspectionMoveErrors.notInspectionPlace.message);
      }
      const state = 'ready';
      const stored = await moveRequestStock(tx, request, {
        stockKeyId: moved.stockKeyId,
        state,
        stamp: { ...stamp, version: request.version + 1 },
      });
      if (!stored) {
        throw conflict();
      }
      const taken = {
        branchId: factory.branchId,
        moved: [heldLotOf(request)],
        field: 'requestId',
      };
      await refuseUncoveredStock(tx, factory.ports, taken);
      await refuseShortStock(tx, factory.ports, taken);
      return {
        result: {
          commandId: input.commandId,
          requestId: request.id,
          version: request.version + 1,
          state,
          movementId: moved.movementId,
        },
        auditedRows: auditedMove({ branchId: factory.branchId, request, moved, state }),
      };
    },
  };
}
