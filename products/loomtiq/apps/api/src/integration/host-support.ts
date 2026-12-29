import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createLocalJWKSet } from 'jose';
import { Client } from 'pg';
import { createAccessTokenVerifier, permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import type { TestDatabase, TestIssuer } from '@loomtiq/testing';
import type { IdentityDirectory } from '@loomtiq/access';
import type { PrinterSender } from '@loomtiq/labelling';
import type { ScopeResolver } from '@loomtiq/tenancy';
import { AppModule } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import { applyBodyLimits } from '../body-limit';
import type { AppEnv } from '../env';
import type { FileStorage } from '../files/storage';
import type { Edition } from '../modules/edition';
import { registeredPermissions } from '../permissions';

const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';

/** The identity directory of the host specs: no login is ever made or read. */
export const identity: IdentityDirectory = {
  createLogin: () => Promise.reject(new Error('not used')),
  issueTemporaryPassword: () => Promise.reject(new Error('not used')),
  updateLogin: () => Promise.resolve(),
  discardLogin: () => Promise.resolve(),
  revokeSessions: () => Promise.resolve(),
  disableLogin: () => Promise.resolve(),
  enableLogin: () => Promise.resolve(),
  findLoginUserId: () => Promise.resolve(null),
  readPolicy: () => Promise.reject(new Error('not used')),
  savePolicy: () => Promise.reject(new Error('not used')),
  listNotices: () => Promise.reject(new Error('not used')),
  readNotice: () => Promise.reject(new Error('not used')),
  createNotice: () => Promise.reject(new Error('not used')),
  saveNotice: () => Promise.reject(new Error('not used')),
  changePassword: () => Promise.reject(new Error('not used')),
  takeSignInEvents: () => Promise.resolve([]),
  acknowledgeSignInEvents: () => Promise.resolve(),
  readPasswordChangedAt: () => Promise.resolve(null),
  countOtherSessions: () => Promise.resolve(0),
  endOtherSessions: () => Promise.resolve({ endedRefreshTokenIds: [] }),
  endSignIns: () => Promise.resolve(),
  checkUnlockPassword: () => Promise.reject(new Error('not used')),
};

function demoTenantOf(database: TestDatabase) {
  const [tenant] = database.fixture.tenants;
  if (!tenant) {
    throw new Error('The host specs need a fixture tenant');
  }
  return tenant;
}

async function adminRows(
  database: TestDatabase,
  statement: string,
  params: unknown[],
): Promise<void> {
  const connection = new Client({ connectionString: database.adminUrl });
  await connection.connect();
  try {
    await connection.query(statement, params);
  } finally {
    await connection.end();
  }
}

/**
 * Makes the owner, who holds every registered permission, straight in the test database.
 * Without a `tenant`, the owner belongs to the demo's.
 */
function ownerMaker(database: TestDatabase) {
  return async function makeOwner(
    tenant: { id: string } = demoTenantOf(database),
  ): Promise<{ id: string; tenantId: string }> {
    const id = uuidv7();
    const roleId = uuidv7();
    await adminRows(
      database,
      `insert into access.app_user (id, tenant_id, employee_code, employee_code_key, display_name,
       created_by, updated_by)
     values ($1, $2, $3, lower($3), $4, $1, $1)`,
      [id, tenant.id, 'DEMO-OWN', 'Demo owner'],
    );
    await adminRows(
      database,
      `insert into access.role (id, tenant_id, code, name, created_by, updated_by)
     values ($1, $2, 'owner', 'Owner', $3, $3)`,
      [roleId, tenant.id, id],
    );
    for (const key of registeredPermissions.map(permissionKey)) {
      await adminRows(
        database,
        `insert into access.role_permission (id, tenant_id, role_id, permission_key, created_by, updated_by)
       values ($1, $2, $3, $4, $5, $5)`,
        [uuidv7(), tenant.id, roleId, key, id],
      );
    }
    await adminRows(
      database,
      `insert into access.scope_assignment
       (id, tenant_id, user_id, role_id, level, created_by, updated_by)
     values ($1, $2, $3, $4, 'corporate', $3, $3)`,
      [uuidv7(), tenant.id, id, roleId],
    );
    return { id, tenantId: tenant.id };
  };
}

/**
 * Makes a user with the given keys at one branch, or at corporate level without a `branchId`. The
 * token is issued on demand.
 */
function userMaker(database: TestDatabase, issuerOf: () => TestIssuer) {
  return async function makeUser(
    code: string,
    keys: readonly string[],
    branchId?: string,
  ): Promise<{ id: string; token: () => Promise<string> }> {
    const tenant = demoTenantOf(database);
    const id = uuidv7();
    const roleId = uuidv7();
    await adminRows(
      database,
      `insert into access.app_user (id, tenant_id, employee_code, employee_code_key, display_name,
       created_by, updated_by)
     values ($1, $2, $3, lower($3), $4, $1, $1)`,
      [id, tenant.id, code, `Name of ${code}`],
    );
    await adminRows(
      database,
      `insert into access.role (id, tenant_id, code, name, created_by, updated_by)
     values ($1, $2, $3, $3, $4, $4)`,
      [roleId, tenant.id, `role-${code}`, id],
    );
    for (const key of keys) {
      await adminRows(
        database,
        `insert into access.role_permission (id, tenant_id, role_id, permission_key, created_by, updated_by)
       values ($1, $2, $3, $4, $5, $5)`,
        [uuidv7(), tenant.id, roleId, key, id],
      );
    }
    await adminRows(
      database,
      `insert into access.scope_assignment
       (id, tenant_id, user_id, role_id, level, branch_id, created_by, updated_by)
     values ($1, $2, $3, $4, $5, $6, $3, $3)`,
      [uuidv7(), tenant.id, id, roleId, branchId ? 'branch' : 'corporate', branchId ?? null],
    );
    return {
      id,
      token: () => issuerOf().issueAccessToken({ id, tenantId: tenant.id, loginId: code }),
    };
  };
}

/** The users of a host spec, made straight in the test database. */
export function hostUsers(database: TestDatabase, issuerOf: () => TestIssuer) {
  return { makeOwner: ownerMaker(database), makeUser: userMaker(database, issuerOf) };
}

/**
 * The lines of a goods receipt over an expected receipt, each with the lot its delivery announces:
 * the fabric to QUA-01, the rest to RCV-01.
 */
export function receiptLinesFor(
  expectedLines: readonly {
    purchaseOrderLineId: string;
    item: { code: string };
    quantity: { value: string; unit: string };
    supplierLotCode: string | null;
  }[],
  fabricCode: string,
  locationIdOf: (code: string) => string,
) {
  return expectedLines.map((line) => ({
    lineId: null,
    purchaseOrderLineId: line.purchaseOrderLineId,
    countedQuantity: line.quantity,
    toLocationId: locationIdOf(line.item.code === fabricCode ? 'QUA-01' : 'RCV-01'),
    lot: line.supplierLotCode === null ? null : { code: line.supplierLotCode, attributes: [] },
    units: [],
    discrepancies: [],
  }));
}

/** The api over the test database, listening on a free local port. */
export function startHostApi(
  database: TestDatabase,
  issuer: TestIssuer,
  resolver: ScopeResolver,
): Promise<{ app: INestApplication; baseUrl: string }> {
  return startHostApiOn({ database, issuer, resolver });
}

/** The same api, over another pack folder when an `edition` is given. */
export async function startHostApiOn(options: {
  database: TestDatabase;
  issuer: TestIssuer;
  /** Left out, the api runs on its own pool and resolver, as when it is deployed. */
  resolver?: ScopeResolver;
  /** The deployment's `DATABASE_POOL_MAX`. It counts only without a `resolver`. */
  poolMax?: number;
  edition?: Edition;
  /** The deployment's `PRINT_ALLOWED_NETWORKS`; left out, printing is off. */
  printNetworks?: string;
  /** A fake sender, so a print opens no socket. */
  printerSender?: PrinterSender;
  /** The deployment's `INTEGRATION_FILE_ROOT`; left out, no file adapter is installed. */
  integrationFileRoot?: string;
  /** Where uploads go; left out, the host picks a storage from its settings. */
  fileStorage?: FileStorage;
}): Promise<{ app: INestApplication; baseUrl: string }> {
  const { database, issuer, resolver, poolMax, edition } = options;
  const { printNetworks, printerSender, integrationFileRoot, fileStorage } = options;
  const verifier = createAccessTokenVerifier({
    issuer: issuer.issuer,
    accessAudience: issuer.audience,
    idTokenAudience: clientId,
    jwks: createLocalJWKSet(issuer.jwks()),
  });
  const env: AppEnv = {
    PORT: 0,
    NODE_ENV: 'development',
    DATABASE_URL: database.appUrl,
    iamIssuer: issuer.issuer,
    IAM_BASE_URL: new URL(issuer.issuer).origin,
    IAM_WEB_CLIENT_ID: clientId,
    IAM_API_AUDIENCE: issuer.audience,
    IAM_DISPLAY_NAME: 'loomtiq',
    AUTH_WEB_ORIGIN: webOrigin,
    AUTH_REDIRECT_URI: `${webOrigin}/auth/callback`,
    AUTH_POST_LOGOUT_REDIRECT_URI: `${webOrigin}/`,
    sessionKey: Buffer.from('local-only-session-key-32-bytes!'),
    IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
    BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
    ...(poolMax === undefined ? {} : { DATABASE_POOL_MAX: poolMax }),
    ...(printNetworks === undefined ? {} : { PRINT_ALLOWED_NETWORKS: printNetworks }),
    ...(integrationFileRoot === undefined ? {} : { INTEGRATION_FILE_ROOT: integrationFileRoot }),
  };
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.register(env, {
      access: { verifier, identity, ...(resolver ? { resolver } : {}) },
      ...(edition ? { edition } : {}),
      ...(printerSender ? { printerSender } : {}),
      ...(fileStorage ? { files: { storage: fileStorage } } : {}),
    }),
    { logger: false },
  );
  applyBodyLimits(app);
  applyApiVersionPrefix(app);
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address();
  if (address === null || typeof address === 'string') {
    throw new Error('The api did not bind a TCP port.');
  }
  return { app, baseUrl: `http://127.0.0.1:${address.port}` };
}
