import { z } from 'zod';
import { commandEnvelope, commandId } from './inventory-commands';
import { inspectionRequestStates, qualityMessages } from './quality-request';

export const inspectionMovePaths = {
  move: '/v1/quality/requests/{requestId}/move-to-inspection',
} as const;

/** The source document type the move gives its transfer, so the stock ledger names the request. */
export const inspectionMoveSourceType = 'inspection_request';

/** Material moves to inspection only while the request is in one of these states. */
export const movableRequestStates = ['requested', 'ready'] as const;

const id = z.uuid();
const version = z.number().int().min(1, qualityMessages.version);

/**
 * Moves the whole lot of a request from where it is held to an inspection place, which is a
 * `quality` location of the branch. The quantity is the request's lot, never a body field.
 * The branch comes from the session.
 */
export const moveToInspectionSchema = z.object({
  ...commandEnvelope,
  requestId: id,
  /** The request version the screen last read; a stale one is a conflict. */
  expectedRequestVersion: version,
  toLocationId: id,
});

export const moveToInspectionResultSchema = z.object({
  commandId,
  requestId: id,
  version,
  state: z.enum(inspectionRequestStates),
  /** Inventory's transfer movement. */
  movementId: id,
});

export const inspectionMoveErrors = {
  requestNotMovable: {
    code: 'inspection_request_not_movable',
    message: 'Material moves to inspection only while the request is requested or ready.',
  },
  noStock: {
    code: 'inspection_request_has_no_stock',
    message: 'This request names no stock, so there is nothing to move.',
  },
  notInspectionPlace: {
    code: 'not_an_inspection_place',
    message: 'Material for inspection goes only to a quality place of this branch.',
  },
  unitsNotMovable: {
    code: 'inspection_request_units_not_movable',
    message: 'A request made of handling units cannot be moved to inspection from here yet.',
  },
} as const;

export type MoveToInspectionInput = z.infer<typeof moveToInspectionSchema>;
export type MoveToInspectionResult = z.infer<typeof moveToInspectionResultSchema>;
