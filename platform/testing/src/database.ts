import {
  APP_ROLE,
  createDatabase,
  createPool,
  discoverModules,
  findWorkspaceRoot,
  migrate,
  type AppDatabase,
} from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { Pool } from 'pg';
import { afterAll, beforeAll } from 'vitest';
import {
  databaseUrl,
  recreateWorkerDatabase,
  templateDatabaseName,
  truncateApplicationData,
  withTestingLock,
  workerDatabaseName,
  ensureTemplateDatabase,
} from './database.sql-escape';
import { fixtureScopeResolver, twoTenantFixture, type SeedGraph } from './seed';
import { startServer, type TestServer } from './server';
import { createTestIssuer, type TestIssuer } from './token';

export interface TestDatabase {
  adminUrl: string;
  appUrl: string;
  app: AppDatabase;
  fixture: SeedGraph;
  resolver: ScopeResolver;
  issuer: TestIssuer;
  reset(): Promise<void>;
}

interface ReadyDatabase {
  server: TestServer;
  adminUrl: string;
  appUrl: string;
  pool: Pool;
  app: AppDatabase;
  fixture: SeedGraph;
  resolver: ScopeResolver;
  issuer: TestIssuer;
}

let refs = 0;
let serverPromise: Promise<TestServer> | null = null;
let readyPromise: Promise<ReadyDatabase> | null = null;

/**
 * One migrated template per process, one cloned database per worker.
 * Call this at file scope. Getters throw until `beforeAll` has opened the clone.
 */
export function useTestDatabase(): TestDatabase {
  let gate: ReadyDatabase | null = null;

  beforeAll(async () => {
    refs += 1;
    gate = await ensureReady();
  });

  afterAll(async () => {
    refs -= 1;
    gate = null;
    if (refs > 0) {
      return;
    }
    const closing = readyPromise;
    const stopping = serverPromise;
    readyPromise = null;
    serverPromise = null;
    if (closing) {
      try {
        const ready = await closing;
        await ready.pool.end();
      } catch {
        // Opening failed. There is no pool to close.
      }
    }
    if (stopping) {
      try {
        const server = await stopping;
        if (server.owned) {
          await server.stop();
        }
      } catch {
        // The server never started.
      }
    }
  });

  return {
    get adminUrl() {
      return current(gate).adminUrl;
    },
    get appUrl() {
      return current(gate).appUrl;
    },
    get app() {
      return current(gate).app;
    },
    get fixture() {
      return current(gate).fixture;
    },
    get resolver() {
      return current(gate).resolver;
    },
    get issuer() {
      return current(gate).issuer;
    },
    reset() {
      return truncateApplicationData(current(gate).adminUrl);
    },
  };
}

function current(gate: ReadyDatabase | null): ReadyDatabase {
  if (!gate) {
    throw new Error('useTestDatabase() is only available after beforeAll.');
  }
  return gate;
}

async function ensureReady(): Promise<ReadyDatabase> {
  if (!serverPromise) {
    serverPromise = startServer().catch((error: unknown) => {
      serverPromise = null;
      throw error;
    });
  }
  if (!readyPromise) {
    const serverPromiseForOpen = serverPromise;
    readyPromise = serverPromiseForOpen
      .then((server) => openReady(server))
      .catch((error: unknown) => {
        readyPromise = null;
        throw error;
      });
  }
  return readyPromise;
}

async function openReady(server: TestServer): Promise<ReadyDatabase> {
  const app = appCredentials();
  const worker = workerDatabaseName();
  await withTestingLock(server.adminUrl, async (client) => {
    await ensureTemplateDatabase(client);
    await migrate({
      migrationUrl: databaseUrl(server.adminUrl, templateDatabaseName()),
      appUrl: databaseUrl(server.adminUrl, templateDatabaseName(), app.username, app.password),
      modules: discoverModules(findWorkspaceRoot()),
      check: false,
    });
    await recreateWorkerDatabase(client, worker);
  });
  const adminUrl = databaseUrl(server.adminUrl, worker);
  const appUrl = databaseUrl(server.adminUrl, worker, app.username, app.password);
  const pool = createPool(appUrl);
  const fixture = twoTenantFixture();
  return {
    server,
    adminUrl,
    appUrl,
    pool,
    app: createDatabase(pool),
    fixture,
    resolver: fixtureScopeResolver(fixture),
    issuer: await createTestIssuer(),
  };
}

function appCredentials(): { username: string; password: string } {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) {
    return { username: APP_ROLE, password: APP_ROLE };
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('DATABASE_URL must be a postgres connection string.');
  }
  const username = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  if (username !== APP_ROLE || password.length === 0) {
    throw new Error(`DATABASE_URL must connect as ${APP_ROLE}.`);
  }
  return { username, password };
}
