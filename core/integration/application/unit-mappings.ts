import { permissionKey } from '@loomtiq/auth';
import {
  connectionResultSchema,
  integrationSetupErrors,
  integrationSetupMessages,
  saveUnitMappingsSchema,
  type SaveUnitMappingsInput,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type CommandDefinition,
} from '@loomtiq/write';
import { mappingSave } from '../domain/permissions';
import { updateConnection } from '../infra/connection-repository';
import { insertUnitMappings } from '../infra/unit-mapping-repository';
import { connectionAudit, unitMappingAudit } from './connection-audit';
import { lockedConnection, type ConnectionResult } from './connections';
import type { IntegrationPorts } from './ports';
import { IntegrationRefusal, type RefusedField } from './refusal';

type UnitMappingRows = SaveUnitMappingsInput['rows'];

const unitField = (index: number): string => `rows.${index}.unit`;

/** The rows with each unit written as the unit list writes it. */
async function rowsWithListedUnits(
  tx: AppDatabase,
  ports: Pick<IntegrationPorts, 'loomtiqUnits'>,
  rows: UnitMappingRows,
): Promise<UnitMappingRows> {
  const units = await ports.loomtiqUnits(
    tx,
    rows.map(({ unit }) => unit),
  );
  const listed: UnitMappingRows = [];
  const unknown: RefusedField[] = [];
  for (const [index, row] of rows.entries()) {
    const unit = units.get(row.unit);
    if (unit) {
      listed.push({ ...row, unit: unit.code });
    } else {
      unknown.push({ field: unitField(index), detail: row.unit });
    }
  }
  if (unknown.length > 0) {
    throw new IntegrationRefusal(integrationSetupErrors.unitUnknown, unknown);
  }
  return listed;
}

/** The contract compares units as written, so `KGM` and `kgm` are recognised as one unit only here. */
function assertMappedOnce(rows: UnitMappingRows): void {
  const units = rows.map(({ unit }) => unit);
  const repeated = units.flatMap((unit, index) => (units.indexOf(unit) < index ? [index] : []));
  if (repeated.length > 0) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: repeated.map((index) => ({
        field: unitField(index),
        message: integrationSetupMessages.unitRepeated,
      })),
    });
  }
}

/** Saves the whole set as a new version. The older versions stay, because deliveries name them. */
export function saveUnitMappingsCommand(options: {
  readonly ports: Pick<IntegrationPorts, 'loomtiqUnits'>;
}): CommandDefinition<SaveUnitMappingsInput, ConnectionResult> {
  return {
    module: 'integration',
    name: 'save_unit_mappings',
    permission: { kind: 'catalogue', key: permissionKey(mappingSave) },
    schema: saveUnitMappingsSchema,
    commandId: (input) => input.commandId,
    resultSchema: connectionResultSchema,
    handle: async ({ tx, input, stamp, actor }) => {
      const { commandId, connectionId, basedOnVersion } = input;
      const locked = await lockedConnection(tx, connectionId);
      const inForce = locked.unitMappingsVersion;
      if (inForce !== basedOnVersion) {
        throw new IntegrationRefusal(integrationSetupErrors.unitMappingsChanged, [
          { field: 'basedOnVersion', detail: `opened at ${basedOnVersion}, now ${inForce}` },
        ]);
      }
      const rows = await rowsWithListedUnits(tx, options.ports, input.rows);
      assertMappedOnce(rows);
      const setVersion = inForce + 1;
      const saved = await insertUnitMappings(tx, {
        connection: locked,
        setVersion,
        rows,
        savedBy: { id: actor.id, name: actor.label },
        stamp,
      });
      const version = await updateConnection(tx, locked, {
        values: { unitMappingsVersion: setVersion },
        stamp,
      });
      return {
        result: { commandId, connectionId, version },
        auditedRows: [
          connectionAudit(locked, {
            before: { unitMappingsVersion: inForce },
            after: { unitMappingsVersion: setVersion },
          }),
          ...saved.map(unitMappingAudit),
        ],
      };
    },
  };
}
