import type { StockStateLabel } from '@loomtiq/contracts';
import { countingDatabase, type SeededUser, type TestDatabase } from '@loomtiq/testing';
import type { InventoryReadPorts, InventoryReader, StockStateRule } from '../../index';
import { ports } from './inventory-fixtures';

const stockReadLabels: readonly StockStateLabel[] = [
  { key: 'available', label: 'Available', tone: 'teal', order: 2 },
  { key: 'qc_pending', label: 'QC pending', tone: 'amber', order: 1 },
  { key: 'received', label: 'Received', tone: 'blue', order: 0 },
];

const stockReadRules: readonly StockStateRule[] = [
  { stateKey: 'qc_pending', statuses: ['quality_hold'], statusReasons: ['awaiting_qc'] },
  { stateKey: 'available', statuses: ['available'] },
  { stateKey: 'received', locationTypes: ['receiving'] },
];

export function stockReadPorts(
  labels: readonly StockStateLabel[] = stockReadLabels,
  rules: readonly StockStateRule[] = stockReadRules,
): InventoryReadPorts {
  return {
    unitCodes: ports.unitCodes,
    stockStates: () => ({ labels, rules }),
  };
}

export function stockReaderOf(database: TestDatabase, user: SeededUser): InventoryReader {
  return {
    db: database.app,
    auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    resolver: database.resolver,
    personNames: ports.personNames,
  };
}

/** A reader on its own pool whose database counts every statement it sends. */
export function countingReaderOf(
  database: TestDatabase,
  user: SeededUser,
): { reader: InventoryReader; statements: () => number; end: () => Promise<void> } {
  const counting = countingDatabase(database.appUrl, 2);
  return {
    reader: { ...stockReaderOf(database, user), db: counting.db },
    statements: counting.statements,
    end: counting.end,
  };
}
