import {
  gateCommandErrors,
  gateVisitSchema,
  onSiteVisitsQuerySchema,
  onSiteVisitsSchema,
  type GateVisit,
  type GateVisitDetails,
  type OnSiteVisits,
  type Quantity,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { heldSeconds } from '../domain/held-seconds';
import { decodeOnSiteCursor, encodeOnSiteCursor } from '../domain/page-cursor';
import { findStopsByIds, type StopSummaryRow } from '../infra/gate-stop-repository';
import {
  countOnSiteVisits,
  findOnSiteVisits,
  findReceiptLinks,
  findVisitById,
  findVisitChecks,
  findVisitPhotos,
  type VisitRow,
} from '../infra/gate-visit-repository';
import { findDoorsOfVisits, type DoorOfVisitRow } from '../infra/visit-door-repository';
import type { BranchClockOf, GatePorts } from './ports';
import { parseReadQuery } from './read-query';
import { receiptRefOf } from './receipt-refs';
import { GateRefusal } from './refusal';

/** Who is reading: reads see the branches of the caller's scope. */
export interface GateReadCaller {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
  readonly ports: GatePorts;
  /** The clock a running time is counted to. The system clock when it is left out. */
  readonly now?: () => Date;
  /** The date and local time at a branch now. Without it no booked slot is late. */
  readonly branchClockOf?: BranchClockOf | undefined;
}

/** A weight is stored as a value and a unit, both or neither. */
function weightOf(value: string | null, unit: string | null): Quantity | null {
  return value === null || unit === null ? null : { value, unit };
}

function detailsOf(visit: VisitRow): Omit<GateVisitDetails, 'checks' | 'photoFileIds'> {
  return {
    driverPhone: visit.driverPhone,
    containerRef: visit.containerRef,
    sealRef: visit.sealRef,
    invoiceRef: visit.invoiceRef,
    deliveryNoteRef: visit.deliveryNoteRef,
    grossWeight: weightOf(visit.grossWeightValue, visit.grossWeightUnit),
    invoiceGrossWeight: weightOf(visit.invoiceGrossWeightValue, visit.invoiceGrossWeightUnit),
  };
}

/** The stops these visits were let in from, by stop id. No query when none of them was held. */
async function stopsOfVisits(
  tx: AppDatabase,
  visits: readonly VisitRow[],
): Promise<ReadonlyMap<string, StopSummaryRow>> {
  const stopIds = visits.flatMap((visit) => visit.gateStopId ?? []);
  const stops = stopIds.length === 0 ? [] : await findStopsByIds(tx, stopIds);
  return new Map(stops.map((stop) => [stop.id, stop]));
}

function visitStopOf(
  visit: VisitRow,
  stops: ReadonlyMap<string, StopSummaryRow>,
): GateVisit['stop'] {
  const stop = visit.gateStopId === null ? undefined : stops.get(visit.gateStopId);
  if (!stop) {
    return null;
  }
  return {
    id: stop.id,
    reasonCode: stop.reasonCode,
    stoppedAt: stop.stoppedAt.toISOString(),
    heldSeconds: heldSeconds(stop.stoppedAt, visit.gateInAt),
  };
}

/** The door the vehicle is on, or the last one it had once it left. */
function dockDoorOf(visitId: string, doors: readonly DoorOfVisitRow[]): GateVisit['dockDoor'] {
  // The current door comes first, then the newest.
  const door = doors.find((given) => given.gateVisitId === visitId);
  if (!door) {
    return null;
  }
  const { dockDoorId, code, name, assignedAt } = door;
  return { id: dockDoorId, code, name, assignedAt: assignedAt.toISOString() };
}

/** Each visit with the numbers of its expected receipts: one query for each child list and one port call for all. */
async function withReceiptNumbers(
  tx: AppDatabase,
  ports: GatePorts,
  visits: readonly VisitRow[],
): Promise<GateVisit[]> {
  if (visits.length === 0) {
    return [];
  }
  const visitIds = visits.map((visit) => visit.id);
  const links = await findReceiptLinks(tx, visitIds);
  const checks = await findVisitChecks(tx, visitIds);
  const photos = await findVisitPhotos(tx, visitIds);
  const stops = await stopsOfVisits(tx, visits);
  const doors = await findDoorsOfVisits(tx, visitIds);
  const receipts = await ports.lookupExpectedReceipts(
    tx,
    links.map((link) => link.expectedReceiptId),
  );
  return visits.map((visit) =>
    gateVisitSchema.parse({
      id: visit.id,
      vehicleRef: visit.vehicleRef,
      driverName: visit.driverName,
      gateInAt: visit.gateInAt.toISOString(),
      gateOutAt: visit.gateOutAt?.toISOString() ?? null,
      recordedBy: { id: visit.recordedById, name: visit.recordedByName },
      details: {
        ...detailsOf(visit),
        checks: checks
          .filter((answer) => answer.gateVisitId === visit.id)
          .map((answer) => ({ key: answer.checkKey, passed: answer.passed })),
        photoFileIds: photos
          .filter((photo) => photo.gateVisitId === visit.id)
          .map((photo) => photo.attachmentId),
      },
      stop: visitStopOf(visit, stops),
      dockDoor: dockDoorOf(visit.id, doors),
      expectedReceipts: links
        .filter((link) => link.gateVisitId === visit.id)
        .map((link) => receiptRefOf(receipts, link.expectedReceiptId)),
    }),
  );
}

/** One page of the visits on site at a branch, newest gate-in first. */
export async function readOnSiteVisits(
  caller: GateReadCaller,
  branchId: string,
  query: unknown,
): Promise<OnSiteVisits> {
  const { pageSize, pageToken } = parseReadQuery(onSiteVisitsQuerySchema, query);
  const after = decodeOnSiteCursor(pageToken);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const found = await findOnSiteVisits(tx, { branchId, after, limit: pageSize + 1 });
    const total = await countOnSiteVisits(tx, branchId);
    const page = found.slice(0, pageSize);
    const last = page[page.length - 1];
    return onSiteVisitsSchema.parse({
      rows: await withReceiptNumbers(tx, caller.ports, page),
      nextPageToken:
        found.length > pageSize && last !== undefined
          ? encodeOnSiteCursor({ gateInAt: last.gateInAt.toISOString(), gateVisitId: last.id })
          : null,
      total,
    });
  });
}

/** The visit by id, whether it is on site or has left. */
export function readGateVisit(caller: GateReadCaller, id: string): Promise<GateVisit> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const visit = await findVisitById(tx, id);
    if (!visit) {
      throw new GateRefusal(gateCommandErrors.gateVisitNotFound, 'gateVisitId', id);
    }
    const [read] = await withReceiptNumbers(tx, caller.ports, [visit]);
    if (!read) {
      throw new Error(`Gate visit ${id} was not read.`);
    }
    return read;
  });
}
