import {
  gateStopErrors,
  gateStopSchema,
  gateStopsQuerySchema,
  gateStopsSchema,
  type GateStop,
  type GateStops,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { z } from 'zod';
import { heldSeconds } from '../domain/held-seconds';
import { decodeStopCursor, encodeStopCursor } from '../domain/page-cursor';
import {
  countStops,
  findStopById,
  findStopPhotos,
  findStopReceiptLinks,
  findStops,
  type StopRow,
} from '../infra/gate-stop-repository';
import type { GatePorts } from './ports';
import type { GateReadCaller } from './read-gate-visit';
import { parseReadQuery } from './read-query';
import { GateRefusal } from './refusal';

function decisionOf(stop: StopRow) {
  if (stop.decidedAt === null) {
    return null;
  }
  return {
    decidedBy: { id: stop.decidedById, name: stop.decidedByName },
    decidedAt: stop.decidedAt.toISOString(),
    reasonCode: stop.decisionReasonCode,
    note: stop.decisionNote,
  };
}

/** Each stop with its receipts and photos: one query for each child list and one port call for all. */
async function withReceiptsAndPhotos(
  tx: AppDatabase,
  { ports, asOf }: { ports: GatePorts; asOf: Date },
  stops: readonly StopRow[],
): Promise<GateStop[]> {
  if (stops.length === 0) {
    return [];
  }
  const stopIds = stops.map((stop) => stop.id);
  const links = await findStopReceiptLinks(tx, stopIds);
  const photos = await findStopPhotos(tx, stopIds);
  const receipts = await ports.lookupExpectedReceipts(
    tx,
    links.map((link) => link.expectedReceiptId),
  );
  return stops.map((stop) =>
    gateStopSchema.parse({
      id: stop.id,
      status: stop.status,
      vehicleRef: stop.vehicleRef,
      driverName: stop.driverName,
      expectedReceipts: links
        .filter((link) => link.gateStopId === stop.id)
        .map(({ expectedReceiptId }) => ({
          id: expectedReceiptId,
          number: receipts.get(expectedReceiptId)?.number ?? null,
        })),
      reasonCode: stop.reasonCode,
      note: stop.note,
      photoFileIds: photos
        .filter((photo) => photo.gateStopId === stop.id)
        .map((photo) => photo.attachmentId),
      stoppedBy: { id: stop.stoppedById, name: stop.stoppedByName },
      stoppedAt: stop.stoppedAt.toISOString(),
      decision: decisionOf(stop),
      heldSeconds: heldSeconds(stop.stoppedAt, stop.decidedAt ?? asOf),
      asOf: asOf.toISOString(),
    }),
  );
}

const readContextOf = ({ ports, now }: GateReadCaller) => ({ ports, asOf: now?.() ?? new Date() });

/**
 * One page of the stops of one status at a branch, newest first. Held ones when the query names no
 * status.
 */
export async function readGateStops(
  caller: GateReadCaller,
  branchId: string,
  query: unknown,
): Promise<GateStops> {
  const { pageSize, pageToken, status } = parseReadQuery(gateStopsQuerySchema, query);
  const after = decodeStopCursor(pageToken);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const found = await findStops(tx, { branchId, status, after, limit: pageSize + 1 });
    const total = await countStops(tx, { branchId, status });
    const page = found.slice(0, pageSize);
    const last = page[page.length - 1];
    return gateStopsSchema.parse({
      rows: await withReceiptsAndPhotos(tx, readContextOf(caller), page),
      nextPageToken:
        found.length > pageSize && last !== undefined
          ? encodeStopCursor({ stoppedAt: last.stoppedAt.toISOString(), gateStopId: last.id })
          : null,
      total,
    });
  });
}

/** The stop of this branch by id, whatever its status. */
export async function readGateStop(
  caller: GateReadCaller,
  branchId: string,
  id: string,
): Promise<GateStop> {
  if (!z.uuid().safeParse(id).success) {
    throw new GateRefusal(gateStopErrors.gateStopNotFound, 'gateStopId', id);
  }
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const stop = await findStopById(tx, id);
    const stopsHere = stop?.branchId === branchId ? [stop] : [];
    const [read] = await withReceiptsAndPhotos(tx, readContextOf(caller), stopsHere);
    if (!read) {
      throw new GateRefusal(gateStopErrors.gateStopNotFound, 'gateStopId', id);
    }
    return read;
  });
}
