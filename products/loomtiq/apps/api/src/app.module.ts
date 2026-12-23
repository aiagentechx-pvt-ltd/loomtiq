import {
  Logger,
  Module,
  type DynamicModule,
  type MiddlewareConsumer,
  type NestModule,
  type Provider,
} from '@nestjs/common';
import type { Pool } from 'pg';
import { AuditModule, denyAllHistoryAuthorizer } from '@loomtiq/audit';
import { PermissionCatalogue } from '@loomtiq/auth';
import { release, reserve } from '@loomtiq/entitlements';
import { createDatabase, createPool, createProbePool, type AppDatabase } from '@loomtiq/db';
import type { ScanHook } from '@loomtiq/files';
import type { ScopeResolver } from '@loomtiq/tenancy';
import { WhereUsedRegistry } from '@loomtiq/write';
import {
  AccessModule,
  findUserNames,
  releaseNamedUserSeat,
  type AccessModuleOptions,
  type IdentityDirectory,
  type UserDeactivatedHook,
} from '@loomtiq/access';
import { financeCoreWhereUsedProviders, FinanceCoreModule } from '@loomtiq/finance-core';
import { GateModule } from '@loomtiq/gate';
import { InventoryModule } from '@loomtiq/inventory';
import { LabellingModule, type PrinterSender } from '@loomtiq/labelling';
import { WorkforceModule } from '@loomtiq/workforce';
import { MasterDataModule } from '@loomtiq/master-data';
import { PurchasingModule, supplierPortalRouteKeys, supplierRoleKeys } from '@loomtiq/purchasing';
import { QualityModule } from '@loomtiq/quality';
import { ShippingModule } from '@loomtiq/shipping';
import { SupportModule } from '@loomtiq/support';
import { ReferenceModule } from '@loomtiq/reference';
import {
  assignableScopeUnits,
  describeScopeUnits,
  OrgModule,
  orgScopeResolver,
  type SiteLedger,
} from '@loomtiq/org';
import { PRODUCT_KEY, SITE_RESOURCE } from './plan-resources';
import { registeredPermissions } from './permissions';
import { businessDateAtBranch, orgBusinessToday } from './business-date';
import { orgBranchContext, orgBranchName, orgBranchNameList } from './branch-context';
import { bootstrapOwnerEnabled, type AppEnv } from './env';
import { FilesModule } from './files/files.module';
import { storageFromEnv, type FileStorage } from './files/storage';
import { buildModulePorts } from './modules/ports';
import { supplierDirectory } from './modules/supplier-directory';
import { SettingsModule } from './settings/settings.module';
import { HealthController } from './health/health.controller';
import { HealthService } from './health/health.service';
import { openIamDirectory } from './identity/iam-directory';
import { createFloorPush } from './push/floor-push';
import { createPushProvider, deadPushTokenRemover } from './push/push-provider';
import { accessRequestMarker } from './system/access-request-marker';
import { EmploymentExitConsumer } from './system/employment-exit-consumer';
import { EmploymentExitWorker, EXIT_POLL_MS } from './system/employment-exit-worker';
import { requestScopedResolver, requestScopeMiddleware, signedInAuth } from './scope/request-scope';
import {
  HEALTH_POOL,
  HealthPoolShutdown,
  IAM_POOL,
  IamPoolShutdown,
  OPS_OWNS_POOL,
  OPS_POOL,
  OpsPoolShutdown,
} from './pool-shutdown';
import { cachedTenantList, TENANT_LIST_REFRESH_MS } from './system/cached-tenants';
import { productTenants } from './system/product-tenants';
import { receiptPruneProviders } from './system/receipt-prune-providers';
import { sessionEndProviders } from './system/session-end-providers';
import {
  SIGN_IN_EVENT_ACTOR_ID,
  SIGN_IN_EVENT_POLL_MS,
  SignInEventDrain,
  SignInEventWorker,
} from './system/sign-in-events';

/**
 * The exit pass holds its claim transaction and borrows one more connection for each scope read;
 * the sign-in pass uses one. Two is exactly enough: never set it lower.
 */
const WORKER_POOL_MAX = 2;

export const EMPLOYMENT_EXIT_WORKER = Symbol('EMPLOYMENT_EXIT_WORKER');
export const EMPLOYMENT_EXIT_CONSUMER = Symbol('EMPLOYMENT_EXIT_CONSUMER');
export const SIGN_IN_EVENT_DRAIN = Symbol('SIGN_IN_EVENT_DRAIN');
export const SIGN_IN_EVENT_WORKER = Symbol('SIGN_IN_EVENT_WORKER');

/** A named-user seat is given back in the deactivation's own transaction, then the caller's hook runs. */
function withSeatRelease(extra: UserDeactivatedHook | undefined): UserDeactivatedHook {
  return async (tx, userId) => {
    await releaseNamedUserSeat(tx, PRODUCT_KEY, userId);
    await extra?.(tx, userId);
  };
}

/** Org reaches the plan ledger only through this port (org never imports `@loomtiq/entitlements`). */
const siteLedger: SiteLedger = {
  reserve: async (tx, branchId, today) => {
    await reserve(tx, { product: PRODUCT_KEY, kind: SITE_RESOURCE, subject: branchId, today });
  },
  release: async (tx, branchId) => {
    await release(tx, { product: PRODUCT_KEY, kind: SITE_RESOURCE, subject: branchId });
  },
};

export interface AppModuleOptions {
  access?: Omit<Partial<AccessModuleOptions>, 'runtime' | 'catalogue'>;
  /**
   * Runs inside every user deactivation, by an administrator or by an employee exit, after the
   * host's own seat release (a named-user seat is always given back). A test adds its own here.
   */
  onUserDeactivated?: UserDeactivatedHook;
  /**
   * The consumer that blocks ERP access when Workforce makes an employee inactive. It needs the
   * tenant ids, which come from IAM when the API opens IAM itself. A test that injects
   * its own identity gives `tenants`, or gets no consumer. `intervalMs: 0` creates the
   * consumer without the timer, for a test that calls `runOnce` itself.
   */
  employmentExit?: {
    tenants?: () => Promise<readonly string[]>;
    intervalMs?: number;
    iamTimeoutMs?: number;
  };
  /**
   * Object storage and the scan hook for file uploads. Without `storage` the host picks S3 from
   * the environment, or the in-memory adapter when no bucket is set. A test passes its own
   * storage so it can put the object a client would have uploaded.
   */
  files?: { storage?: FileStorage; scanHook?: ScanHook };

  /**
   * The writer that moves IAM's sign-in events into the security audit log. It runs when the API
   * opens IAM itself. A test that injects its own identity gets none unless it gives this;
   * `intervalMs: 0` creates the drain without the timer, for a test that calls `runOnce` itself.
   */
  signInEvents?: { intervalMs?: number; tenants?: () => Promise<readonly string[]> };
  /** The apparel pack folder. A test points it at a pack without an allocation policy. */
  apparelPackRoot?: string;
  /** A test passes a fake sender so no socket opens; the host otherwise uses the guarded sender. */
  printerSender?: PrinterSender;
}

@Module({})
export class AppModule implements NestModule {
  /** Every route runs in its own request scope, so a scope is read once per request. */
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(requestScopeMiddleware).forRoutes('{*path}');
  }

  static register(env: AppEnv, options: AppModuleOptions = {}): DynamicModule {
    const onUserDeactivated = withSeatRelease(options.onUserDeactivated);
    const catalogue = new PermissionCatalogue();
    catalogue.register(registeredPermissions);
    // One registry for every module, so a where-used list covers all of them.
    const whereUsed = new WhereUsedRegistry();
    whereUsed.register(financeCoreWhereUsedProviders);
    const scope = scopeFor(env, options.access?.resolver);
    const ops = opsDatabase(env, scope);
    const system = { db: ops.db, catalogue, resolver: scope.resolver };
    // These modules pass only a branch id, so the branch is read as the signed-in caller of the request.
    const businessDateOf = businessDateAtBranch(system, signedInAuth);
    // FCM when configured, the fake sender otherwise; a token FCM refuses is removed.
    const push = createPushProvider(env.fcm, deadPushTokenRemover(system));
    const modulePorts = buildModulePorts({
      db: ops.db,
      resolver: scope.resolver,
      floorPush: createFloorPush(system, push, () => new Date()),
      labelling: {
        ...(env.PRINT_ALLOWED_NETWORKS ? { allowedNetworks: env.PRINT_ALLOWED_NETWORKS } : {}),
        ...(options.printerSender ? { sender: options.printerSender } : {}),
      },
      ...(options.apparelPackRoot ? { apparelPackRoot: options.apparelPackRoot } : {}),
    });
    const operations = {
      databaseUrl: env.DATABASE_URL,
      catalogue,
      resolver: scope.resolver,
      pool: ops.pool,
      db: ops.db,
    };
    const iam = options.access?.identity
      ? { directory: options.access.identity, floor: undefined, pool: null, tenantIds: undefined }
      : openIamDirectory(env);
    // The exit worker reads a cached list; the sign-in drain caches its own, after the user counts.
    const organisations = options.employmentExit?.tenants ?? iam.tenantIds;
    const tenants =
      options.employmentExit?.tenants ??
      (iam.tenantIds && cachedTenantList(iam.tenantIds, TENANT_LIST_REFRESH_MS, Date.now));
    const workersOn = env.BACKGROUND_WORKERS !== 'off';
    const fileStorage = options.files?.storage ?? storageFromEnv(env);
    return {
      module: AppModule,
      imports: [
        MasterDataModule,
        AccessModule.register({
          productKey: PRODUCT_KEY,
          runtime: {
            databaseUrl: env.DATABASE_URL,
            issuer: env.iamIssuer,
            audience: env.IAM_API_AUDIENCE,
            clientId: env.IAM_WEB_CLIENT_ID,
            redirectUri: env.AUTH_REDIRECT_URI,
            postLogoutRedirectUri: env.AUTH_POST_LOGOUT_REDIRECT_URI,
            webOrigin: env.AUTH_WEB_ORIGIN,
            sessionKey: env.sessionKey,
            secureCookies: env.NODE_ENV === 'production',
            bootstrapOwner: bootstrapOwnerEnabled(env),
          },
          catalogue,
          businessToday: orgBusinessToday(),
          branchContext: orgBranchContext(orgBusinessToday()),
          branchNames: orgBranchName(),
          branchNameList: orgBranchNameList(),
          accessRequestMarker: accessRequestMarker,
          ...(iam.floor ? { floor: iam.floor } : {}),
          ...options.access,
          resolver: scope.resolver,
          identity: iam.directory,
          onUserDeactivated,
          units: {
            assignable: (tx, unitIds) => assignableScopeUnits(tx, unitIds, new Date()),
            describe: describeScopeUnits,
          },
          suppliers: supplierDirectory(),
          supplierPortal: { routeKeys: supplierPortalRouteKeys, roleKeys: supplierRoleKeys },
          ...(scope.pool && scope.db ? { pool: scope.pool, db: scope.db } : {}),
        }),
        OrgModule.register({
          databaseUrl: env.DATABASE_URL,
          catalogue,
          // Org keeps the plain resolver: a branch created in a request must show in the same request.
          resolver: scope.plainResolver,
          sites: siteLedger,
          ...(scope.pool && scope.db ? { pool: scope.pool, db: scope.db } : {}),
        }),
        ReferenceModule.register({
          databaseUrl: env.DATABASE_URL,
          catalogue,
          resolver: scope.resolver,
          whereUsed,
          ...(scope.pool && scope.db ? { pool: scope.pool, db: scope.db } : {}),
        }),
        WorkforceModule.register({
          databaseUrl: env.DATABASE_URL,
          catalogue,
          resolver: scope.resolver,
          ...(scope.pool && scope.db ? { pool: scope.pool, db: scope.db } : {}),
        }),
        // History reads stay deny-all: the authorizer cannot see the request principal.
        AuditModule.register({
          databaseUrl: env.DATABASE_URL,
          authorizer: denyAllHistoryAuthorizer,
          resolver: scope.resolver,
          ...(scope.pool && scope.db ? { pool: scope.pool, db: scope.db } : {}),
        }),
        FilesModule.register({
          databaseUrl: env.DATABASE_URL,
          catalogue,
          resolver: scope.resolver,
          storage: fileStorage.storage,
          presigner: fileStorage.presigner,
          ...(fileStorage.local ? { local: fileStorage.local } : {}),
          ...(options.files?.scanHook ? { scanHook: options.files.scanHook } : {}),
          ...(scope.pool && scope.db ? { pool: scope.pool, db: scope.db } : {}),
        }),
        SettingsModule.register({
          databaseUrl: env.DATABASE_URL,
          catalogue,
          resolver: scope.resolver,
          ...(scope.pool && scope.db ? { pool: scope.pool, db: scope.db } : {}),
        }),
        SupportModule.register({
          databaseUrl: env.DATABASE_URL,
          catalogue,
          resolver: scope.resolver,
          storage: fileStorage.storage,
          presigner: fileStorage.presigner,
          local: fileStorage.local !== undefined,
          ...(scope.pool && scope.db ? { pool: scope.pool, db: scope.db } : {}),
        }),
        FinanceCoreModule.register({
          databaseUrl: env.DATABASE_URL,
          catalogue,
          resolver: scope.resolver,
          whereUsed,
          ...(scope.pool && scope.db ? { pool: scope.pool, db: scope.db } : {}),
        }),
        InventoryModule.register({ ...operations, ports: modulePorts.inventory, businessDateOf }),
        PurchasingModule.register({
          ...operations,
          ports: modulePorts.purchasing,
          storage: fileStorage.storage,
          businessDateOf,
          now: () => new Date(),
        }),
        QualityModule.register({ ...operations, ports: modulePorts.quality, businessDateOf }),
        GateModule.register({ ...operations, ports: modulePorts.gate }),
        ShippingModule.register({
          ...operations,
          ports: modulePorts.shipping,
          businessDateOf,
          personNames: findUserNames,
        }),
        LabellingModule.register({ ...operations, ports: modulePorts.labelling }),
      ],
      controllers: [HealthController],
      providers: [
        ...(workersOn && tenants
          ? exitProviders(
              env,
              catalogue,
              options.access?.resolver,
              iam.directory,
              tenants,
              options,
              onUserDeactivated,
            )
          : []),
        ...(workersOn && tenants ? receiptPruneProviders(env, tenants, WORKER_POOL_MAX) : []),
        ...(workersOn && tenants
          ? sessionEndProviders(env, { catalogue, identity: iam.directory, tenants })
          : []),
        ...(workersOn &&
        (options.signInEvents || !options.access?.identity) &&
        (options.signInEvents?.tenants ?? tenants)
          ? signInEventProviders(
              env,
              catalogue,
              options.access?.resolver,
              iam.directory,
              options.signInEvents?.tenants ?? {
                organisations: organisations as () => Promise<readonly string[]>,
              },
              options.signInEvents?.intervalMs ?? SIGN_IN_EVENT_POLL_MS,
            )
          : []),
        { provide: HEALTH_POOL, useValue: createProbePool(env.DATABASE_URL) },
        { provide: IAM_POOL, useValue: iam.pool },
        { provide: OPS_POOL, useValue: ops.pool },
        { provide: OPS_OWNS_POOL, useValue: ops.ownsPool },
        HealthService,
        HealthPoolShutdown,
        IamPoolShutdown,
        OpsPoolShutdown,
      ],
    };
  }
}

/**
 * The product resolver reads org.branch.company_id. A caller that injects a
 * resolver (tests) keeps its own pool. Otherwise this pool is the access
 * pool, and the resolver closes with it. `resolver` reads each scope once per request;
 * `plainResolver` reads it every time, for org.
 */
function scopeFor(
  env: AppEnv,
  injected: ScopeResolver | undefined,
): { resolver: ScopeResolver; plainResolver: ScopeResolver; pool?: Pool; db?: AppDatabase } {
  if (injected) {
    return { resolver: requestScopedResolver(injected), plainResolver: injected };
  }
  const pool = createPool(env.DATABASE_URL, env.DATABASE_POOL_MAX);
  const db = createDatabase(pool);
  const plainResolver = orgScopeResolver(db);
  return { resolver: requestScopedResolver(plainResolver), plainResolver, pool, db };
}

/**
 * Inventory, purchasing and quality share one pool with the host ports. When the
 * caller injects a resolver (tests), the product scope has no pool, so one is opened here.
 */
function opsDatabase(
  env: AppEnv,
  scope: { resolver: ScopeResolver; pool?: Pool; db?: AppDatabase },
): { resolver: ScopeResolver; pool: Pool; db: AppDatabase; ownsPool: boolean } {
  if (scope.pool && scope.db) {
    return { resolver: scope.resolver, pool: scope.pool, db: scope.db, ownsPool: false };
  }
  const pool = createPool(env.DATABASE_URL);
  return { resolver: scope.resolver, pool, db: createDatabase(pool), ownsPool: true };
}

/**
 * The exit consumer has its own small pool and its own resolver, so it never depends on
 * a pool the access module closes first when the API stops. The worker closes the pool
 * after its last pass.
 */
function exitProviders(
  env: AppEnv,
  catalogue: PermissionCatalogue,
  injectedResolver: ScopeResolver | undefined,
  identity: IdentityDirectory,
  tenants: () => Promise<readonly string[]>,
  options: AppModuleOptions,
  onUserDeactivated: UserDeactivatedHook,
): Provider[] {
  const pool = createPool(env.DATABASE_URL, WORKER_POOL_MAX);
  const db = createDatabase(pool);
  const consumer = new EmploymentExitConsumer({
    db,
    catalogue,
    resolver: injectedResolver ?? orgScopeResolver(db),
    identity,
    tenants,
    onUserDeactivated,
    ...(options.employmentExit?.iamTimeoutMs
      ? { iamTimeoutMs: options.employmentExit.iamTimeoutMs }
      : {}),
  });
  const worker = new EmploymentExitWorker(
    consumer,
    options.employmentExit?.intervalMs ?? EXIT_POLL_MS,
    () => pool.end(),
  );
  return [
    { provide: EMPLOYMENT_EXIT_CONSUMER, useValue: consumer },
    { provide: EMPLOYMENT_EXIT_WORKER, useValue: worker },
  ];
}

/** The sign-in event drain has its own small pool, closed by its worker after the last pass. */
function signInEventProviders(
  env: AppEnv,
  catalogue: PermissionCatalogue,
  injectedResolver: ScopeResolver | undefined,
  identity: IdentityDirectory,
  /**
   * Either the tenants themselves (a test names them), or IAM's organisations, of which only those
   * with a loomtiq user are tenants: IAM serves other products too.
   */
  tenantSource:
    (() => Promise<readonly string[]>) | { organisations: () => Promise<readonly string[]> },
  intervalMs: number,
): Provider[] {
  const pool = createPool(env.DATABASE_URL, WORKER_POOL_MAX);
  const db = createDatabase(pool);
  const tenants =
    typeof tenantSource === 'function'
      ? tenantSource
      : cachedTenantList(
          productTenants(db, SIGN_IN_EVENT_ACTOR_ID, tenantSource.organisations),
          TENANT_LIST_REFRESH_MS,
          Date.now,
        );
  const drain = new SignInEventDrain(
    { db, catalogue, resolver: injectedResolver ?? orgScopeResolver(db) },
    identity,
    tenants,
    (message, error) => {
      signInEventLogger.error(
        `${message} ${error instanceof Error ? error.message : String(error)}`,
      );
    },
  );
  const worker = new SignInEventWorker(drain, intervalMs, () => pool.end());
  return [
    { provide: SIGN_IN_EVENT_DRAIN, useValue: drain },
    { provide: SIGN_IN_EVENT_WORKER, useValue: worker },
  ];
}

const signInEventLogger = new Logger('sign-in-events');
