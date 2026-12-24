import { asc, eq } from 'drizzle-orm';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import type { CreateConnectionInput, SwitchFlowInput } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, auditEntryProbe, type SeededUser } from '@loomtiq/testing';
import {
  executeCommand,
  WriteError,
  type CommandDefinition,
  type WriteCaller,
} from '@loomtiq/write';
import { createConnectionCommand } from '../../application/connections';
import type { IntegrationReadCaller } from '../../application/read-connections';
import { switchFlowCommand } from '../../application/switch-flow';
import { permissions, type IntegrationAdapter } from '../../index';
import { connection, flow } from '../../infra/schema';
import { branchOf, database, home } from './setup-fixture';
import { testAdapter } from './test-adapter';

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);
const ALL_KEYS = permissions.map(permissionKey);

/** Sees every branch of the first tenant. */
export const administrator = (): SeededUser => home().users.corporate;

export async function callerWith(
  user: SeededUser,
  { granted, db }: { readonly granted: readonly string[]; readonly db: AppDatabase },
): Promise<WriteCaller> {
  const auth = { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
  return {
    db,
    catalogue,
    resolver: database.resolver,
    auth,
    granted: new Set(granted),
    scope: await database.resolver.resolve(auth),
    actor: { type: 'user', id: user.id, label: user.email },
  };
}

/** Runs a command as the administrator unless the test names another user or other permissions. */
export async function run<TInput, TResult>(
  command: CommandDefinition<TInput, TResult>,
  body: unknown,
  {
    user = administrator(),
    granted = ALL_KEYS,
    db = database.app,
  }: { user?: SeededUser; granted?: string[]; db?: AppDatabase } = {},
): Promise<TResult> {
  return (await executeCommand(await callerWith(user, { granted, db }), command, body)).data;
}

export const installed = (...adapters: IntegrationAdapter[]) => ({ adapters });

/** A read as the administrator, through the test adapter, unless the test names others. */
export function reader(
  user: SeededUser = administrator(),
  adapter: IntegrationAdapter = testAdapter(),
): IntegrationReadCaller {
  const codes = new Map(home().branches.map((branch) => [branch.id, branch.code]));
  return {
    db: database.app,
    auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    resolver: database.resolver,
    ports: { ...installed(adapter), branchCodes: () => Promise.resolve(codes) },
  };
}

export const newConnection = (changes: Partial<CreateConnectionInput> = {}) => ({
  commandId: uuidv7(),
  name: 'Connection A',
  adapterKey: 'adapter_a',
  settings: { folder: 'outbound' },
  sandbox: true,
  ...changes,
});

/** Connects the first branch of the first tenant through the test adapter. */
export function connectBranch(
  changes: Partial<CreateConnectionInput> = {},
  branchId: string = branchOf(home()),
) {
  return run(
    createConnectionCommand({ branchId, ports: installed(testAdapter()) }),
    newConnection(changes),
  );
}

export function switchFlow(
  change: Pick<SwitchFlowInput, 'connectionId' | 'flowKey' | 'state'>,
  adapter: IntegrationAdapter = testAdapter(),
) {
  return run(switchFlowCommand({ ports: installed(adapter) }), { commandId: uuidv7(), ...change });
}

const readAs = <T>(read: (tx: AppDatabase) => Promise<T>) =>
  asUser(database, administrator(), read);

export function storedConnection(connectionId: string) {
  return readAs(
    async (tx) => (await tx.select().from(connection).where(eq(connection.id, connectionId)))[0],
  );
}

export function storedFlows(connectionId: string) {
  return readAs((tx) =>
    tx.select().from(flow).where(eq(flow.connectionId, connectionId)).orderBy(asc(flow.flowKey)),
  );
}

/** What the audit rows of one record say each field was and became. */
export function auditedChanges(entityId: string) {
  return readAs((tx) =>
    tx
      .select({
        field: auditEntryProbe.fieldName,
        before: auditEntryProbe.beforeValue,
        after: auditEntryProbe.afterValue,
      })
      .from(auditEntryProbe)
      .where(eq(auditEntryProbe.entityId, entityId)),
  );
}

/** The code and the fields of a refusal. Any other failure fails the test. */
export async function refusalOf(refused: Promise<unknown>) {
  try {
    await refused;
  } catch (error) {
    if (error instanceof WriteError) {
      return error.toBody();
    }
    throw error;
  }
  throw new Error('The command was not refused.');
}
