import { createHash, randomBytes } from 'node:crypto';
import { and, asc, desc, eq, isNotNull, isNull, type SQL } from 'drizzle-orm';
import type { IamDatabase } from './db.js';
import { endSessionsOnDevice } from './device-sessions.js';
import { floorDevice, organization } from './schema.js';

/** 128 bits is the least a guess-proof secret needs; 24 bytes is 192 bits. */
export const FLOOR_CREDENTIAL_BYTES = 24;

export type FloorDeviceState = 'active' | 'revoked' | 'all';

export class FloorDeviceError extends Error {
  constructor(
    readonly code: 'organisation-missing',
    message: string,
  ) {
    super(message);
    this.name = 'FloorDeviceError';
  }
}

export interface FloorDevice {
  id: string;
  organizationId: string;
  branchId: string;
  locationLabel: string | null;
  enrolledAt: Date;
  enrolledBy: string;
  revokedAt: Date | null;
  revokedBy: string | null;
  lastSeenAt: Date | null;
  version: number;
}

export interface EnrolDeviceInput {
  organizationId: string;
  branchId: string;
  locationLabel: string | null;
  /** Who enrolled it, for the row's own record. The product audits it separately. */
  enrolledBy: string;
}

export interface RevokeDeviceInput {
  organizationId: string;
  id: string;
  /** The version the caller read. */
  expectedVersion: number;
  revokedBy: string;
}

/**
 * What a revoke did. `revoked`: this call revoked the device. `already-revoked`: another call
 * revoked it first, so the device is returned as that call left it.
 */
export interface RevokeDeviceResult {
  status: 'revoked' | 'already-revoked';
  device: FloorDevice;
}

/** A new credential: base64url text of random bytes. */
export function newFloorCredential(): string {
  return randomBytes(FLOOR_CREDENTIAL_BYTES).toString('base64url');
}

/**
 * SHA-256, not a slow password hash: the credential is a random secret of at least 128 bits, so
 * guessing it is out of reach whatever the hash speed, and the check runs on every floor request.
 */
export function hashFloorCredential(credential: string): string {
  return createHash('sha256').update(credential).digest('hex');
}

/** The row without its credential hash, so no caller can hold it. */
function toDevice(row: typeof floorDevice.$inferSelect): FloorDevice {
  return {
    id: row.id,
    organizationId: row.organizationId,
    branchId: row.branchId,
    locationLabel: row.locationLabel,
    enrolledAt: row.enrolledAt,
    enrolledBy: row.enrolledBy,
    revokedAt: row.revokedAt,
    revokedBy: row.revokedBy,
    lastSeenAt: row.lastSeenAt,
    version: row.version,
  };
}

/** Enrols a device and returns it with its credential. The credential is not stored and is never returned again. */
export async function enrolDevice(
  db: IamDatabase,
  input: EnrolDeviceInput,
): Promise<{ device: FloorDevice; credential: string }> {
  const [owner] = await db
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.id, input.organizationId));
  if (!owner) {
    throw new FloorDeviceError('organisation-missing', 'The organisation was not found.');
  }
  const credential = newFloorCredential();
  const [row] = await db
    .insert(floorDevice)
    .values({
      organizationId: input.organizationId,
      branchId: input.branchId,
      locationLabel: input.locationLabel,
      credentialHash: hashFloorCredential(credential),
      enrolledBy: input.enrolledBy,
      version: 1,
    })
    .returning();
  if (!row) {
    throw new Error('The device was not saved.');
  }
  return { device: toDevice(row), credential };
}

/** The devices of one organisation in a state, newest first. Another organisation's rows are never read. */
export async function listDevices(
  db: IamDatabase,
  organizationId: string,
  state: FloorDeviceState,
): Promise<FloorDevice[]> {
  const filters: Record<FloorDeviceState, SQL | undefined> = {
    active: isNull(floorDevice.revokedAt),
    revoked: isNotNull(floorDevice.revokedAt),
    all: undefined,
  };
  const rows = await db
    .select()
    .from(floorDevice)
    .where(and(eq(floorDevice.organizationId, organizationId), filters[state]))
    .orderBy(desc(floorDevice.enrolledAt), asc(floorDevice.id));
  return rows.map(toDevice);
}

async function readRevoked(
  db: Pick<IamDatabase, 'select'>,
  input: RevokeDeviceInput,
): Promise<FloorDevice | null> {
  const current = await readDevice(db, input.organizationId, input.id);
  return current?.revokedAt ? current : null;
}

export async function readDevice(
  db: Pick<IamDatabase, 'select'>,
  organizationId: string,
  id: string,
): Promise<FloorDevice | null> {
  const [row] = await db
    .select()
    .from(floorDevice)
    .where(and(eq(floorDevice.organizationId, organizationId), eq(floorDevice.id, id)));
  return row ? toDevice(row) : null;
}

/**
 * Revokes one device, or returns `'conflict'` when it is not at `expectedVersion` or does not
 * belong to the organisation. The version check and the write are one statement. The answer says
 * whether this call did the revoke (`revoked`) or the device was already revoked (`already-revoked`,
 * returned as it is, with nothing changed), so the loser of two concurrent revokes can tell. Either
 * way its sessions are ended, in the same transaction as the write: a failure leaves the device
 * active, so a retry works.
 */
export async function revokeDevice(
  db: IamDatabase,
  input: RevokeDeviceInput,
): Promise<RevokeDeviceResult | 'conflict'> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(floorDevice)
      .set({
        revokedAt: new Date(),
        revokedBy: input.revokedBy,
        version: input.expectedVersion + 1,
      })
      .where(
        and(
          eq(floorDevice.organizationId, input.organizationId),
          eq(floorDevice.id, input.id),
          eq(floorDevice.version, input.expectedVersion),
          isNull(floorDevice.revokedAt),
        ),
      )
      .returning();
    const result = await revokeResult(tx, input, row);
    if (result === 'conflict') {
      return result;
    }
    await endSessionsOnDevice(tx, {
      organizationId: input.organizationId,
      deviceId: result.device.id,
    });
    return result;
  });
}

async function revokeResult(
  db: Pick<IamDatabase, 'select'>,
  input: RevokeDeviceInput,
  updated: typeof floorDevice.$inferSelect | undefined,
): Promise<RevokeDeviceResult | 'conflict'> {
  if (updated) {
    return { status: 'revoked', device: toDevice(updated) };
  }
  const earlier = await readRevoked(db, input);
  return earlier ? { status: 'already-revoked', device: earlier } : 'conflict';
}

/**
 * The device that holds the credential, revoked or not, or null for an unknown one. One hash and
 * one read by the unique hash. The sign-in check uses it so an attempt from a revoked device reaches
 * its customer's security log; everything else wants `findDeviceByCredential`.
 */
export async function findDeviceByCredentialIncludingRevoked(
  db: IamDatabase,
  credential: string,
): Promise<FloorDevice | null> {
  const [row] = await db
    .select()
    .from(floorDevice)
    .where(eq(floorDevice.credentialHash, hashFloorCredential(credential)));
  return row ? toDevice(row) : null;
}

/**
 * The active device that holds the credential, or null for an unknown or revoked one. Both do the
 * same work: one hash and one read by the unique hash.
 */
export async function findDeviceByCredential(
  db: IamDatabase,
  credential: string,
): Promise<FloorDevice | null> {
  const device = await findDeviceByCredentialIncludingRevoked(db, credential);
  return device && device.revokedAt === null ? device : null;
}
