import type { AppDatabase } from '@loomtiq/db';
import type { ResolvedScope } from '@loomtiq/tenancy';
import { findConnectionOfBranch } from '../infra/connection-queries';
import { findUnitMappings } from '../infra/unit-mapping-repository';
import { assertBranchInScope } from './connections';
import type { IntegrationPorts, LoomtiqUnit } from './ports';

/** How many decimals a quantity in one unit may have where it is entered. */
export type EntryDecimalsLimit =
  /** The branch has no connection: this module sets no limit. */
  | { readonly kind: 'not_connected' }
  /** The external system has no code for the unit, so the quantity could never be sent: refuse it. */
  | { readonly kind: 'unit_not_mapped' }
  | { readonly kind: 'limit'; readonly decimals: number };

/** One unit's limit once its branch is connected. */
function limitOf(
  unit: LoomtiqUnit | undefined,
  externalDecimals: ReadonlyMap<string, number>,
): EntryDecimalsLimit {
  const external = unit && externalDecimals.get(unit.code);
  if (unit === undefined || external === undefined) {
    return { kind: 'unit_not_mapped' };
  }
  return { kind: 'limit', decimals: Math.min(unit.decimals, external) };
}

/**
 * The limit of each asked unit in a branch, by the code as asked. A paused connection limits too,
 * because what is entered during the pause is sent later. It checks no permission: whoever enters a
 * quantity needs it, and it runs in their transaction. It needs the scope of that transaction: a
 * branch outside it is refused, because its connection is hidden and would look like none.
 */
export async function entryDecimalsLimits(
  ports: Pick<IntegrationPorts, 'loomtiqUnits'>,
  tx: AppDatabase,
  asked: {
    readonly scope: ResolvedScope;
    readonly branchId: string;
    readonly unitCodes: readonly string[];
  },
): Promise<ReadonlyMap<string, EntryDecimalsLimit>> {
  const { scope, branchId, unitCodes } = asked;
  assertBranchInScope(scope, branchId);
  const connection = await findConnectionOfBranch(tx, branchId);
  if (!connection) {
    return new Map(unitCodes.map((code) => [code, { kind: 'not_connected' }]));
  }
  const mappings = await findUnitMappings(tx, {
    connectionId: connection.id,
    setVersion: connection.unitMappingsVersion,
  });
  const externalDecimals = new Map(mappings.map((row) => [row.unitCode, row.decimals]));
  const units = await ports.loomtiqUnits(tx, unitCodes);
  return new Map(unitCodes.map((code) => [code, limitOf(units.get(code), externalDecimals)]));
}
