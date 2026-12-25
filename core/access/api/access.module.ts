import {
  Inject,
  Injectable,
  Logger,
  type DynamicModule,
  type OnModuleDestroy,
  Module,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { createDatabase, createPool, type AppDatabase } from '@loomtiq/db';
import { PermissionCatalogue, type AccessTokenVerifier } from '@loomtiq/auth';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { Pool } from 'pg';
import { ADMIN_DEPS, AdminController } from './admin.controller';
import {
  createLazyVerifier,
  createOidcGateway,
  type OidcGateway,
} from '../application/oidc-gateway';
import {
  ACCESS_DEPS,
  AccessService,
  type AccessDeps,
  type AccessRuntime,
} from '../application/session';
import type { AccessRequestMarker, AdminDeps, UserDeactivatedHook } from '../application/admin';
import type { BusinessToday } from '../application/business-date';
import type {
  BranchContextReader,
  BranchNameListReader,
  BranchNameReader,
} from '../application/working-context';
import type { FloorDirectory, IdentityDirectory } from '../application/identity';
import type { SupplierDirectory, SupplierPortal } from '../application/suppliers';
import type { UnitDirectory } from '../application/units';
import type { PlanDeps } from '../application/plan';
import { pendingOrgScopeResolver } from '../domain/resolver';
import { AccessController } from './access.controller';
import { AccessGuard } from './access.guard';
import { BadgeController } from './badge.controller';
import { DeviceController } from './device.controller';
import { AuthErrorFilter } from './auth-error.filter';
import { EntitlementErrorFilter } from './entitlement-error.filter';
import { FloorStateController } from './floor-state.controller';
import { NoticeController } from './notice.controller';
import { PinController } from './pin.controller';
import { PLAN_DEPS, PlanController } from './plan.controller';
import { PolicyController } from './policy.controller';
import { PushDeviceController } from './push-device.controller';
import { SecurityEventsController } from './security-events.controller';
import { SupplierUsersController } from './supplier-users.controller';

const accessLogger = new Logger('access');

export const ACCESS_POOL = Symbol('ACCESS_POOL');

export interface AccessModuleOptions {
  /** The product the tenant's plan and seats are kept under. The host names it. */
  productKey: string;
  runtime: AccessRuntime;
  catalogue: PermissionCatalogue;
  resolver?: ScopeResolver;
  verifier?: AccessTokenVerifier;
  oidc?: OidcGateway;
  db?: AppDatabase;
  pool?: Pool;
  identity: IdentityDirectory;
  /** Floor devices, badges and PINs at IAM. Without it every device route is refused. */
  floor?: FloorDirectory;
  /** Runs inside every user deactivation. Default: nothing. */
  onUserDeactivated?: UserDeactivatedHook;
  /** Checks a regional assignment's unit. Without it, such an assignment is refused. */
  units?: UnitDirectory;
  /** Finds a supplier user's supplier. Without it every supplier user is refused. */
  suppliers?: SupplierDirectory;
  /** The key lists of the supplier portal, from the host. Without them a supplier user has no menu. */
  supplierPortal?: SupplierPortal;
  /** The scoring methods the loaded standards use, for the menu read. Access does not know what they mean. */
  scoringMethodsInUse?: () => readonly string[];
  /** Today's business date for the signed-in user. Required: the host builds it from org. */
  businessToday: BusinessToday;
  /** Names, the business date and the time zone for `GET /auth/context`. The host builds it from org. */
  branchContext?: BranchContextReader;
  /** Code and name of a branch, for the branch label. The host builds it from org. */
  branchNames?: BranchNameReader;
  /** The same names read once per winning assignment. Without it nothing is listed. */
  branchNameList?: BranchNameListReader;
  /**
   * Builds the function that marks a Workforce access request fulfilled, from this module's own database
   * handle. The host supplies it because it holds the system caller (api AGENTS.md). Without it
   * `POST /access/access-requests/:id/fulfil` fails.
   */
  accessRequestMarker?: (env: {
    db: AppDatabase;
    catalogue: PermissionCatalogue;
    resolver: ScopeResolver;
  }) => AccessRequestMarker;
}

@Module({})
export class AccessModule {
  static register(options: AccessModuleOptions): DynamicModule {
    const pool = options.pool ?? createPool(options.runtime.databaseUrl);
    const db = options.db ?? createDatabase(pool);
    const deps: AccessDeps = {
      productKey: options.productKey,
      businessToday: options.businessToday,
      identity: options.identity,
      report: (message) => {
        accessLogger.error(message);
      },
      ...(options.suppliers ? { suppliers: options.suppliers } : {}),
      ...(options.supplierPortal ? { supplierPortal: options.supplierPortal } : {}),
      ...(options.scoringMethodsInUse ? { scoringMethodsInUse: options.scoringMethodsInUse } : {}),
      ...(options.branchContext ? { branchContext: options.branchContext } : {}),
      ...(options.branchNames ? { branchNames: options.branchNames } : {}),
      ...(options.branchNameList ? { branchNameList: options.branchNameList } : {}),
      db,
      runtime: options.runtime,
      catalogue: options.catalogue,
      resolver: options.resolver ?? pendingOrgScopeResolver,
      verifier:
        options.verifier ??
        createLazyVerifier({
          issuer: options.runtime.issuer,
          accessAudience: options.runtime.audience,
          idTokenAudience: options.runtime.clientId,
        }),
      oidc:
        options.oidc ??
        createOidcGateway({
          issuer: options.runtime.issuer,
          clientId: options.runtime.clientId,
          redirectUri: options.runtime.redirectUri,
          audience: options.runtime.audience,
          postLogoutRedirectUri: options.runtime.postLogoutRedirectUri,
        }),
    };
    const admin: AdminDeps = {
      db,
      productKey: options.productKey,
      catalogue: options.catalogue,
      resolver: deps.resolver,
      identity: options.identity,
      ...(options.floor ? { floor: options.floor } : {}),
      ...(options.onUserDeactivated ? { onUserDeactivated: options.onUserDeactivated } : {}),
      ...(options.units ? { units: options.units } : {}),
      ...(options.suppliers ? { suppliers: options.suppliers } : {}),
      ...(options.supplierPortal ? { supplierPortal: options.supplierPortal } : {}),
      businessToday: options.businessToday,
      ...(options.accessRequestMarker
        ? {
            markAccessRequestFulfilled: options.accessRequestMarker({
              db,
              catalogue: options.catalogue,
              resolver: deps.resolver,
            }),
          }
        : {}),
      report: (message) => {
        accessLogger.error(message);
      },
    };
    const plan: PlanDeps = {
      db,
      productKey: options.productKey,
      catalogue: options.catalogue,
      resolver: deps.resolver,
      businessToday: options.businessToday,
    };
    return {
      module: AccessModule,
      controllers: [
        AccessController,
        AdminController,
        BadgeController,
        DeviceController,
        FloorStateController,
        NoticeController,
        PinController,
        PlanController,
        PolicyController,
        PushDeviceController,
        SecurityEventsController,
        SupplierUsersController,
      ],
      providers: [
        { provide: ACCESS_DEPS, useValue: deps },
        { provide: ADMIN_DEPS, useValue: admin },
        { provide: PLAN_DEPS, useValue: plan },
        { provide: ACCESS_POOL, useValue: pool },
        AccessService,
        AccessGuard,
        { provide: APP_GUARD, useExisting: AccessGuard },
        { provide: APP_FILTER, useClass: AuthErrorFilter },
        { provide: APP_FILTER, useClass: EntitlementErrorFilter },
        AccessPoolShutdown,
      ],
    };
  }
}

@Injectable()
class AccessPoolShutdown implements OnModuleDestroy {
  constructor(@Inject(ACCESS_POOL) private readonly pool: Pool) {}

  onModuleDestroy(): Promise<void> {
    return this.pool.end();
  }
}
