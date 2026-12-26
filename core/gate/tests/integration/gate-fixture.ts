import { eq } from 'drizzle-orm';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { gateVisitDetailsSchema, type GateVisitDetails } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  auditEntryProbe,
  useTestDatabase,
  type SeededBranch,
  type SeededTenant,
  type SeededUser,
} from '@loomtiq/testing';
import { withScopedTransaction, type VerifiedAuthContext } from '@loomtiq/tenancy';
import type { WriteCaller } from '@loomtiq/write';
import { permissions, type ExpectedReceiptRecord, type GateCommandOptions } from '../../index';
import { insertDockDoor } from '../../infra/dock-door-repository';
import { insertDockSlot } from '../../infra/dock-slot-repository';
import { insertGateStop, type NewGateStop } from '../../infra/gate-stop-repository';
import { insertGateVisit } from '../../infra/gate-visit-repository';
import { gateVisit, gateVisitExpectedReceipt } from '../../infra/schema';

export const database = useTestDatabase();

export const catalogue = new PermissionCatalogue();
catalogue.register(permissions);
export const ALL_KEYS = permissions.map(permissionKey);

export interface Home {
  tenant: SeededTenant;
  branch: SeededBranch;
  otherBranch: SeededBranch;
  user: SeededUser;
}

export function home(): Home {
  const tenant = database.fixture.tenants[0];
  const [branch, otherBranch] = tenant?.branches ?? [];
  if (!tenant || !branch || !otherBranch) {
    throw new Error('the fixture needs a tenant with two branches');
  }
  return { tenant, branch, otherBranch, user: tenant.users.corporate };
}

/** The verified auth context the write path and scoped reads share for a seeded user. */
function verifiedAuth(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

export async function callerWith(
  user: SeededUser,
  granted: readonly string[] = ALL_KEYS,
): Promise<WriteCaller> {
  const auth = verifiedAuth(user);
  return {
    db: database.app,
    catalogue,
    resolver: database.resolver,
    auth,
    granted: new Set(granted),
    scope: await database.resolver.resolve(auth),
    actor: { type: 'user', id: user.id, label: user.email },
  };
}

/** The expected receipts another module would own, each with a status and a branch. */
export class ExpectedReceipts {
  private readonly records = new Map<string, ExpectedReceiptRecord>();
  private count = 0;

  add(status: string, branchId: string = home().branch.id): string {
    const id = uuidv7();
    this.count += 1;
    this.records.set(id, { id, number: `ER-${this.count}`, status, branchId });
    return id;
  }

  /** The receipt is voided after its vehicle came in, as a replacement does. */
  void(id: string): void {
    const record = this.records.get(id);
    if (!record) {
      throw new Error(`The expected receipt ${id} was not added.`);
    }
    this.records.set(id, { ...record, status: 'voided' });
  }

  lookup = (
    _tx: AppDatabase,
    ids: readonly string[],
  ): Promise<Map<string, ExpectedReceiptRecord>> => {
    const found = new Map<string, ExpectedReceiptRecord>();
    for (const id of ids) {
      const record = this.records.get(id);
      if (record) {
        found.set(id, record);
      }
    }
    return Promise.resolve(found);
  };
}

export function optionsFor(receipts: ExpectedReceipts): GateCommandOptions {
  return { branchId: home().branch.id, ports: { lookupExpectedReceipts: receipts.lookup } };
}

export function readAs<T>(user: SeededUser, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withScopedTransaction(database.app, verifiedAuth(user), database.resolver, run);
}

/** The vehicle of a stored visit when the test names none. */
export const VEHICLE_REF = 'TRK-4471';

/** What a visit recorded without any detail holds. */
const noDetails = gateVisitDetailsSchema.parse({});

export interface StoredVisit {
  branchId: string;
  expectedReceiptIds: readonly string[];
  gateInAt: Date;
  details?: GateVisitDetails;
  vehicleRef?: string;
  gateStopId?: string;
}

/** A visit the way gate-in would store it, at a branch and an instant the test chooses. */
export function insertVisitIn(
  tx: AppDatabase,
  user: SeededUser,
  visit: StoredVisit,
): Promise<string> {
  return insertGateVisit(tx, {
    branchId: visit.branchId,
    vehicleRef: visit.vehicleRef ?? VEHICLE_REF,
    driverName: 'Ravi',
    details: visit.details ?? noDetails,
    expectedReceiptIds: visit.expectedReceiptIds,
    gateStopId: visit.gateStopId ?? null,
    recordedBy: { id: user.id, name: user.email },
    stamp: { tenantId: user.tenantId, actorId: user.id, at: visit.gateInAt, version: 1 },
  });
}

export function storeVisit(user: SeededUser, visit: StoredVisit): Promise<string> {
  return asUser(database, user, (tx) => insertVisitIn(tx, user, visit));
}

export interface StoredStop {
  branchId: string;
  stoppedAt: Date;
  expectedReceiptIds?: readonly string[];
  photoFileIds?: readonly string[];
  status?: NewGateStop['status'];
}

/** A stop the way a hold would store it, at a branch and an instant the test chooses. */
export function insertStopIn(tx: AppDatabase, user: SeededUser, stop: StoredStop): Promise<string> {
  return insertGateStop(tx, {
    branchId: stop.branchId,
    vehicleRef: VEHICLE_REF,
    driverName: 'Ravi',
    status: stop.status ?? 'held',
    reasonCode: 'papers_missing',
    note: null,
    expectedReceiptIds: stop.expectedReceiptIds ?? [],
    photoFileIds: stop.photoFileIds ?? [],
    stoppedBy: { id: user.id, name: user.email },
    stamp: { tenantId: user.tenantId, actorId: user.id, at: stop.stoppedAt, version: 1 },
  });
}

export function storeStop(user: SeededUser, stop: StoredStop): Promise<string> {
  return asUser(database, user, (tx) => insertStopIn(tx, user, stop));
}

/** An active dock door named after its code, at a branch the test chooses. */
export function insertDoorIn(
  tx: AppDatabase,
  user: SeededUser,
  door: { branchId: string; code: string },
): Promise<string> {
  return insertDockDoor(tx, {
    branchId: door.branchId,
    values: { code: door.code, name: door.code, status: 'active' },
    stamp: { tenantId: user.tenantId, actorId: user.id, at: new Date(), version: 1 },
  });
}

export function storeDoor(code: string, branchId: string = home().branch.id): Promise<string> {
  const { user } = home();
  return asUser(database, user, (tx) => insertDoorIn(tx, user, { branchId, code }));
}

export interface StoredSlot {
  branchId: string;
  dockDoorId: string;
  expectedReceiptIds: readonly string[];
  slotDate?: string;
  startTime?: string;
  endTime?: string;
}

/** A booked slot the way a booking would store it: 09:00 to 10:00 on the test's day unless it says so. */
export function insertSlotIn(tx: AppDatabase, user: SeededUser, slot: StoredSlot): Promise<string> {
  return insertDockSlot(tx, {
    branchId: slot.branchId,
    window: {
      dockDoorId: slot.dockDoorId,
      slotDate: slot.slotDate ?? '2026-12-07',
      startTime: slot.startTime ?? '09:00',
      endTime: slot.endTime ?? '10:00',
    },
    expectedReceiptIds: slot.expectedReceiptIds,
    bookedBy: { id: user.id, name: user.email },
    stamp: { tenantId: user.tenantId, actorId: user.id, at: new Date(), version: 1 },
  });
}

/** The vehicle leaves: the visit gets a gate-out and its receipts are no longer on site. */
export function storeGateOut(
  user: SeededUser,
  gateVisitId: string,
  gateOutAt: Date,
): Promise<void> {
  return asUser(database, user, async (tx) => {
    await tx.update(gateVisit).set({ gateOutAt }).where(eq(gateVisit.id, gateVisitId));
    await tx
      .update(gateVisitExpectedReceipt)
      .set({ onSite: false })
      .where(eq(gateVisitExpectedReceipt.gateVisitId, gateVisitId));
  });
}

/** What the audit rows of one record say each field became. */
export function auditedValues(user: SeededUser, entityId: string) {
  return readAs(user, async (tx) => {
    const rows = await tx
      .select()
      .from(auditEntryProbe)
      .where(eq(auditEntryProbe.entityId, entityId));
    return new Map(rows.map((row) => [row.fieldName, row.afterValue]));
  });
}
