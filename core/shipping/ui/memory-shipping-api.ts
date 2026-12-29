import {
  cancelDispatchSchema,
  createDispatchSchema,
  dispatchErrors,
  recordDispatchGateOutSchema,
  type CancelDispatchInput,
  type CancelDispatchResult,
  type CreateDispatchInput,
  type DispatchGateOutResult,
  type DispatchList,
  type DispatchResult,
  type DispatchSheet,
  type ReadyDispatches,
  type RecordDispatchGateOutInput,
} from '@loomtiq/contracts';
import {
  WriteErrorCode,
  writeErrorMessage,
  writeRefusal,
  type WriteFailureBody,
} from '@loomtiq/write/envelope';
import type { DispatchStatus, ShippingApi, ShippingWriteResult } from './shipping-api';
import { createShippingSample, shippingSampleIds } from './shipping-sample';

interface Stored<Result> {
  payloadKey: string;
  result: Result;
}

const NUMBER_DIGITS = 5;
const SEQUENCE_START = 3;

const idempotencyConflict: WriteFailureBody = {
  code: 'idempotency_conflict',
  message: 'This command id was used with another payload.',
};

function numbered(prefix: string, sequence: number): string {
  return `${prefix}-${String(sequence).padStart(NUMBER_DIGITS, '0')}`;
}

function sampleId(sequence: number): string {
  return `0199b2a0-7c31-7abc-8def-47${String(sequence).padStart(10, '0')}`;
}

/** What the server answers for a command id sent again: the stored result, or a conflict when the body differs. */
function replayOf<Result>(
  stored: Stored<Result> | undefined,
  payloadKey: string,
): Promise<ShippingWriteResult<Result>> | null {
  if (!stored) {
    return null;
  }
  return Promise.resolve(
    stored.payloadKey === payloadKey
      ? { ok: true, result: structuredClone(stored.result) }
      : { ok: false, failure: idempotencyConflict },
  );
}

/** What the server says of a dispatch that is shipped or cancelled; null for a ready one. */
function notReadyRefusal(sheet: DispatchSheet) {
  if (sheet.status === 'shipped') {
    return writeRefusal(dispatchErrors.dispatchAlreadyShipped, 'dispatchId');
  }
  if (sheet.status === 'cancelled') {
    return writeRefusal(dispatchErrors.dispatchCancelled, 'dispatchId');
  }
  return null;
}

function invalidRequest(error: { issues: readonly { message: string }[] }) {
  return writeRefusal({
    code: 'WRITE-001',
    message: error.issues[0]?.message ?? 'The request is not valid.',
  });
}

export interface MemoryShippingApiOptions {
  /** Seed with one ready and one shipped sample dispatch. */
  withSampleDispatches?: boolean;
}

/**
 * In-memory shipping API for the screens: idempotent create, gate-out and cancel, with the server's rules
 * for status changes. A created dispatch keeps no lines: only the server can read stock.
 */
export class MemoryShippingApi implements ShippingApi {
  private readonly sheets = new Map<string, DispatchSheet>();
  private readonly created = new Map<string, Stored<DispatchResult>>();
  private readonly gatedOut = new Map<string, Stored<DispatchGateOutResult>>();
  private readonly cancelled = new Map<string, Stored<CancelDispatchResult>>();
  private sequence = SEQUENCE_START;

  constructor(options: MemoryShippingApiOptions = {}) {
    if (!options.withSampleDispatches) {
      return;
    }
    const { ready, shipped } = createShippingSample();
    this.sheets.set(ready.dispatchId, ready);
    this.sheets.set(shipped.dispatchId, shipped);
  }

  /** Newest first. */
  dispatches(status?: DispatchStatus): Promise<DispatchList> {
    const rows = this.newestFirst()
      .filter((sheet) => status === undefined || sheet.status === status)
      .map((sheet) => ({
        dispatchId: sheet.dispatchId,
        number: sheet.number,
        status: sheet.status,
        version: sheet.version,
        businessDate: sheet.businessDate,
        customerName: sheet.customerName,
        customerReference: sheet.customerReference,
        vehicleRef: sheet.vehicleRef,
        lineCount: sheet.lines.length,
        unitCount: sheet.unitCount,
        shippedAt: sheet.shipped?.at ?? null,
      }));
    return Promise.resolve({ rows });
  }

  dispatch(dispatchId: string): Promise<DispatchSheet | null> {
    const sheet = this.sheets.get(dispatchId);
    return Promise.resolve(sheet ? structuredClone(sheet) : null);
  }

  /** Matches the pass code, the pass number or the dispatch number exactly. */
  lookupDispatch(code: string): Promise<DispatchSheet | null> {
    const wanted = code.trim();
    const sheet = [...this.sheets.values()].find(
      (candidate) =>
        candidate.passCode === wanted.toLowerCase() ||
        candidate.passNumber === wanted ||
        candidate.number === wanted,
    );
    return Promise.resolve(sheet ? structuredClone(sheet) : null);
  }

  readyDispatchesOfStock(stockKeyId: string): Promise<ReadyDispatches['dispatches']> {
    const holding = this.newestFirst()
      .filter((sheet) => sheet.status === 'ready')
      .filter((sheet) => sheet.lines.some((line) => line.stockKeyId === stockKeyId));
    return Promise.resolve(holding.map(({ dispatchId, number }) => ({ dispatchId, number })));
  }

  private newestFirst(): DispatchSheet[] {
    return [...this.sheets.values()].sort(
      (a, b) => b.createdAt.localeCompare(a.createdAt) || b.number.localeCompare(a.number),
    );
  }

  createDispatch(command: CreateDispatchInput): Promise<ShippingWriteResult<DispatchResult>> {
    const parsed = createDispatchSchema.safeParse(command);
    if (!parsed.success) {
      return Promise.resolve(invalidRequest(parsed.error));
    }
    const { commandId, businessDate, ...content } = parsed.data;
    const payloadKey = JSON.stringify(content);
    const replay = this.created.get(commandId);
    if (replay) {
      return Promise.resolve(
        replay.payloadKey === payloadKey
          ? { ok: true, result: structuredClone(replay.result) }
          : { ok: false, failure: idempotencyConflict },
      );
    }
    const sequence = this.sequence++;
    const result: DispatchResult = {
      commandId,
      dispatchId: sampleId(sequence),
      number: numbered('DSP', sequence),
      passNumber: numbered('GP', sequence),
      passCode: `dp-0199b2a0-7c31-4abc-8def-${String(sequence).padStart(12, '0')}`,
    };
    this.sheets.set(result.dispatchId, {
      dispatchId: result.dispatchId,
      number: result.number,
      status: 'ready',
      version: 1,
      branchName: 'Riverside plant',
      businessDate,
      customerName: content.customerName,
      customerReference: content.customerReference,
      destination: content.destination,
      vehicleRef: content.vehicleRef,
      driverName: content.driverName,
      sealRef: content.sealRef,
      deliveryNoteRef: content.deliveryNoteRef,
      passNumber: result.passNumber,
      passCode: result.passCode,
      createdBy: { id: shippingSampleIds.clerk, name: 'Clerk One' },
      createdAt: new Date().toISOString(),
      shipped: null,
      lines: [],
      unitCount: content.lines.filter((line) => line.kind === 'unit').length,
    });
    this.created.set(commandId, { payloadKey, result });
    return Promise.resolve({ ok: true, result: structuredClone(result) });
  }

  gateOut(
    command: RecordDispatchGateOutInput,
  ): Promise<ShippingWriteResult<DispatchGateOutResult>> {
    const parsed = recordDispatchGateOutSchema.safeParse(command);
    if (!parsed.success) {
      return Promise.resolve(invalidRequest(parsed.error));
    }
    const { commandId, dispatchId } = parsed.data;
    const replay = replayOf(this.gatedOut.get(commandId), dispatchId);
    if (replay) {
      return replay;
    }
    const sheet = this.sheets.get(dispatchId);
    if (!sheet) {
      return Promise.resolve(writeRefusal(dispatchErrors.dispatchNotFound, 'dispatchId'));
    }
    const notReady = notReadyRefusal(sheet);
    if (notReady) {
      return Promise.resolve(notReady);
    }
    const shippedAt = new Date().toISOString();
    const movementId = sampleId(this.sequence++);
    this.sheets.set(dispatchId, {
      ...sheet,
      status: 'shipped',
      version: sheet.version + 1,
      shipped: {
        at: shippedAt,
        by: { id: shippingSampleIds.guard, name: 'Guard One' },
        movementIds: [movementId],
      },
    });
    const result: DispatchGateOutResult = {
      commandId,
      dispatchId,
      shipMovementIds: [movementId],
      shippedAt,
    };
    this.gatedOut.set(commandId, { payloadKey: dispatchId, result });
    return Promise.resolve({ ok: true, result: structuredClone(result) });
  }

  /** Like the server: the status is judged before the version, and a retry returns the stored result. */
  cancelDispatch(command: CancelDispatchInput): Promise<ShippingWriteResult<CancelDispatchResult>> {
    const parsed = cancelDispatchSchema.safeParse(command);
    if (!parsed.success) {
      return Promise.resolve(invalidRequest(parsed.error));
    }
    const { commandId, dispatchId, expectedVersion, reason } = parsed.data;
    const payloadKey = JSON.stringify({ dispatchId, expectedVersion, reason });
    const replay = replayOf(this.cancelled.get(commandId), payloadKey);
    if (replay) {
      return replay;
    }
    const sheet = this.sheets.get(dispatchId);
    if (!sheet) {
      return Promise.resolve(writeRefusal(dispatchErrors.dispatchNotFound, 'dispatchId'));
    }
    const notReady = notReadyRefusal(sheet);
    if (notReady) {
      return Promise.resolve(notReady);
    }
    if (sheet.version !== expectedVersion) {
      return Promise.resolve({
        ok: false,
        failure: {
          code: WriteErrorCode.conflict,
          message: writeErrorMessage(WriteErrorCode.conflict),
        },
      });
    }
    const result: CancelDispatchResult = { commandId, dispatchId, version: sheet.version + 1 };
    this.sheets.set(dispatchId, { ...sheet, status: 'cancelled', version: result.version });
    this.cancelled.set(commandId, { payloadKey, result });
    return Promise.resolve({ ok: true, result: structuredClone(result) });
  }
}
