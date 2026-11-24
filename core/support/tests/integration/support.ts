import { eq } from 'drizzle-orm';
import { PermissionCatalogue, permissionKey, type PermissionDefinition } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import {
  completeUpload,
  InMemoryObjectStorage,
  parseObjectKey,
  requestUpload,
  type FilesDeps,
} from '@loomtiq/files';
import {
  applyOrgSeed,
  asUser,
  useTestDatabase,
  type SeededTenant,
  type SeededUser,
} from '@loomtiq/testing';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import type { WriteCaller } from '@loomtiq/write';
import { orgScopeResolver } from '@loomtiq/org';
import { storageKeyOf } from './admin.sql-escape';
import type { TicketData } from '@loomtiq/contracts';
import {
  raiseTicket,
  type SupportCaller,
  type SupportWriteDeps,
  type TicketContext,
} from '../../application';
import { deskEdit, deskView, permissions, ticketsSave, ticketsView } from '../../domain';

export const database = useTestDatabase();

/** A module other than support, so a ticket can be about it and the catalogue can label it. */
const workforceView: PermissionDefinition = {
  module: 'workforce',
  menu: 'employee',
  action: 'view',
  label: 'View employees',
  group: 'master',
  menuLabel: 'Employees',
  moduleLabel: 'Workforce',
};

export const catalogue = new PermissionCatalogue();
catalogue.register([...permissions, workforceView]);

export const keys = {
  view: permissionKey(ticketsView),
  save: permissionKey(ticketsSave),
  deskView: permissionKey(deskView),
  deskEdit: permissionKey(deskEdit),
};

/** What an ordinary employee holds, and what a desk agent holds on top. */
export const staffKeys = [keys.view, keys.save];
export const deskKeys = [keys.view, keys.save, keys.deskView, keys.deskEdit];

export function home(): SeededTenant {
  const tenant = database.fixture.tenants[0];
  if (!tenant) {
    throw new Error('the fixture needs a tenant');
  }
  return tenant;
}

export function away(): SeededTenant {
  const tenant = database.fixture.tenants[1];
  if (!tenant) {
    throw new Error('the fixture needs a second tenant');
  }
  return tenant;
}

export function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

export function resolver(): ScopeResolver {
  return orgScopeResolver(database.app);
}

export function branchOf(user: SeededUser): string | null {
  return user.assignment.level === 'branch' ? user.assignment.branchId : null;
}

export interface People {
  /** Raises tickets. */
  raiser: SeededUser;
  /** Another employee of the same tenant. */
  colleague: SeededUser;
  /** Works the desk. */
  agent: SeededUser;
  /** An employee of the other tenant. */
  stranger: SeededUser;
}

export function people(): People {
  const [raiser, colleague] = home().users.branch;
  if (!raiser || !colleague) {
    throw new Error('the fixture needs two branch users');
  }
  return {
    raiser,
    colleague,
    agent: home().users.corporate,
    stranger: away().users.corporate,
  };
}

export async function seedOrg(): Promise<void> {
  await database.reset();
  await applyOrgSeed(database.adminUrl, database.fixture);
}

export function reader(user: SeededUser, granted: readonly string[] = staffKeys): SupportCaller {
  return {
    db: database.app,
    auth: authOf(user),
    resolver: resolver(),
    catalogue,
    permissions: new Set(granted),
  };
}

export function writer(
  user: SeededUser,
  granted: readonly string[] = staffKeys,
  context?: TicketContext,
): SupportWriteDeps {
  return {
    ...reader(user, granted),
    actor: { type: 'user', id: user.id, label: user.email },
    requester: { code: `E-${user.email}`, name: user.name, branchId: branchOf(user) },
    ...(context ? { context } : {}),
  };
}

export function scoped<T>(user: SeededUser, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return withScopedTransaction(database.app, authOf(user), resolver(), run);
}

export { asUser, eq };

export const storage = new InMemoryObjectStorage();

export function filesDeps(): FilesDeps {
  return {
    storage,
    presigner: storage,
    scanHook: { scan: () => Promise.resolve({ verdict: 'clean' }) },
    policy: {
      allowedContentTypes: ['image/png', 'image/jpeg', 'application/pdf', 'text/plain'],
      maxSizeBytes: 10 * 1024 * 1024,
      urlExpirySeconds: 600,
    },
  };
}

async function uploadCaller(user: SeededUser): Promise<WriteCaller> {
  const auth = authOf(user);
  return {
    db: database.app,
    catalogue,
    resolver: resolver(),
    auth,
    granted: new Set(),
    scope: await resolver().resolve(auth),
    actor: { type: 'user', id: user.id, label: user.email },
  };
}

/** Steps 1 to 3 of the upload: the bytes are stored and the file is `available`. */
export async function upload(
  user: SeededUser,
  options: { name?: string; contentType?: string; bytes?: Uint8Array; finish?: boolean } = {},
): Promise<string> {
  const bytes = options.bytes ?? new TextEncoder().encode('hello ticket');
  const contentType = options.contentType ?? 'text/plain';
  const caller = await uploadCaller(user);
  const started = await requestUpload(caller, filesDeps(), {
    name: options.name ?? 'screenshot.txt',
    contentType,
    size: bytes.length,
  });
  const id = started.data.uploadId;
  if (options.finish === false) {
    return id;
  }
  const key = await storageKeyOf(database.adminUrl, id);
  await storage.put(parseObjectKey(key, user.tenantId), bytes, { contentType });
  await completeUpload(caller, filesDeps(), id);
  return id;
}

export async function raise(
  user: SeededUser,
  overrides: Record<string, unknown> = {},
  granted: readonly string[] = staffKeys,
  context?: TicketContext,
): Promise<TicketData> {
  const result = await raiseTicket(writer(user, granted, context), {
    module: 'workforce',
    category: 'application-issue',
    priority: 'medium',
    description: 'The employee list does not load for me.',
    attachmentIds: [],
    ...overrides,
  });
  return result.data;
}

/** The outcome of a call that must fail, so a test can look at the error. */
export async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (caught: unknown) => caught,
  );
}
