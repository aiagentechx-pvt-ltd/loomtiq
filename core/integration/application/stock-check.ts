import { permissionKey, type PermissionDefinition } from '@loomtiq/auth';
import {
  integrationOperationErrors,
  runStockCheckSchema,
  type StockCheck,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { refuseUniqueViolation, type CommandDefinition } from '@loomtiq/write';
import { z } from 'zod';
import { reconciliationSave, stockCheckSave } from '../domain/permissions';
import { compareStock } from '../domain/stock-comparison';
import { findConnection } from '../infra/connection-queries';
import type { ConnectionRow } from '../infra/connection-repository';
import { CHECK_ITEM_LOCATION_INDEX } from '../infra/reconciliation-schema';
import { insertStockCheck, type NewStockCheck } from '../infra/stock-check-repository';
import {
  findLatestStockSnapshot,
  findStockSnapshotLines,
} from '../infra/stock-snapshot-repository';
import { connectionNotFound } from './connections';
import type { IntegrationPorts } from './ports';
import { IntegrationRefusal } from './refusal';

/**
 * A posting is stamped when it starts and seen by others when it ends, and the two systems' clocks
 * differ. A change this long before the file was read may therefore be missing from the file.
 * The text `integration.reconcile.inFlightNote` names these 10 minutes too.
 */
const IN_FLIGHT_MARGIN_MS = 10 * 60 * 1000;

const stockCheckCommandSchema = runStockCheckSchema.extend({ connectionId: z.uuid() });
const stockCheckResultSchema = z.object({ commandId: z.uuid(), checkId: z.uuid() });

type StockCheckCommand = CommandDefinition<
  z.infer<typeof stockCheckCommandSchema>,
  z.infer<typeof stockCheckResultSchema>
>;
type StockCheckRow = StockCheck['rows'][number];
type StockCheckPorts = Pick<IntegrationPorts, 'stockTotals'>;

/**
 * The database checks of `stock_check_line` want no quantity here on an `only_there` line, and one
 * spelling of the unit on a line with a difference. The comparison ignores its case.
 */
function listedRow(row: StockCheckRow): StockCheckRow {
  if (row.result === 'only_there') return { ...row, here: null, difference: null };
  const { there, difference } = row;
  if (there === null || difference === null) return row;
  return { ...row, there: { ...there, unit: difference.unit } };
}

/** The connection's latest stock file against the stock of its branch. */
async function compareLatestFile(
  tx: AppDatabase,
  { ports, connection }: { readonly ports: StockCheckPorts; readonly connection: ConnectionRow },
): Promise<Pick<NewStockCheck, 'snapshotId' | 'totals' | 'rows'>> {
  const file = await findLatestStockSnapshot(tx, connection.id);
  if (!file) {
    throw new IntegrationRefusal(integrationOperationErrors.noSnapshot, [
      { field: 'connectionId', detail: connection.name },
    ]);
  }
  const there = await findStockSnapshotLines(tx, file.id);
  const inFlightAfter = new Date(file.takenAt.getTime() - IN_FLIGHT_MARGIN_MS);
  const here = await ports.stockTotals(tx, {
    branchId: connection.branchId,
    zeroTotalsChangedAfter: inFlightAfter,
  });
  const { totals, rows } = compareStock({ here, there, inFlightAfter });
  return { snapshotId: file.id, totals, rows: rows.map(listedRow) };
}

/** The database can see two codes as one where the comparison does not, as in an import. */
function refuseCodesReadAsOne({ name }: ConnectionRow): never {
  throw new IntegrationRefusal(integrationOperationErrors.snapshotRowRepeated, [
    { field: 'connectionId', detail: `${name}: two codes differ only in one letter's form` },
  ]);
}

function stockCheckCommand(
  ports: StockCheckPorts,
  {
    name,
    permission,
    trigger,
  }: {
    readonly name: string;
    readonly permission: PermissionDefinition;
    readonly trigger: StockCheck['trigger'];
  },
): StockCheckCommand {
  return {
    module: 'integration',
    name,
    permission: { kind: 'catalogue', key: permissionKey(permission) },
    schema: stockCheckCommandSchema,
    resultSchema: stockCheckResultSchema,
    commandId: (input) => input.commandId,
    handle: async ({ tx, input: { commandId, connectionId }, stamp }) => {
      const connection = await findConnection(tx, connectionId);
      if (!connection) throw connectionNotFound(connectionId);
      const { branchId } = connection;
      const comparison = await compareLatestFile(tx, { ports, connection });
      const { snapshotId, totals } = comparison;

      const insert = insertStockCheck(tx, {
        branchId,
        connectionId,
        trigger,
        stamp,
        ...comparison,
      });
      const checkId = await refuseUniqueViolation(insert, {
        constraint: CHECK_ITEM_LOCATION_INDEX,
        refuse: () => refuseCodesReadAsOne(connection),
      });
      return {
        result: { commandId, checkId },
        auditedRows: [
          {
            entity: 'stock_check',
            entityId: checkId,
            action: 'insert',
            branchId,
            fields: [
              { field: 'connection_id', after: connectionId },
              { field: 'snapshot_id', after: snapshotId },
              { field: 'trigger', after: trigger },
              { field: 'compared', after: totals.compared },
              { field: 'matched', after: totals.matched },
            ],
          },
        ],
      };
    },
  };
}

/** A person's check of a connection's latest stock file. */
export const runStockCheckCommand = (ports: StockCheckPorts): StockCheckCommand =>
  stockCheckCommand(ports, {
    name: 'run_stock_check',
    permission: reconciliationSave,
    trigger: 'person',
  });

/** The daily check, for the host's worker. Its key is internal, so no person can run it. */
export const scheduledStockCheckCommand = (ports: StockCheckPorts): StockCheckCommand =>
  stockCheckCommand(ports, {
    name: 'run_scheduled_stock_check',
    permission: stockCheckSave,
    trigger: 'scheduled',
  });
