import { hasFeature } from '@loomtiq/entitlements';
import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ScopeAssignment, ScopeResolver } from '@loomtiq/tenancy';
import { withAccessTransaction } from '../infra/transaction';

/**
 * Which plan feature each module belongs to (ADR-0020 layer 2). The map lives here, not
 * in the platform: `@loomtiq/entitlements` knows feature keys and nothing about modules.
 */
export const CORE_FEATURE = 'core';
export const OPERATIONS_FEATURE = 'food-ops';
/** On its own, because a tenant that only stores and sells leaves it out (ADR-0039 D7). */
export const PRODUCTION_FEATURE = 'production';

export const CORE_MODULES = ['access', 'master-data', 'workforce', 'audit', 'support'] as const;
/** Operational modules, named as they are added. An unnamed module still lands here by default. */
export const OPERATIONS_MODULES: readonly string[] = [
  'inventory',
  'purchasing',
  'quality',
  'gate',
  'shipping',
  'labelling',
  'integration',
];
export const PRODUCTION_MODULES: readonly string[] = ['production'];

/**
 * A module that is not named above is an operational one, so a new module is behind the paid
 * edition until someone decides otherwise. A test asserts that every module in the catalogue is
 * covered on purpose, not by this fallback.
 */
export function featureForModule(module: string): string {
  if (PRODUCTION_MODULES.includes(module)) {
    return PRODUCTION_FEATURE;
  }
  return (CORE_MODULES as readonly string[]).includes(module) ? CORE_FEATURE : OPERATIONS_FEATURE;
}

/** True when the module is named in one of the lists above, not caught by the fallback. */
export function isModuleMapped(module: string): boolean {
  return (
    (CORE_MODULES as readonly string[]).includes(module) ||
    OPERATIONS_MODULES.includes(module) ||
    PRODUCTION_MODULES.includes(module)
  );
}

/** The modules the plan can never hide: the administration screens that fix a plan problem. */
const ALWAYS_REACHABLE = new Set<string>(['access']);

export function isModuleExempt(module: string): boolean {
  return ALWAYS_REACHABLE.has(module);
}

/** The module a permission key belongs to: its first segment (`module.screen.action`). */
export function moduleOfKey(key: string): string {
  return key.split('.')[0] ?? key;
}

/** Every module the catalogue registers, and the feature that covers it. */
export function catalogueModules(catalogue: PermissionCatalogue): Map<string, string> {
  const modules = new Map<string, string>();
  for (const item of catalogue.list()) {
    modules.set(item.module, featureForModule(item.module));
  }
  return modules;
}

export interface ModulePlanDeps {
  /** The product the tenant's plan is kept under. The host names it. */
  readonly productKey: string;
  readonly db: AppDatabase;
  readonly resolver: ScopeResolver;
}

/**
 * The features of `modules` that the tenant's plan includes, read inside the caller's own scoped
 * transaction. One read of the plan row per distinct feature (at most three). A plan that is
 * suspended or expired still lists its features: it only blocks new users and sites (ADR-0019 E1).
 */
export async function allowedFeaturesIn(
  tx: AppDatabase,
  productKey: string,
  modules: Iterable<string>,
): Promise<Set<string>> {
  const wanted = new Set<string>();
  for (const module of modules) {
    if (!isModuleExempt(module)) {
      wanted.add(featureForModule(module));
    }
  }
  const allowed = new Set<string>();
  for (const feature of wanted) {
    if (await hasFeature(tx, productKey, feature)) {
      allowed.add(feature);
    }
  }
  return allowed;
}

/** `allowedFeaturesIn` in the user's own scoped transaction. */
export async function allowedFeatures(
  deps: ModulePlanDeps,
  identity: { tenantId: string; userId: string },
  assignment: ScopeAssignment | undefined,
  modules: Iterable<string>,
): Promise<Set<string>> {
  return withAccessTransaction(
    deps.db,
    identity,
    deps.resolver,
    (tx) => allowedFeaturesIn(tx, deps.productKey, modules),
    assignment ? { assignment } : undefined,
  );
}

export function moduleAllowed(module: string, allowed: ReadonlySet<string>): boolean {
  return isModuleExempt(module) || allowed.has(featureForModule(module));
}

export interface ModuleNotInPlanBody {
  readonly code: 'ENT-003';
  readonly message: string;
  readonly kind: 'module';
  readonly module: string;
  readonly feature: string;
}

/** A request to a module the customer's plan does not include. It is a 403: the plan, not a limit, refuses it. */
export class ModuleNotInPlanError extends Error {
  readonly status = 403;
  readonly code = 'ENT-003';

  constructor(
    readonly module: string,
    readonly feature: string,
  ) {
    super('This module is not included in your plan.');
    this.name = 'ModuleNotInPlanError';
  }

  toBody(): ModuleNotInPlanBody {
    return {
      code: 'ENT-003',
      message: this.message,
      kind: 'module',
      module: this.module,
      feature: this.feature,
    };
  }
}
