import type { UnitMappings } from '@loomtiq/contracts';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { findUnitMappings } from '../infra/unit-mapping-repository';
import { connectionInScope, type IntegrationReadCaller } from './read-connections';

/** The unit mappings in force on a connection. Version 0 means that none was saved. */
export function readUnitMappings(
  caller: IntegrationReadCaller,
  connectionId: string,
): Promise<UnitMappings> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const { unitMappingsVersion: version } = await connectionInScope(tx, connectionId);
    const rows = await findUnitMappings(tx, { connectionId, setVersion: version });
    // An empty set has no row that names who saved it.
    const [first] = rows;
    return {
      connectionId,
      version,
      savedBy: first ? { id: first.savedById, name: first.savedByName } : null,
      savedAt: first?.savedAt.toISOString() ?? null,
      rows: rows.map(({ unitCode, externalUnitCode, decimals }) => ({
        unit: unitCode,
        externalUnitCode,
        decimals,
      })),
    };
  });
}
