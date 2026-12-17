import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import {
  registerPushDeviceCommand,
  registerPushDeviceResultSchema,
  unregisterPushDeviceCommand,
  unregisterPushDeviceResultSchema,
  type RegisterPushDeviceCommand,
  type RegisterPushDeviceResult,
  type UnregisterPushDeviceCommand,
  type UnregisterPushDeviceResult,
} from '@loomtiq/contracts';
import {
  executeCommand,
  type AuditedRow,
  type CommandDefinition,
  type WriteCaller,
} from '@loomtiq/write';
import {
  deletePushDevice,
  savePushDevice,
  type PushDeviceBefore,
} from '../infra/push-device-repository';
import type { AdminDeps, AdminPrincipal } from './admin';

export type PushDeviceDeps = Pick<AdminDeps, 'db' | 'catalogue' | 'resolver'>;

/**
 * `POST /v1/access/push-devices`: the signed-in person registers the token of the device they use.
 * The person is the session's user, never the body's. The same install id again replaces the
 * stored token, and moves the device to this person if another one held it.
 */
export async function registerPushDevice(
  deps: PushDeviceDeps,
  principal: AdminPrincipal,
  body: unknown,
): Promise<RegisterPushDeviceResult> {
  const written = await executeCommand(writeCaller(deps, principal), registerCommand(), body);
  return written.data;
}

/** `POST /v1/access/push-devices/unregister`: sign-out removes the token of this person's device. */
export async function unregisterPushDevice(
  deps: PushDeviceDeps,
  principal: AdminPrincipal,
  body: unknown,
): Promise<UnregisterPushDeviceResult> {
  const written = await executeCommand(writeCaller(deps, principal), unregisterCommand(), body);
  return written.data;
}

function registerCommand(): CommandDefinition<RegisterPushDeviceCommand, RegisterPushDeviceResult> {
  return {
    module: 'access',
    name: 'register-push-device',
    permission: { kind: 'authenticated' },
    schema: registerPushDeviceCommand,
    commandId: (input) => input.commandId,
    resultSchema: registerPushDeviceResultSchema,
    handle: async ({ tx, auth, input, stamp }) => {
      const saved = await savePushDevice(tx, {
        userId: auth.userId,
        deviceInstallId: input.deviceInstallId,
        platform: input.platform,
        token: input.token,
        appVersion: input.appVersion,
        stamp,
      });
      return {
        result: { commandId: input.commandId, deviceInstallId: input.deviceInstallId },
        auditedRows: [savedAuditRow(saved.id, saved.before, { ...input, userId: auth.userId })],
      };
    },
  };
}

function unregisterCommand(): CommandDefinition<
  UnregisterPushDeviceCommand,
  UnregisterPushDeviceResult
> {
  return {
    module: 'access',
    name: 'unregister-push-device',
    permission: { kind: 'authenticated' },
    schema: unregisterPushDeviceCommand,
    commandId: (input) => input.commandId,
    resultSchema: unregisterPushDeviceResultSchema,
    handle: async ({ tx, auth, input }) => {
      const removed = await deletePushDevice(tx, {
        userId: auth.userId,
        deviceInstallId: input.deviceInstallId,
      });
      return {
        result: {
          commandId: input.commandId,
          deviceInstallId: input.deviceInstallId,
          removed: removed !== null,
        },
        // A command must audit one row, also when this person's token was already gone.
        auditedRows: [
          {
            entity: 'push_device',
            entityId: removed?.id ?? input.deviceInstallId,
            action: 'delete',
            branchId: null,
            fields: [
              { field: 'device_install_id', after: input.deviceInstallId },
              { field: 'removed', after: removed !== null },
            ],
          },
        ],
      };
    },
  };
}

/** Audit names the person, device and app version. The token is a credential and is never audited. */
function savedAuditRow(
  id: string,
  before: PushDeviceBefore | null,
  after: { userId: string; deviceInstallId: string; platform: string; appVersion: string },
): AuditedRow {
  return {
    entity: 'push_device',
    entityId: id,
    action: before ? 'update' : 'insert',
    branchId: null,
    fields: [
      { field: 'device_install_id', after: after.deviceInstallId },
      { field: 'user_id', ...(before ? { before: before.userId } : {}), after: after.userId },
      { field: 'platform', ...(before ? { before: before.platform } : {}), after: after.platform },
      {
        field: 'app_version',
        ...(before ? { before: before.appVersion } : {}),
        after: after.appVersion,
      },
    ],
  };
}

function writeCaller(deps: PushDeviceDeps, principal: AdminPrincipal): WriteCaller {
  if (!principal.auth || !principal.scope) {
    throw new AuthError(AuthErrorCode.missingPermission, 'Sign in to register a push device.');
  }
  return {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    auth: principal.auth,
    granted: principal.permissions,
    scope: principal.scope,
    actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
  };
}
