import type { StockCheck } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { DAY_MS } from '../domain/day';
import {
  findConnectionIdsDueForStockCheck,
  findLatestStockCheckId,
  findStockCheck,
  findStockCheckLines,
} from '../infra/stock-check-repository';
import { connectionInScope, type IntegrationReadCaller } from './read-connections';

type StockCheckReader = Omit<IntegrationReadCaller, 'ports'>;

const quantityOf = (value: string | null, unit: string | null) =>
  value === null || unit === null ? null : { value, unit };

async function stockCheckById(tx: AppDatabase, checkId: string): Promise<StockCheck> {
  const found = await findStockCheck(tx, checkId);
  if (!found) throw new Error(`Stock check ${checkId} is not in the caller's branches.`);
  const { check, snapshot } = found;
  const { compared, matched, mismatched, inFlight, unitDiffers, onlyHere, onlyThere } = check;
  const lines = await findStockCheckLines(tx, checkId);
  return {
    checkId,
    connectionId: check.connectionId,
    snapshot: {
      id: snapshot.id,
      takenAt: snapshot.takenAt.toISOString(),
      rowCount: snapshot.rowCount,
    },
    checkedAt: check.checkedAt.toISOString(),
    trigger: check.trigger,
    totals: { compared, matched, mismatched, inFlight, unitDiffers, onlyHere, onlyThere },
    rows: lines.map((line) => ({
      itemCode: line.itemCode,
      locationCode: line.locationCode,
      here: quantityOf(line.hereValue, line.hereUnit),
      there: quantityOf(line.thereValue, line.thereUnit),
      difference: quantityOf(line.differenceValue, line.hereUnit),
      result: line.result,
    })),
  };
}

/** A check that the caller has just run. */
export function readStockCheck(caller: StockCheckReader, checkId: string): Promise<StockCheck> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, (tx) =>
    stockCheckById(tx, checkId),
  );
}

/** The latest check of a connection, a person's or the daily one. Null when none ran yet. */
export function readLatestStockCheck(
  caller: StockCheckReader,
  connectionId: string,
): Promise<StockCheck | null> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    await connectionInScope(tx, connectionId);
    const checkId = await findLatestStockCheckId(tx, connectionId);
    return checkId === undefined ? null : stockCheckById(tx, checkId);
  });
}

/** For the host's worker: the connections with a stock file whose last check is a day old, or that have none. */
export function readConnectionsDueForStockCheck(
  caller: StockCheckReader,
  now: Date,
): Promise<string[]> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, (tx) =>
    findConnectionIdsDueForStockCheck(tx, new Date(now.getTime() - DAY_MS)),
  );
}
