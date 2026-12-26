import {
  gateCommandErrors,
  onSiteVisitsQuerySchema,
  recordGateInSchema,
  recordGateOutSchema,
  type GateVisit,
  type GateVisitResult,
  type OnSiteVisits,
  type OnSiteVisitsQuery,
  type Quantity,
  type RecordGateInInput,
  type RecordGateOutInput,
} from '@loomtiq/contracts';
import { fixedDecimal } from '@loomtiq/decimal';
import { writeRefusal } from '@loomtiq/write/envelope';
import type { ExpectedReceiptChoice, GateApi, GateWriteResult } from './gate-api';
import { createGateSample, gateSamplePeople } from './gate-sample';

type StoredIn = { payloadKey: string; result: GateVisitResult };
type StoredOut = { payloadKey: string; result: GateVisitResult };

interface GateState {
  visits: Map<string, GateVisit>;
  gateIns: Map<string, StoredIn>;
  gateOuts: Map<string, StoredOut>;
  seq: number;
  choices: Map<string, ExpectedReceiptChoice>;
}

function nextVisitId(seq: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(30).padStart(2, '0')}${String(seq).padStart(10, '0')}`;
}

const WEIGHT_PRECISION = 20;
const WEIGHT_SCALE = 6;

/** A weight the way the server stores it: numeric(20, 6), so "14820" reads back as "14820.000000". */
function storedWeight(weight: Quantity | null): Quantity | null {
  if (weight === null) return null;
  return {
    value: fixedDecimal(weight.value, WEIGHT_PRECISION, WEIGHT_SCALE, 'Gate weight'),
    unit: weight.unit,
  };
}

function storedDetails(details: RecordGateInInput['details']): RecordGateInInput['details'] {
  return {
    ...details,
    grossWeight: storedWeight(details.grossWeight),
    invoiceGrossWeight: storedWeight(details.invoiceGrossWeight),
  };
}

function payloadKeyOf(command: RecordGateInInput): string {
  return JSON.stringify({
    vehicleRef: command.vehicleRef,
    driverName: command.driverName,
    expectedReceiptIds: command.expectedReceiptIds,
    details: command.details,
  });
}

export interface MemoryGateApiOptions {
  /** Seed with the sample on-site visit. */
  withSampleVisit?: boolean;
  choices?: readonly ExpectedReceiptChoice[];
}

/** In-memory gate API for the screen: idempotent gate-in and gate-out. */
export class MemoryGateApi implements GateApi {
  private readonly state: GateState;

  constructor(options: MemoryGateApiOptions = {}, state?: GateState) {
    if (state) {
      this.state = state;
      return;
    }
    const sample = createGateSample();
    const choices = new Map(
      (options.choices ?? [sample.choice]).map((choice) => [choice.expectedReceiptId, choice]),
    );
    const visits = new Map<string, GateVisit>();
    if (options.withSampleVisit) {
      visits.set(sample.visit.id, structuredClone(sample.visit));
    }
    this.state = {
      visits,
      gateIns: new Map(),
      gateOuts: new Map(),
      seq: 1,
      choices,
    };
  }

  /** Newest gate-in first; the page token is the id of the last visit already read. */
  onSite(query: OnSiteVisitsQuery = {}): Promise<OnSiteVisits> {
    const { pageSize, pageToken } = onSiteVisitsQuerySchema.parse(query);
    const onSite = [...this.state.visits.values()]
      .filter((visit) => visit.gateOutAt === null)
      .sort((a, b) => b.gateInAt.localeCompare(a.gateInAt) || b.id.localeCompare(a.id));
    const tokenAt = onSite.findIndex((visit) => visit.id === pageToken);
    if (pageToken !== undefined && tokenAt === -1) {
      return Promise.resolve({ rows: [], nextPageToken: null, total: onSite.length });
    }
    const start = pageToken === undefined ? 0 : tokenAt + 1;
    const page = onSite.slice(start, start + pageSize);
    const last = page[page.length - 1];
    const hasMore = start + pageSize < onSite.length;
    return Promise.resolve({
      rows: page.map((visit) => structuredClone(visit)),
      nextPageToken: hasMore && last ? last.id : null,
      total: onSite.length,
    });
  }

  visit(gateVisitId: string): Promise<GateVisit | null> {
    const row = this.state.visits.get(gateVisitId);
    return Promise.resolve(row ? structuredClone(row) : null);
  }

  async recordGateIn(command: RecordGateInInput): Promise<GateWriteResult> {
    const parsed = recordGateInSchema.safeParse(command);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return writeRefusal(
        { code: 'WRITE-001', message: issue?.message ?? 'The request is not valid.' },
        issue?.path.join('.'),
      );
    }
    const input = parsed.data;
    const replay = this.state.gateIns.get(input.commandId);
    const key = payloadKeyOf(input);
    if (replay) {
      return replay.payloadKey === key
        ? { ok: true, visit: structuredClone(replay.result) }
        : writeRefusal({
            code: 'idempotency_conflict',
            message: 'This command id was used with another payload.',
          });
    }
    for (const id of input.expectedReceiptIds) {
      if (!this.state.choices.has(id)) {
        return writeRefusal(gateCommandErrors.expectedReceiptNotFound, 'expectedReceiptIds');
      }
      for (const visit of this.state.visits.values()) {
        if (visit.gateOutAt !== null) continue;
        if (visit.expectedReceipts.some((receipt) => receipt.id === id)) {
          return writeRefusal(gateCommandErrors.expectedReceiptOnSite, 'expectedReceiptIds');
        }
      }
    }
    const gateInAt = new Date().toISOString();
    const gateVisitId = nextVisitId(this.state.seq++);
    const visit: GateVisit = {
      id: gateVisitId,
      vehicleRef: input.vehicleRef,
      driverName: input.driverName,
      gateInAt,
      gateOutAt: null,
      recordedBy: gateSamplePeople.guard,
      details: storedDetails(input.details),
      expectedReceipts: input.expectedReceiptIds.map((id) => {
        const choice = this.state.choices.get(id);
        return { id, number: choice?.expectedReceiptNumber ?? id };
      }),
      stop: null,
      dockDoor: null,
    };
    const result: GateVisitResult = {
      commandId: input.commandId,
      gateVisitId,
      gateInAt,
      gateOutAt: null,
    };
    this.state.visits.set(gateVisitId, visit);
    this.state.gateIns.set(input.commandId, { payloadKey: key, result });
    return { ok: true, visit: structuredClone(result) };
  }

  async recordGateOut(command: RecordGateOutInput): Promise<GateWriteResult> {
    const parsed = recordGateOutSchema.safeParse(command);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return writeRefusal(
        { code: 'WRITE-001', message: issue?.message ?? 'The request is not valid.' },
        issue?.path.join('.'),
      );
    }
    const input = parsed.data;
    const replay = this.state.gateOuts.get(input.commandId);
    const key = input.gateVisitId;
    if (replay) {
      return replay.payloadKey === key
        ? { ok: true, visit: structuredClone(replay.result) }
        : writeRefusal({
            code: 'idempotency_conflict',
            message: 'This command id was used with another payload.',
          });
    }
    const visit = this.state.visits.get(input.gateVisitId);
    if (!visit) {
      return writeRefusal(gateCommandErrors.gateVisitNotFound, 'gateVisitId');
    }
    if (visit.gateOutAt !== null) {
      return writeRefusal(gateCommandErrors.gateVisitAlreadyOut, 'gateVisitId');
    }
    const gateOutAt = new Date().toISOString();
    const updated: GateVisit = { ...visit, gateOutAt };
    this.state.visits.set(visit.id, updated);
    const result: GateVisitResult = {
      commandId: input.commandId,
      gateVisitId: visit.id,
      gateInAt: visit.gateInAt,
      gateOutAt,
    };
    this.state.gateOuts.set(input.commandId, { payloadKey: key, result });
    return { ok: true, visit: structuredClone(result) };
  }
}
