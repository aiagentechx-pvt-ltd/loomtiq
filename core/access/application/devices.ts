import type { AuditField } from '@loomtiq/audit';
import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import {
  deviceDataSchema,
  deviceQuerySchema,
  enrolDeviceSchema,
  revokeDeviceSchema,
  type DeviceData,
} from '@loomtiq/contracts';
import {
  executeCommand,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
} from '@loomtiq/write';
import {
  enrolCommandBody,
  enrolCommandSchema,
  revokeCommandSchema,
  type EnrolCommandBody,
  type RevokeCommandBody,
} from '../domain/devices';
import { devicesEdit, devicesSave, devicesView } from '../domain/permissions';
import {
  caller,
  guard,
  invalid,
  mapIdentity,
  notFound,
  type AdminDeps,
  type AdminPrincipal,
} from './admin';
import type {
  EnrolledFloorDevice,
  FloorDeviceRecord,
  FloorDirectory,
  RevokeDeviceOutcome,
} from './identity';

const VIEW_DEVICES = permissionKey(devicesView);
const SAVE_DEVICES = permissionKey(devicesSave);
const EDIT_DEVICES = permissionKey(devicesEdit);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The enrolment answer. The credential is null when the command id was used before: it is shown once. */
export type EnrolDeviceResult = DeviceData & { deviceCredential: string | null };

/**
 * The floor devices of the signed-in customer in one state. The organisation is the signed-in
 * tenant: a caller cannot name another one.
 */
export async function listDevices(
  deps: AdminDeps,
  principal: AdminPrincipal,
  query: unknown,
): Promise<{ ['data']: DeviceData[] }> {
  guard(deps, principal, VIEW_DEVICES);
  const floor = requireFloor(deps);
  const parsed = deviceQuerySchema.safeParse(query);
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  try {
    const rows = await floor.listDevices({
      organizationId: principal.auth.tenantId,
      state: parsed.data.state,
    });
    return { ['data']: rows.map(toData) };
  } catch (error) {
    throw mapIdentity(error);
  }
}

/**
 * Enrols a device at a branch the caller's scope reaches. The receipt keeps the device without its
 * credential, so a repeat of the same command returns the same device with a null credential and
 * makes no second device. IAM commits on its own connection, so a device that the transaction did
 * not keep is revoked again.
 */
export async function enrolDevice(
  deps: AdminDeps,
  principal: AdminPrincipal,
  body: unknown,
): Promise<{ ['data']: EnrolDeviceResult }> {
  guard(deps, principal, SAVE_DEVICES);
  const floor = requireFloor(deps);
  const parsed = enrolDeviceSchema.safeParse(body);
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  const made: { device?: EnrolledFloorDevice } = {};
  let stored: DeviceData;
  try {
    stored = (
      await executeCommand(
        caller(deps, principal),
        enrolCommand(floor, principal.loginId, made),
        enrolCommandBody(parsed.data),
      )
    ).data;
  } catch (error) {
    await revokeSurplus(deps, principal, { device: made.device, because: error });
    throw error;
  }
  if (made.device && made.device.id !== stored.id) {
    // Another call with this command id committed first: its device stands, and this one is surplus.
    await revokeSurplus(deps, principal, { device: made.device, because: null });
    return { ['data']: { ...stored, deviceCredential: null } };
  }
  return { ['data']: { ...stored, deviceCredential: made.device?.deviceCredential ?? null } };
}

/** Revokes a device. A stale `version` is `WRITE-003`. */
export async function revokeDevice(
  deps: AdminDeps,
  principal: AdminPrincipal,
  request: { id: string; body: unknown },
): Promise<{ ['data']: DeviceData }> {
  guard(deps, principal, EDIT_DEVICES);
  const floor = requireFloor(deps);
  // An id that is not a UUID names no device.
  if (!UUID.test(request.id)) {
    throw notFound();
  }
  const parsed = revokeDeviceSchema.safeParse(request.body);
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  return executeCommand(caller(deps, principal), revokeCommand(floor, principal.loginId), {
    ...parsed.data,
    deviceId: request.id,
  });
}

/** Without the port no device route works: the same answer as a device that does not exist. */
function requireFloor(deps: AdminDeps): FloorDirectory {
  if (!deps.floor) {
    throw notFound();
  }
  return deps.floor;
}

function enrolCommand(
  floor: FloorDirectory,
  loginId: string,
  made: { device?: EnrolledFloorDevice },
): CommandDefinition<EnrolCommandBody, DeviceData> {
  return {
    module: 'access',
    name: 'enrol-floor-device',
    permission: { kind: 'catalogue', key: SAVE_DEVICES },
    schema: enrolCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: deviceDataSchema,
    handle: async ({ auth, scope, input }) => {
      if (!scope.branchIds.includes(input.deviceBranchId)) {
        throw new AuthError(
          AuthErrorCode.outsideScope,
          `Branch ${input.deviceBranchId} is outside your scope.`,
        );
      }
      try {
        made.device = await floor.enrolDevice({
          organizationId: auth.tenantId,
          branchId: input.deviceBranchId,
          locationLabel: input.locationLabel,
          enrolledBy: loginId,
        });
      } catch (error) {
        throw mapIdentity(error);
      }
      const device = toData(made.device);
      return { result: device, auditedRows: [auditRow('insert', device)] };
    },
  };
}

function revokeCommand(
  floor: FloorDirectory,
  loginId: string,
): CommandDefinition<RevokeCommandBody, DeviceData> {
  return {
    module: 'access',
    name: 'revoke-floor-device',
    permission: { kind: 'catalogue', key: EDIT_DEVICES },
    schema: revokeCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: deviceDataSchema,
    handle: async ({ auth, input }) => {
      let outcome: RevokeDeviceOutcome;
      try {
        // Read the device first: a revoked or changed device is refused here, and the floor port's
        // stale answer covers a revoke that another call wins after this read.
        const held = await floor.listDevices({ organizationId: auth.tenantId, state: 'all' });
        const current = held.find((device) => device.id === input.deviceId);
        if (!current) {
          throw notFound();
        }
        if (current.state === 'revoked' || current.version !== input.version) {
          throw staleVersion(current);
        }
        outcome = await floor.revokeDevice({
          organizationId: auth.tenantId,
          id: input.deviceId,
          expectedVersion: input.version,
          revokedBy: loginId,
        });
      } catch (error) {
        throw error instanceof WriteError ? error : mapIdentity(error);
      }
      if (outcome.status === 'not-found') {
        throw notFound();
      }
      if (outcome.status === 'stale') {
        throw staleVersion(outcome.current);
      }
      // A revoke that this call did is one version newer than the one it named.
      if (outcome.device.version !== input.version + 1) {
        throw staleVersion(outcome.device);
      }
      const device = toData(outcome.device);
      return { result: device, auditedRows: [auditRow('update', device)] };
    },
  };
}

function staleVersion(current: FloorDeviceRecord): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict), {
    conflict: {
      version: current.version,
      changedBy: { type: 'user', displayName: current.updatedBy },
      changedAt: current.updatedAt.toISOString(),
      server: toData(current),
    },
  });
}

/**
 * Revokes a device the transaction did not keep. It never throws, so the caller's own answer stands:
 * a failure is reported, with the error that made the device surplus, for an operator to finish.
 */
async function revokeSurplus(
  deps: AdminDeps,
  principal: AdminPrincipal,
  surplus: { device: EnrolledFloorDevice | undefined; because: unknown },
): Promise<void> {
  const { device, because } = surplus;
  if (!device || !principal.auth || !deps.floor) {
    return;
  }
  let failure: string | null = null;
  try {
    const outcome = await deps.floor.revokeDevice({
      organizationId: principal.auth.tenantId,
      id: device.id,
      expectedVersion: device.version,
      revokedBy: principal.loginId,
    });
    // A stale answer for a device that is revoked now means another call already ended it.
    const ended =
      outcome.status === 'revoked' ||
      (outcome.status === 'stale' && outcome.current.state === 'revoked');
    failure = ended ? null : `IAM answered ${outcome.status}`;
  } catch (error) {
    failure = messageOf(error);
  }
  if (failure !== null) {
    deps.report?.(
      `The enrolment could not be saved${because === null ? '' : ` (${messageOf(because)})`}, and its new device ${device.id} could not be revoked: ${failure}. Revoke it in IAM.`,
    );
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toData(record: FloorDeviceRecord): DeviceData {
  return {
    id: record.id,
    branchId: record.branchId,
    locationLabel: record.locationLabel,
    state: record.state,
    enrolledAt: record.enrolledAt.toISOString(),
    revokedAt: record.revokedAt === null ? null : record.revokedAt.toISOString(),
    lastSeenAt: record.lastSeenAt === null ? null : record.lastSeenAt.toISOString(),
    version: record.version,
  };
}

/** The audit row names the branch, label and state. The credential is never audited. */
function auditRow(action: 'insert' | 'update', device: DeviceData): AuditedRow {
  const fields: AuditField[] =
    action === 'insert'
      ? [
          { field: 'branch_id', after: device.branchId },
          { field: 'location_label', after: device.locationLabel },
          { field: 'state', after: device.state },
        ]
      : [
          { field: 'state', before: 'active', after: device.state },
          { field: 'revoked_at', before: null, after: device.revokedAt },
        ];
  return {
    entity: 'floor_device',
    entityId: device.id,
    action,
    branchId: device.branchId,
    fields,
  };
}
