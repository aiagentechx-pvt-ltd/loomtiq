import { permissionKey } from '@loomtiq/auth';
import {
  integrationOperationErrors,
  stockSnapshotFieldsSchema,
  stockSnapshotResultSchema,
  type StockSnapshotResult,
} from '@loomtiq/contracts';
import { refuseUniqueViolation, type CommandDefinition } from '@loomtiq/write';
import { z } from 'zod';
import { reconciliationSave } from '../domain/permissions';
import { findConnection } from '../infra/connection-queries';
import { SNAPSHOT_ITEM_LOCATION_INDEX } from '../infra/reconciliation-schema';
import { insertStockSnapshot } from '../infra/stock-snapshot-repository';
import { connectionNotFound } from './connections';
import { IntegrationRefusal } from './refusal';
import type { StockFile } from './stock-snapshot-parse';
import { stockSnapshotRequestSchema } from './stock-snapshot-request';

const importStockSnapshotSchema = stockSnapshotRequestSchema.extend({
  commandId: stockSnapshotFieldsSchema.shape.commandId,
  /** Stands for the file, so that a command id that is used again with another file is refused. */
  fileSha256: z.hash('sha256'),
});

type ImportStockSnapshotInput = z.infer<typeof importStockSnapshotSchema>;

function assertImportable(
  file: StockFile,
  { takenAt, now }: { readonly takenAt: Date; readonly now: Date },
): void {
  if (takenAt > now) {
    throw new IntegrationRefusal(integrationOperationErrors.takenAtInFuture, [
      { field: 'takenAt', detail: takenAt.toISOString() },
    ]);
  }
  if (file.issues.length > 0) {
    throw new IntegrationRefusal(integrationOperationErrors.snapshotInvalid, [
      { field: 'file', detail: `problems: ${file.issues.length}` },
    ]);
  }
}

/** Stores an uploaded stock file with its lines, once and for good. The same file twice is two files. */
export function importStockSnapshotCommand(
  file: StockFile,
): CommandDefinition<ImportStockSnapshotInput, StockSnapshotResult> {
  return {
    module: 'integration',
    name: 'import_stock_snapshot',
    permission: { kind: 'catalogue', key: permissionKey(reconciliationSave) },
    schema: importStockSnapshotSchema,
    resultSchema: stockSnapshotResultSchema,
    commandId: (input) => input.commandId,
    handle: async ({ tx, input, stamp, actor }) => {
      const { commandId, connectionId, fileName } = input;
      const connection = await findConnection(tx, connectionId);
      if (!connection) throw connectionNotFound(connectionId);
      const takenAt = new Date(input.takenAt);
      assertImportable(file, { takenAt, now: stamp.at });

      const { branchId } = connection;
      const insert = insertStockSnapshot(tx, {
        branchId,
        connectionId,
        takenAt,
        fileName,
        importedBy: { id: actor.id, name: actor.label },
        lines: file.rows,
        stamp,
      });
      // The database can see two codes as one where the parser does not, such as a dotted capital I.
      const snapshotId = await refuseUniqueViolation(insert, {
        constraint: SNAPSHOT_ITEM_LOCATION_INDEX,
        refuse: () => {
          throw new IntegrationRefusal(integrationOperationErrors.snapshotRowRepeated, [
            { field: 'file', detail: fileName },
          ]);
        },
      });
      return {
        result: { commandId, snapshotId, rowCount: file.rowCount },
        auditedRows: [
          {
            entity: 'stock_snapshot',
            entityId: snapshotId,
            action: 'insert',
            branchId,
            fields: [
              { field: 'connection_id', after: connectionId },
              { field: 'taken_at', after: takenAt.toISOString() },
              { field: 'file_name', after: fileName },
              { field: 'file_sha256', after: input.fileSha256 },
              { field: 'row_count', after: file.rowCount },
            ],
          },
        ],
      };
    },
  };
}
