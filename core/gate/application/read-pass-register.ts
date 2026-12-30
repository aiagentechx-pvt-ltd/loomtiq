import {
  gatePassRegisterQuerySchema,
  gatePassRegisterSchema,
  type GatePassDirection,
  type GatePassRegister,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { decodePassCursor, encodePassCursor } from '../domain/page-cursor';
import { passWhereabouts } from '../domain/pass-state';
import { findGateArrivals, type GateArrival } from './arrivals';
import type { GatePassPage, GatePorts, OutboundGatePassRecord } from './ports';
import type { GateReadCaller } from './read-gate-visit';
import { parseReadQuery } from './read-query';

interface RegisteredPass extends OutboundGatePassRecord {
  readonly direction: GatePassDirection;
}

/** The id breaks a tie in the same instant, as the sources order their own passes. */
function newestFirst(pass: RegisteredPass, other: RegisteredPass): number {
  const issuedDifference = other.issuedAt.getTime() - pass.issuedAt.getTime();
  if (issuedDifference !== 0) {
    return issuedDifference;
  }
  return pass.gatePassId > other.gatePassId ? -1 : 1;
}

/** Asks each source for a whole page, so the merged page is right however the passes alternate. */
async function mergedPasses(
  tx: AppDatabase,
  ports: GatePorts,
  ask: { direction: GatePassDirection | undefined; page: GatePassPage },
): Promise<RegisteredPass[]> {
  const wantsInbound = ask.direction !== 'outbound';
  const wantsOutbound = ask.direction !== 'inbound';
  const inbound = wantsInbound ? await ports.inboundGatePasses?.(tx, ask.page) : undefined;
  const outbound = wantsOutbound ? await ports.outboundGatePasses?.(tx, ask.page) : undefined;
  return [
    ...(inbound ?? []).map((pass) => ({ ...pass, direction: 'inbound' as const, leftAt: null })),
    ...(outbound ?? []).map((pass) => ({ ...pass, direction: 'outbound' as const })),
  ]
    .sort(newestFirst)
    .slice(0, ask.page.limit);
}

function registerRow(pass: RegisteredPass, visit: GateArrival | undefined) {
  const { state, gateInAt, gateOutAt } = passWhereabouts({ ...pass, visit });
  return {
    gatePassId: pass.gatePassId,
    number: pass.number,
    direction: pass.direction,
    vehicleRef: pass.vehicleRef,
    driverName: pass.driverName,
    sealRef: pass.sealRef,
    partyName: pass.partyName,
    document: pass.document,
    paperRef: pass.paperRef,
    issuedAt: pass.issuedAt.toISOString(),
    state,
    gateInAt: gateInAt?.toISOString() ?? null,
    gateOutAt: gateOutAt?.toISOString() ?? null,
  };
}

/**
 * One page of the gate passes of a branch, inbound and outbound in one order, newest issued first.
 * The `state` is worked out after a page is read, so a page of one state can be short.
 */
export async function readPassRegister(
  caller: GateReadCaller,
  branchId: string,
  query: unknown,
): Promise<GatePassRegister> {
  const { direction, state, search, pageSize, pageToken } = parseReadQuery(
    gatePassRegisterQuerySchema,
    query,
  );
  const cursor = decodePassCursor(pageToken);
  const after = cursor && { ...cursor, issuedAt: new Date(cursor.issuedAt) };
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const found = await mergedPasses(tx, caller.ports, {
      direction,
      page: { branchId, after, search, limit: pageSize + 1 },
    });
    const page = found.slice(0, pageSize);
    const last = page[page.length - 1];
    const arrivals = await findGateArrivals(
      tx,
      page.filter((pass) => pass.direction === 'inbound').map((pass) => pass.document.id),
    );
    const rows = page.map((pass) => registerRow(pass, arrivals.get(pass.document.id)));
    return gatePassRegisterSchema.parse({
      rows: state === undefined ? rows : rows.filter((row) => row.state === state),
      nextPageToken:
        found.length > pageSize && last !== undefined
          ? encodePassCursor({ issuedAt: last.issuedAt.toISOString(), gatePassId: last.gatePassId })
          : null,
    });
  });
}
