import { permissionKey, AuthError, AuthErrorCode } from '@loomtiq/auth';
import {
  connectionResultSchema,
  createConnectionSchema,
  editConnectionSchema,
  integrationSetupErrors,
  setConnectionStateSchema,
  type CreateConnectionInput,
  type EditConnectionInput,
  type SetConnectionStateInput,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { ResolvedScope } from '@loomtiq/tenancy';
import { isUniqueViolationOn, type AuditedRow, type CommandDefinition } from '@loomtiq/write';
import type { z } from 'zod';
import { connectionSave } from '../domain/permissions';
import {
  insertConnection,
  insertFlows,
  lockConnection,
  updateConnection,
  type ConnectionRow,
  type ConnectionSetup,
} from '../infra/connection-repository';
import type { IntegrationAdapter } from './adapter-port';
import { connectionAudit, flowAudit } from './connection-audit';
import type { IntegrationPorts } from './ports';
import { IntegrationRefusal } from './refusal';

export type ConnectionResult = z.infer<typeof connectionResultSchema>;
export type ConnectionPorts = Pick<IntegrationPorts, 'adapters'>;

/** Database names of the two rules that a race can break. */
const ONE_CONNECTION_PER_BRANCH = 'connection_tenant_branch_uk';
const ONE_CONNECTION_PER_NAME = 'connection_tenant_name_uk';

/** What every command on a connection shares, switching a flow included. */
export const connectionCommand = {
  module: 'integration',
  permission: { kind: 'catalogue', key: permissionKey(connectionSave) },
  resultSchema: connectionResultSchema,
} as const;

export function assertBranchInScope(scope: ResolvedScope, branchId: string): void {
  if (!scope.branchIds.includes(branchId)) {
    throw new AuthError(AuthErrorCode.outsideScope, `Branch ${branchId} is not in your scope.`);
  }
}

export function installedAdapter(ports: ConnectionPorts, adapterKey: string): IntegrationAdapter {
  const adapter = ports.adapters.find(({ key }) => key === adapterKey);
  if (!adapter) {
    throw new IntegrationRefusal(integrationSetupErrors.adapterUnknown, [
      { field: 'adapterKey', detail: adapterKey },
    ]);
  }
  return adapter;
}

function assertSettingsFit(adapter: IntegrationAdapter, settings: ConnectionSetup['settings']) {
  const problems = adapter.checkSettings(settings);
  if (problems.length > 0) {
    throw new IntegrationRefusal(
      integrationSetupErrors.settingsInvalid,
      problems.map(({ key, message }) => ({ field: `settings.${key}`, detail: message })),
    );
  }
}

/** Two people can save at once, so the unique constraints decide and no check reads first. */
async function refuseTaken<T>(
  taken: { readonly branchId: string; readonly name: string },
  write: () => Promise<T>,
): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isUniqueViolationOn(error, ONE_CONNECTION_PER_BRANCH)) {
      throw new IntegrationRefusal(integrationSetupErrors.branchHasConnection, [
        { field: 'branchId', detail: taken.branchId },
      ]);
    }
    if (isUniqueViolationOn(error, ONE_CONNECTION_PER_NAME)) {
      throw new IntegrationRefusal(integrationSetupErrors.connectionNameTaken, [
        { field: 'name', detail: taken.name },
      ]);
    }
    throw error;
  }
}

export function connectionNotFound(connectionId: string): IntegrationRefusal {
  return new IntegrationRefusal(integrationSetupErrors.connectionNotFound, [
    { field: 'connectionId', detail: connectionId },
  ]);
}

/** Locks the connection, in any branch of the caller's scope. */
export async function lockedConnection(
  tx: AppDatabase,
  connectionId: string,
): Promise<ConnectionRow> {
  const locked = await lockConnection(tx, connectionId);
  if (!locked) {
    throw connectionNotFound(connectionId);
  }
  return locked;
}

/** Locks the connection and refuses it when it is no longer as the caller read it. */
export async function lockedAtVersion(
  tx: AppDatabase,
  { connectionId, version }: { readonly connectionId: string; readonly version: number },
): Promise<ConnectionRow> {
  const locked = await lockedConnection(tx, connectionId);
  if (locked.version !== version) {
    throw new IntegrationRefusal(integrationSetupErrors.connectionChanged, [
      { field: 'version', detail: `opened at ${version}, now ${locked.version}` },
    ]);
  }
  return locked;
}

function setupOf(input: ConnectionSetup): ConnectionSetup {
  return {
    name: input.name,
    settings: input.settings,
    sandbox: input.sandbox,
    retryWaitsMinutes: input.retryWaitsMinutes,
    sendsInParallelMax: input.sendsInParallelMax,
    adapterTimeoutSeconds: input.adapterTimeoutSeconds,
  };
}

/** Connects the session's branch. Every flow the adapter lists starts off, so nothing is sent yet. */
export function createConnectionCommand(options: {
  readonly branchId: string;
  readonly ports: ConnectionPorts;
}): CommandDefinition<CreateConnectionInput, ConnectionResult> {
  const { branchId, ports } = options;
  return {
    ...connectionCommand,
    name: 'create_connection',
    schema: createConnectionSchema,
    commandId: (input) => input.commandId,
    handle: async ({ tx, input, scope, stamp }) => {
      assertBranchInScope(scope, branchId);
      const adapter = installedAdapter(ports, input.adapterKey);
      assertSettingsFit(adapter, input.settings);
      const created = { ...setupOf(input), adapterKey: adapter.key, state: 'active' as const };
      const connectionId = await refuseTaken({ branchId, name: input.name }, () =>
        insertConnection(tx, { ...created, branchId, stamp }),
      );
      const flows = await insertFlows(tx, {
        connection: { id: connectionId, branchId },
        flowKeys: adapter.capabilities.flows,
        state: 'off',
        switchedOnAt: null,
        stamp,
      });
      return {
        result: { commandId: input.commandId, connectionId, version: stamp.version },
        auditedRows: [
          connectionAudit({ id: connectionId, branchId }, { after: created }),
          ...flows.map(({ id, flowKey }): AuditedRow =>
            flowAudit({ id, branchId }, { after: { flowKey, state: 'off', switchedOnAt: null } }),
          ),
        ],
      };
    },
  };
}

/** Changes the form of a connection. The adapter itself never changes. */
export function editConnectionCommand(options: {
  readonly ports: ConnectionPorts;
}): CommandDefinition<EditConnectionInput, ConnectionResult> {
  return {
    ...connectionCommand,
    name: 'edit_connection',
    schema: editConnectionSchema,
    commandId: (input) => input.commandId,
    handle: async ({ tx, input, stamp }) => {
      const { commandId, connectionId, name } = input;
      const locked = await lockedAtVersion(tx, input);
      assertSettingsFit(installedAdapter(options.ports, locked.adapterKey), input.settings);
      const values = setupOf(input);
      const version = await refuseTaken({ branchId: locked.branchId, name }, () =>
        updateConnection(tx, locked, { values, stamp }),
      );
      return {
        result: { commandId, connectionId, version },
        auditedRows: [connectionAudit(locked, { before: setupOf(locked), after: values })],
      };
    },
  };
}

/** Pauses or resumes a connection. Paused stops sending and not queuing (design §11). */
export function setConnectionStateCommand(): CommandDefinition<
  SetConnectionStateInput,
  ConnectionResult
> {
  return {
    ...connectionCommand,
    name: 'set_connection_state',
    schema: setConnectionStateSchema,
    commandId: (input) => input.commandId,
    handle: async ({ tx, input, stamp }) => {
      const { commandId, connectionId, state } = input;
      const locked = await lockedAtVersion(tx, input);
      const version = await updateConnection(tx, locked, { values: { state }, stamp });
      return {
        result: { commandId, connectionId, version },
        auditedRows: [
          connectionAudit(locked, { before: { state: locked.state }, after: { state } }),
        ],
      };
    },
  };
}
