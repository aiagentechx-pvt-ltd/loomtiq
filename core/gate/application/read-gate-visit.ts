import {
  gateCommandErrors,
  gateVisitSchema,
  onSiteVisitsSchema,
  type GateVisit,
  type OnSiteVisits,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import {
  findOnSiteVisits,
  findReceiptLinks,
  findVisitById,
  type VisitRow,
} from '../infra/gate-visit-repository';
import type { GatePorts } from './ports';
import { GateRefusal } from './refusal';

/** Who is reading: reads see the branches of the caller's scope. */
export interface GateReadCaller {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
  readonly ports: GatePorts;
}

/** Each visit with the numbers of its expected receipts: one links query and one port call for all. */
async function withReceiptNumbers(
  tx: AppDatabase,
  ports: GatePorts,
  visits: readonly VisitRow[],
): Promise<GateVisit[]> {
  if (visits.length === 0) {
    return [];
  }
  const links = await findReceiptLinks(
    tx,
    visits.map((visit) => visit.id),
  );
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
      expectedReceipts: links
        .filter((link) => link.gateVisitId === visit.id)
        .map((link) => {
          const receipt = receipts.get(link.expectedReceiptId);
          if (!receipt?.number) {
            throw new Error(`Expected receipt ${link.expectedReceiptId} has no number to show.`);
          }
          return { id: receipt.id, number: receipt.number };
        }),
    }),
  );
}

export function readOnSiteVisits(caller: GateReadCaller): Promise<OnSiteVisits> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) =>
    onSiteVisitsSchema.parse({
      rows: await withReceiptNumbers(tx, caller.ports, await findOnSiteVisits(tx)),
    }),
  );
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
