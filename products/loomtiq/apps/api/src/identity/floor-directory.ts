import { ServiceUnavailableException } from '@nestjs/common';
import {
  BadgeError,
  enrolDevice,
  FloorDeviceError,
  HashPoolBusyError,
  issueBadge,
  issuePin,
  listDevices,
  PinError,
  PolicyError,
  readBadge,
  readDevice,
  readPinState,
  revokeBadge,
  revokeDevice,
  revokeUser,
  type EnrolDeviceInput,
  type FloorDevice,
  type FloorDeviceState,
  type Iam,
  type IssueBadgeInput,
  type IssuePinInput,
  type RevokeBadgeInput,
  type RevokeDeviceInput,
} from '@loomtiq/iam';
import {
  IdentityDirectoryError,
  type FloorDeviceRecord,
  type FloorDirectory,
} from '@loomtiq/access';

/** The IAM calls the floor directory makes, already bound to one IAM. A test passes fakes. */
export function iamFloorOperations(iam: Iam) {
  return {
    enrolDevice: (input: EnrolDeviceInput) => enrolDevice(iam.db, input),
    listDevices: (input: { organizationId: string; state: FloorDeviceState }) =>
      listDevices(iam.db, input.organizationId, input.state),
    readDevice: (input: { organizationId: string; id: string }) =>
      readDevice(iam.db, input.organizationId, input.id),
    revokeDevice: (input: RevokeDeviceInput) => revokeDevice(iam.db, input),
    readBadge: (input: { organizationId: string; userId: string }) => readBadge(iam.db, input),
    issueBadge: (input: IssueBadgeInput) => issueBadge(iam.db, input),
    revokeBadge: (input: RevokeBadgeInput) => revokeBadge(iam.db, input),
    issuePin: (input: IssuePinInput) => issuePin(iam.db, input),
    readPinState: (input: { organizationId: string; userId: string }) =>
      readPinState(iam.db, input),
    endSessions: (userId: string) => revokeUser(iam.auth, userId),
  };
}

export type FloorOperations = ReturnType<typeof iamFloorOperations>;

/** Runs one IAM call and turns its refusals into the ones the access routes know. */
async function translated<Result>(call: () => Promise<Result>): Promise<Result> {
  try {
    return await call();
  } catch (error) {
    throw asFloorError(error);
  }
}

/** The `FloorDirectory` the access routes use, over IAM. IAM errors become the refusals notices use. */
export function createFloorDirectory(operations: FloorOperations): FloorDirectory {
  return {
    enrolDevice: (input) =>
      translated(async () => {
        const enrolled = await operations.enrolDevice(input);
        return { ...deviceRecord(enrolled.device), deviceCredential: enrolled.credential };
      }),
    listDevices: (input) =>
      translated(async () => (await operations.listDevices(input)).map(deviceRecord)),
    revokeDevice: (input) =>
      translated(async () => {
        const revoked = await operations.revokeDevice(input);
        if (revoked !== 'conflict' && revoked.status === 'revoked') {
          return { status: 'revoked', device: deviceRecord(revoked.device) };
        }
        // Another call revoked it first: the loser of a race is stale, not a second success.
        if (revoked !== 'conflict') {
          return { status: 'stale', current: deviceRecord(revoked.device) };
        }
        // IAM answers a stale version and a missing device alike, so read to tell them apart.
        const current = await operations.readDevice(input);
        return current
          ? { status: 'stale', current: deviceRecord(current) }
          : { status: 'not-found' };
      }),
    readBadge: (input) => translated(() => operations.readBadge(input)),
    issueBadge: (input) => translated(() => operations.issueBadge(input)),
    revokeBadge: (input) => translated(() => operations.revokeBadge(input)),
    issuePin: (input) =>
      translated(async () => {
        const issued = await operations.issuePin(input);
        await endSessionsAfterPin(operations, input.userId);
        return issued;
      }),
    readPinState: (input) => translated(() => operations.readPinState(input)),
  };
}

/**
 * IAM does not end sessions when it issues a PIN: a temporary PIN takes over from them. They end
 * twice, as IAM does for a temporary password: a sign-in with the old credential between the
 * first end and the commit stores a session the first call never saw.
 */
async function endSessionsAfterPin(operations: FloorOperations, userId: string): Promise<void> {
  try {
    await operations.endSessions(userId);
    await operations.endSessions(userId);
  } catch (error) {
    throw new Error(
      `A temporary PIN was issued for person ${userId}, but their sessions could not be ended. Issue a new PIN.`,
      { cause: error },
    );
  }
}

/** IAM keeps no update time or editor on a device: its last change is the enrolment or the revoke. */
function deviceRecord(device: FloorDevice): FloorDeviceRecord {
  return {
    id: device.id,
    branchId: device.branchId,
    locationLabel: device.locationLabel,
    state: device.revokedAt ? 'revoked' : 'active',
    enrolledAt: device.enrolledAt,
    revokedAt: device.revokedAt,
    lastSeenAt: device.lastSeenAt,
    version: device.version,
    updatedAt: device.revokedAt ?? device.enrolledAt,
    updatedBy: device.revokedBy ?? device.enrolledBy,
  };
}

function asFloorError(error: unknown): unknown {
  if (error instanceof HashPoolBusyError) {
    return new ServiceUnavailableException(error.message);
  }
  if (
    (error instanceof FloorDeviceError || error instanceof PolicyError) &&
    error.code === 'organisation-missing'
  ) {
    return new IdentityDirectoryError('organizationId', error.message);
  }
  if (
    (error instanceof BadgeError || error instanceof PinError) &&
    error.code === 'person-missing'
  ) {
    return new IdentityDirectoryError('user', error.message);
  }
  return error;
}
