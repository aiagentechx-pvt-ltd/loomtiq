import {
  gateCommandErrors,
  gateStopErrors,
  gateStopsQuerySchema,
  holdVehicleSchema,
  turnHeldVehicleAwaySchema,
  turnVehicleAwaySchema,
  type GateStop,
  type GateStopReason,
  type GateStopResult,
  type GateStops,
  type GateStopsQuery,
  type GateVisit,
  type HoldVehicleInput,
  type TurnHeldVehicleAwayInput,
  type TurnVehicleAwayInput,
} from '@loomtiq/contracts';
import { writeRefusal } from '@loomtiq/write/envelope';
import type { GateStopWriteResult } from './gate-api';
import { gateSamplePeople } from './gate-sample';

type Refusal = ReturnType<typeof writeRefusal>;

interface AnsweredCommand {
  payloadKey: string;
  result: GateStopResult;
}

export interface MemoryGateStopsOptions {
  stops: readonly GateStop[];
  reasons: readonly GateStopReason[];
  /** The number of an expected receipt the guard may name, or undefined for an unknown one. */
  receiptNumber: (expectedReceiptId: string) => string | undefined;
  isOnSite: (expectedReceiptId: string) => boolean;
  now: () => Date;
}

/** A failed parse as the server answers it: the first issue, named by its field. */
export function invalidCommand(error: {
  issues: readonly { message: string; path: PropertyKey[] }[];
}): Refusal {
  const issue = error.issues[0];
  return writeRefusal(
    { code: 'WRITE-001', message: issue?.message ?? 'The request is not valid.' },
    issue?.path.join('.'),
  );
}

const commandIdReused = {
  code: 'idempotency_conflict',
  message: 'This command id was used with another payload.',
} as const;

const MILLISECONDS_PER_SECOND = 1000;

function secondsBetween(from: string, to: string): number {
  return Math.max(0, Math.floor((Date.parse(to) - Date.parse(from)) / MILLISECONDS_PER_SECOND));
}

function stopId(seq: number): string {
  return `0199b2a0-7c31-7abc-8def-31${String(seq).padStart(10, '0')}`;
}

function resultOf(commandId: string, stop: GateStop): GateStopResult {
  return {
    commandId,
    gateStopId: stop.id,
    status: stop.status,
    stoppedAt: stop.stoppedAt,
    decidedAt: stop.decision?.decidedAt ?? null,
  };
}

/** The held and turned-away vehicles of the in-memory gate, under the server's rules. */
export class MemoryGateStops {
  private readonly stops: Map<string, GateStop>;
  private readonly answers = new Map<string, AnsweredCommand>();

  constructor(private readonly options: MemoryGateStopsOptions) {
    this.stops = new Map(options.stops.map((stop) => [stop.id, structuredClone(stop)]));
  }

  /** Newest first; the page token is the id of the last stop already read. */
  page(query: GateStopsQuery = {}): GateStops {
    const { pageSize, pageToken, status } = gateStopsQuerySchema.parse(query);
    const found = [...this.stops.values()]
      .filter((stop) => stop.status === status)
      .sort((a, b) => b.stoppedAt.localeCompare(a.stoppedAt) || b.id.localeCompare(a.id));
    const start = pageToken ? found.findIndex((stop) => stop.id === pageToken) + 1 : 0;
    const rows = found.slice(start, start + pageSize);
    const hasMore = start + pageSize < found.length;
    return {
      rows: rows.map((stop) => this.asOfNow(stop)),
      nextPageToken: hasMore ? (rows.at(-1)?.id ?? null) : null,
      total: found.length,
    };
  }

  stop(gateStopId: string): GateStop | null {
    const stop = this.stops.get(gateStopId);
    return stop ? this.asOfNow(stop) : null;
  }

  hold(command: HoldVehicleInput): GateStopWriteResult {
    const parsed = holdVehicleSchema.safeParse(command);
    return parsed.success
      ? this.answerOnce(parsed.data, () => this.addStop(parsed.data, 'held'))
      : invalidCommand(parsed.error);
  }

  turnAway(command: TurnVehicleAwayInput): GateStopWriteResult {
    const parsed = turnVehicleAwaySchema.safeParse(command);
    return parsed.success
      ? this.answerOnce(parsed.data, () => this.addStop(parsed.data, 'turned_away'))
      : invalidCommand(parsed.error);
  }

  turnHeldAway(command: TurnHeldVehicleAwayInput): GateStopWriteResult {
    const parsed = turnHeldVehicleAwaySchema.safeParse(command);
    if (!parsed.success) {
      return invalidCommand(parsed.error);
    }
    const { gateStopId, reasonCode, note } = parsed.data;
    return this.answerOnce(parsed.data, () => {
      const refusal = this.notHeldRefusal(gateStopId) ?? this.reasonRefusal(reasonCode, note);
      return refusal ?? this.decide(gateStopId, 'turned_away', { reasonCode, note: note ?? null });
    });
  }

  /** Why a gate-in may not name these receipts: one of them is on another held vehicle. */
  heldReceiptRefusal(
    expectedReceiptIds: readonly string[],
    namedStopId?: string,
  ): Refusal | undefined {
    const isHeld = [...this.stops.values()].some(
      (stop) =>
        stop.status === 'held' &&
        stop.id !== namedStopId &&
        stop.expectedReceipts.some((receipt) => expectedReceiptIds.includes(receipt.id)),
    );
    return isHeld
      ? writeRefusal(gateStopErrors.expectedReceiptHeld, 'expectedReceiptIds')
      : undefined;
  }

  notHeldRefusal(gateStopId: string): Refusal | undefined {
    const stop = this.stops.get(gateStopId);
    if (!stop) {
      return writeRefusal(gateStopErrors.gateStopNotFound, 'gateStopId');
    }
    return stop.status === 'held'
      ? undefined
      : writeRefusal(gateStopErrors.gateStopNotHeld, 'gateStopId');
  }

  /** Lets a held vehicle in, and gives what its visit shows of the stop. */
  letIn(gateStopId: string, note: string | null): GateVisit['stop'] {
    const { id, reasonCode, stoppedAt, heldSeconds } = this.decide(gateStopId, 'let_in', {
      reasonCode: null,
      note,
    });
    return { id, reasonCode, stoppedAt, heldSeconds };
  }

  private asOfNow(stop: GateStop): GateStop {
    const asOf = this.options.now().toISOString();
    return {
      ...structuredClone(stop),
      heldSeconds: secondsBetween(stop.stoppedAt, stop.decision?.decidedAt ?? asOf),
      asOf,
    };
  }

  /** The same command id and payload get the first answer; a refusal is not kept. */
  private answerOnce(
    command: { commandId: string },
    handle: () => GateStop | Refusal,
  ): GateStopWriteResult {
    const payloadKey = JSON.stringify(command);
    const answered = this.answers.get(command.commandId);
    if (answered) {
      return answered.payloadKey === payloadKey
        ? { ok: true, stop: structuredClone(answered.result) }
        : writeRefusal(commandIdReused);
    }
    const outcome = handle();
    if ('ok' in outcome) {
      return outcome;
    }
    const result = resultOf(command.commandId, outcome);
    this.answers.set(command.commandId, { payloadKey, result });
    return { ok: true, stop: structuredClone(result) };
  }

  private addStop(input: HoldVehicleInput, status: 'held' | 'turned_away'): GateStop | Refusal {
    const refusal =
      this.receiptRefusal(input.expectedReceiptIds) ??
      this.reasonRefusal(input.reasonCode, input.note);
    if (refusal) {
      return refusal;
    }
    const stoppedAt = this.options.now().toISOString();
    const reason = { reasonCode: input.reasonCode, note: input.note ?? null };
    const stop: GateStop = {
      ...reason,
      id: stopId(this.stops.size + 1),
      status,
      vehicleRef: input.vehicleRef,
      driverName: input.driverName,
      expectedReceipts: input.expectedReceiptIds.map((id) => ({
        id,
        number: this.options.receiptNumber(id) ?? null,
      })),
      photoFileIds: input.photoFileIds,
      stoppedBy: gateSamplePeople.guard,
      stoppedAt,
      decision:
        status === 'held'
          ? null
          : { ...reason, decidedBy: gateSamplePeople.guard, decidedAt: stoppedAt },
      heldSeconds: 0,
      asOf: stoppedAt,
    };
    this.stops.set(stop.id, stop);
    return stop;
  }

  private receiptRefusal(expectedReceiptIds: readonly string[]): Refusal | undefined {
    const { receiptNumber, isOnSite } = this.options;
    if (expectedReceiptIds.some((id) => receiptNumber(id) === undefined)) {
      return writeRefusal(gateCommandErrors.expectedReceiptNotFound, 'expectedReceiptIds');
    }
    if (expectedReceiptIds.some(isOnSite)) {
      return writeRefusal(gateCommandErrors.expectedReceiptOnSite, 'expectedReceiptIds');
    }
    return this.heldReceiptRefusal(expectedReceiptIds);
  }

  private reasonRefusal(reasonCode: string, note: string | undefined): Refusal | undefined {
    const reason = this.options.reasons.find((entry) => entry.code === reasonCode);
    if (!reason) {
      return writeRefusal(gateStopErrors.stopReasonUnknown, 'reasonCode');
    }
    return reason.noteRequired && !note
      ? writeRefusal(gateStopErrors.stopNoteRequired, 'note')
      : undefined;
  }

  private decide(
    gateStopId: string,
    status: 'let_in' | 'turned_away',
    reason: { reasonCode: string | null; note: string | null },
  ): GateStop {
    const stop = this.stops.get(gateStopId);
    if (!stop) {
      throw new Error(`The stop ${gateStopId} was not checked before its decision.`);
    }
    const decidedAt = this.options.now().toISOString();
    const decided: GateStop = {
      ...stop,
      status,
      decision: { ...reason, decidedBy: gateSamplePeople.guard, decidedAt },
    };
    this.stops.set(gateStopId, decided);
    return this.asOfNow(decided);
  }
}
