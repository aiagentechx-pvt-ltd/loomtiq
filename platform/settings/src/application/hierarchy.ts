import type { AppDatabase } from '@loomtiq/db';
import { AuthError, AuthErrorCode } from '@loomtiq/auth';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { TENANT_LEVEL, type GroupRegistry } from '../domain/group';
import type { ChainLink } from '../domain/resolve';

export interface HierarchyNode {
  readonly id: string;
  /** A level name the product owns, such as `company` or `branch`. Platform treats it as opaque. */
  readonly level: string;
  /** A hidden default unit fills an unused level. It holds no values and is never offered. */
  readonly hidden: boolean;
  readonly name?: string | null;
}

/**
 * How platform reads the product's organisation. The product implements it. Platform never imports
 * the org module.
 */
export interface HierarchyPort {
  /** The unit, then its parent, up to the root, as they were on `asOf` (YYYY-MM-DD). Empty when unknown. */
  pathAsOf(tx: AppDatabase, unitId: string, asOf: string): Promise<readonly HierarchyNode[]>;
  /** The business date of the unit at `at` (root rule 4). */
  today(tx: AppDatabase, unitId: string, at: Date): Promise<string>;
}

export interface SettingsDeps {
  readonly registry: GroupRegistry;
  readonly hierarchy: HierarchyPort;
}

export interface Target extends ChainLink {
  readonly name: string | null;
}

/** Tenant first, then each unit down to the target. `unitId` null is the tenant itself. */
export type Chain = readonly Target[];

export function utcDate(at: Date): string {
  return at.toISOString().slice(0, 10);
}

export async function todayFor(
  tx: AppDatabase,
  deps: SettingsDeps,
  unitId: string | null,
  at: Date,
): Promise<string> {
  return unitId === null ? utcDate(at) : deps.hierarchy.today(tx, unitId, at);
}

/**
 * The chain from the tenant to the target on `asOf`. A unit the hierarchy does not know, or a
 * hidden one, is not found, so a unit of another tenant looks the same.
 */
export async function chainFor(
  tx: AppDatabase,
  deps: SettingsDeps,
  tenantId: string,
  unitId: string | null,
  asOf: string,
): Promise<Chain> {
  const tenant: Target = { level: TENANT_LEVEL, unitId: tenantId, name: null };
  if (unitId === null) {
    return [tenant];
  }
  const path = await deps.hierarchy.pathAsOf(tx, unitId, asOf);
  const own = path[0];
  if (!own || own.id !== unitId || own.hidden) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  const units = path
    .filter((node) => !node.hidden)
    .reverse()
    .map((node): Target => ({ level: node.level, unitId: node.id, name: node.name ?? null }));
  return [tenant, ...units];
}

/**
 * Whether the caller's assignment covers the target: corporate covers everything, the tenant
 * included. A company, regional or branch assignment covers its own unit and every unit below it.
 */
export function inAssignment(auth: VerifiedAuthContext, chain: Chain): boolean {
  const assignment = auth.assignment;
  if (assignment.level === 'corporate') {
    return true;
  }
  const anchor =
    assignment.level === 'company'
      ? assignment.companyId
      : assignment.level === 'branch'
        ? assignment.branchId
        : assignment.unitId;
  return chain.some((link) => link.level !== TENANT_LEVEL && link.unitId === anchor);
}

export function assertInAssignment(auth: VerifiedAuthContext, chain: Chain): void {
  if (!inAssignment(auth, chain)) {
    throw new AuthError(AuthErrorCode.outsideScope, 'The scope is outside your assignment.');
  }
}
