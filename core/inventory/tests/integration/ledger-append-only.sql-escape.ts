import { ignoreAdminShutdown } from '@loomtiq/db';
import { Pool } from 'pg';

type LedgerTable = 'movement' | 'movement_line';
type Mutation = 'update' | 'delete';

function mutationSql(table: LedgerTable, statement: Mutation): string {
  if (statement === 'update') {
    if (table === 'movement') {
      return "update inventory.movement set note = 'changed'";
    }
    return "update inventory.movement_line set quantity_unit = 'changed'";
  }
  return `delete from inventory.${table}`;
}

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return '';
}

/** App or admin connection trying an update/delete; returns the SQLSTATE or null. */
export async function tryLedgerMutation(
  connectionString: string,
  table: LedgerTable,
  statement: Mutation,
): Promise<string | null> {
  const pool = ignoreAdminShutdown(new Pool({ connectionString, max: 1 }));
  try {
    await pool.query(mutationSql(table, statement));
    return null;
  } catch (error) {
    return errorCode(error);
  } finally {
    await pool.end();
  }
}
