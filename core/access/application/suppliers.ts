import type { AppDatabase } from '@loomtiq/db';
import { hasFeature } from '@loomtiq/entitlements';

/** A supplier as the port returns it. */
export interface SupplierParty {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly active: boolean;
}

/** What a signed-in supplier user's principal and menu carry of its supplier. */
export type SupplierIdentity = Omit<SupplierParty, 'active'>;

/**
 * Suppliers stay behind this port. The access module does not import the module that owns parties.
 * Both reads run under the transaction's row-level security and return null for a party that is not
 * a supplier. The host wires it; without it every supplier user is refused (fail closed).
 */
export interface SupplierDirectory {
  /** The supplier a party is, or null when the party is unknown or not a supplier. */
  supplierOf(tx: AppDatabase, partyId: string): Promise<SupplierParty | null>;
  /**
   * The supplier with this code, or null. A login ID `<code>.<name>` names a supplier by its code.
   * The code matches ignoring case, as IAM compares login IDs (ADR-0031 D4, Q20).
   */
  supplierByCode(tx: AppDatabase, code: string): Promise<SupplierParty | null>;
}

/** The host's lists. Access names no purchasing key. */
export interface SupplierPortal {
  /** Permission keys a supplier user's menu may show. */
  readonly routeKeys: readonly string[];
  /** Permission keys a supplier role may hold. */
  readonly roleKeys: readonly string[];
}

/** The existing plan feature that sells the portal (ADR-0031 Q21). */
const PORTALS_FEATURE = 'portals';

/** The part of a login ID before its first dot, when it has a dot: the code a supplier login starts with. */
export function supplierCodeOf(loginId: string): string | null {
  const dot = loginId.indexOf('.');
  return dot > 0 ? loginId.slice(0, dot) : null;
}

/**
 * The supplier of a supplier user when it may sign in, else null: the port is wired, the user has a
 * supplier, the supplier is active, and the tenant's plan holds the portals feature.
 */
export async function activeSupplier(
  tx: AppDatabase,
  deps: { suppliers?: SupplierDirectory; productKey: string },
  user: { partyId: string | null },
): Promise<SupplierParty | null> {
  if (!deps.suppliers || user.partyId === null) {
    return null;
  }
  const supplier = await deps.suppliers.supplierOf(tx, user.partyId);
  if (!supplier?.active || !(await hasFeature(tx, deps.productKey, PORTALS_FEATURE))) {
    return null;
  }
  return supplier;
}
