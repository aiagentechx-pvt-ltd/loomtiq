import { pgSchema, uuid } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import { z } from 'zod';
import { PermissionCatalogue } from '@loomtiq/auth';
import { createDatabase, uuidv7, type AppDatabase } from '@loomtiq/db';
import { useTestDatabase, type SeededUser } from '@loomtiq/testing';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { findReceipt } from '../../infra/receipt-repository';
import { commandReceipt } from '../../infra/schema';
import {
  type CommandDefinition,
  type WriteCaller,
} from '../../src';

/** Read-only probe of audit rows written by executeCommand (one row per field). */
export const auditProbe = pgSchema('audit').table('audit_entry', {
  id: uuid('id').primaryKey().notNull(),
  changeSetId: uuid('change_set_id').notNull(),
});

export const database = useTestDatabase();
export const FIXTURE_KEY = 'write.fixture.edit';
export const OUTER_KEY = 'write.outer.edit';
export const INNER_KEY = 'write.inner.edit';

const catalogue = new PermissionCatalogue();
catalogue.register([
  { module: 'write', menu: 'fixture', action: 'edit', label: 'Run fixture' },
  { module: 'write', menu: 'outer', action: 'edit', label: 'Run outer' },
  { module: 'write', menu: 'inner', action: 'edit', label: 'Run inner' },
]);

const fixtureSchema = z.object({
  commandId: z.uuid(),
  quantity: z.string(),
  note: z.string().default(''),
  lines: z.array(z.object({ code: z.string() })).min(1),
});
export type FixtureInput = z.infer<typeof fixtureSchema>;
export const resultSchema = z.object({ documentId: z.string().uuid(), quantity: z.string() });
export type FixtureResult = z.infer<typeof resultSchema>;
export type TrackedFixture = CommandDefinition<FixtureInput, FixtureResult> & {
  readonly calls: () => number;
};

export function corporateUser(index: 0 | 1): SeededUser {
  const tenant = database.fixture.tenants[index];
  if (!tenant) {
    throw new Error(`fixture needs tenant at ${index}`);
  }
  return tenant.users.corporate;
}

function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

export async function callerOf(
  user: SeededUser,
  granted = new Set([FIXTURE_KEY]),
): Promise<WriteCaller> {
  const auth = authOf(user);
  return {
    db: database.app,
    catalogue,
    resolver: database.resolver,
    auth,
    granted,
    scope: await database.resolver.resolve(auth),
    actor: { type: 'user', id: user.id, label: user.email },
  };
}

export function okRow(session: { input: FixtureInput }, documentId = uuidv7()) {
  return {
    result: { documentId, quantity: session.input.quantity },
    auditedRows: [
      {
        entity: 'fixture_document',
        entityId: documentId,
        action: 'insert' as const,
        branchId: null,
        fields: [{ field: 'quantity', after: session.input.quantity }],
      },
    ],
  };
}

export function fixtureCommand(options?: {
  name?: string;
  module?: string;
  permissionKey?: string;
  permission?: CommandDefinition<FixtureInput, FixtureResult>['permission'];
  resultSchema?: z.ZodType<FixtureResult>;
  handle?: CommandDefinition<FixtureInput, FixtureResult>['handle'];
}): TrackedFixture {
  let calls = 0;
  const handle = options?.handle ?? (async (session) => okRow(session));
  const permissionKey = options?.permissionKey ?? FIXTURE_KEY;
  return {
    module: options?.module ?? 'write',
    name: options?.name ?? 'fixture',
    permission: options?.permission ?? { kind: 'catalogue', key: permissionKey },
    schema: fixtureSchema,
    commandId: (input) => input.commandId,
    resultSchema: options?.resultSchema ?? resultSchema,
    handle: async (session) => {
      calls += 1;
      return handle(session);
    },
    calls: () => calls,
  };
}

export function body(commandId: string, quantity = '10', extra?: Record<string, unknown>) {
  return { commandId, quantity, lines: [{ code: 'a' }], ...extra };
}

export async function asTenant<T>(user: SeededUser, run: (tx: AppDatabase) => Promise<T>) {
  return withScopedTransaction(database.app, authOf(user), database.resolver, run);
}

export async function counts(user: SeededUser) {
  return asTenant(user, async (tx) => ({
    receipts: (await tx.select().from(commandReceipt)).length,
    audits: (await tx.select().from(auditProbe)).length,
  }));
}

/** Poll until the receipt exists (or attempts run out). Used by concurrent-race fixtures. */
export async function waitForReceipt(user: SeededUser, commandId: string) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (await asTenant(user, (tx) => findReceipt(tx, commandId))) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

export function gatedHandle(onSecond?: (session: { input: FixtureInput }) => Promise<never>) {
  let release = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = 0;
  return fixtureCommand({
    handle: async (session) => {
      const index = ++started;
      if (started === 2) {
        release();
      }
      await gate;
      if (onSecond && index === 2) {
        return onSecond(session);
      }
      return okRow(session);
    },
  });
}

/** Passes with no check: for a caller that holds no scope, so the pipeline has to resolve one. */
export const internalPermission = {
  kind: 'internal' as const,
  allow: async (): Promise<void> => undefined,
};

/**
 * A pool that holds one connection and gives up after half a second. It is built here, not through
 * createPool, whose ten-second wait would make a second borrow hang instead of fail.
 */
export function poolOfOne(): {
  caller: (user: SeededUser) => WriteCaller;
  end: () => Promise<void>;
} {
  const pool = new Pool({
    connectionString: database.appUrl,
    max: 1,
    connectionTimeoutMillis: 500,
  });
  const borrowing: ScopeResolver = {
    resolve: async (auth) => {
      const client = await pool.connect();
      client.release();
      return database.resolver.resolve(auth);
    },
  };
  return {
    caller: (user) => ({
      db: createDatabase(pool),
      catalogue,
      resolver: borrowing,
      auth: authOf(user),
      granted: new Set(),
      scope: null,
      actor: { type: 'user', id: user.id, label: user.email },
    }),
    end: () => pool.end(),
  };
}
