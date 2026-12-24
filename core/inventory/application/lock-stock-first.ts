import type { ChangeStatusCommand } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { ensureVirtualLocation } from '../infra/location-repository';
import {
  findStockKeys,
  internStockKeysInOrder,
  type StockKeyRecord,
} from '../infra/stock-key-repository';
import { lockBalancesFirst, type BalanceSession } from './balance-changes';
import { lockAndReadUnitContents, refuseChangedTrees } from './handling-unit-contents';
import { dimensionsWithLocation } from './move-stock';
import { lockMovingKeys, UNITS_CHANGED, type UnitNamedByLine } from './post-handling-unit-move';
import { dimensionsWithStatus } from './post-status-change';

/*
 * For a command that posts more than once. Each function takes every lock its postings will take, in
 * the order of one posting: handling units, new stock keys, then balances in stock key id order. A
 * later posting that took its own could hold what another command waits for (ADR-0029 D5). One gap
 * stays for a count and a status change: a unit nested elsewhere just before its lock is taken.
 */

/**
 * The stored keys of this branch. The postings check their lines themselves, so a key of another
 * branch, or one that does not exist, is left out here and refused there.
 */
async function findKeysHere(
  tx: AppDatabase,
  branchId: string,
  stockKeyIds: readonly string[],
): Promise<StockKeyRecord[]> {
  const found = await findStockKeys(tx, [...new Set(stockKeyIds)]);
  return [...found.values()].filter((key) => key.branchId === branchId);
}

/**
 * Call before the first posting of a dispatch that ships whole units and loose stock: takes every lock
 * both postings need. Refuses a unit that was nested elsewhere meanwhile.
 */
export async function lockStockToShip(
  session: BalanceSession,
  stock: {
    readonly branchId: string;
    readonly stockKeyIds: readonly string[];
    readonly handlingUnitIds: readonly string[];
  },
): Promise<void> {
  const { tx, stamp } = session;
  const { branchId } = stock;
  const trees = await lockAndReadUnitContents(tx, stock.handlingUnitIds);
  await refuseChangedTrees(tx, trees, { field: 'lines', message: UNITS_CHANGED });
  const customerId = await ensureVirtualLocation(tx, stamp, { branchId, type: 'customer' });
  const keys = await findKeysHere(tx, branchId, stock.stockKeyIds);
  await internStockKeysInOrder(
    tx,
    stamp,
    keys.map((key) => dimensionsWithLocation(key, customerId)),
  );
  await lockBalancesFirst(
    session,
    branchId,
    keys.map((key) => key.id),
  );
}

/**
 * Call before the first batch of a count that posts its variances in several: takes every lock all
 * batches need. Only a key that gains stock locks its unit.
 */
export async function lockStockToAdjust(
  session: BalanceSession,
  branchId: string,
  adjusted: readonly { readonly key: StockKeyRecord; readonly gainsStock: boolean }[],
): Promise<void> {
  const { tx, stamp } = session;
  const adjustmentId = await ensureVirtualLocation(tx, stamp, { branchId, type: 'adjustment' });
  const unitIds = adjusted.flatMap(({ key, gainsStock }) =>
    gainsStock ? (key.handlingUnitId ?? []) : [],
  );
  await lockAndReadUnitContents(tx, [...new Set(unitIds)]);
  await internStockKeysInOrder(
    tx,
    stamp,
    adjusted.map(({ key }) => dimensionsWithLocation(key, adjustmentId)),
  );
  await lockBalancesFirst(
    session,
    branchId,
    adjusted.map(({ key }) => key.id),
  );
}

/** Call before the first of several status changes in one command: takes every lock all of them need. */
export async function lockStockToChangeStatus(
  session: BalanceSession,
  branchId: string,
  lines: ChangeStatusCommand['lines'],
): Promise<void> {
  const { tx, stamp } = session;
  const keys = await findKeysHere(
    tx,
    branchId,
    lines.map((line) => line.stockKeyId),
  );
  const keyById = new Map(keys.map((key) => [key.id, key]));
  const changed = lines.flatMap((line) => {
    const key = keyById.get(line.stockKeyId);
    return key === undefined ? [] : [dimensionsWithStatus(key, line)];
  });
  const unitIds = keys.flatMap((key) => key.handlingUnitId ?? []);
  await lockAndReadUnitContents(tx, [...new Set(unitIds)]);
  const changedKeyIds = await internStockKeysInOrder(tx, stamp, changed);
  await lockBalancesFirst(session, branchId, [...keyById.keys(), ...changedKeyIds.values()]);
}

/**
 * Call before an issue of whole units that may also let go of the holds on `heldKeyIds`: takes every
 * lock both steps need.
 */
export async function lockStockToIssueUnits(
  session: BalanceSession,
  issue: {
    readonly branchId: string;
    readonly lines: readonly UnitNamedByLine[];
    readonly toLocationId: string;
    readonly heldKeyIds: readonly string[];
  },
): Promise<void> {
  const { tx, stamp } = session;
  const { branchId, toLocationId } = issue;
  const { moving } = await lockMovingKeys(tx, issue.lines, branchId);
  const keys = await findKeysHere(
    tx,
    branchId,
    moving.map(({ content }) => content.stockKeyId),
  );
  const issuedKeyIds = await internStockKeysInOrder(
    tx,
    stamp,
    keys.map((key) => dimensionsWithLocation(key, toLocationId)),
  );
  await lockBalancesFirst(session, branchId, [
    ...keys.map((key) => key.id),
    ...issuedKeyIds.values(),
    ...issue.heldKeyIds,
  ]);
}
