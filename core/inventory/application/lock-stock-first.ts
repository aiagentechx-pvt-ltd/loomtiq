import type { ChangeStatusCommand, ProductionReportCommand } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { StockKeyDimensions } from '../domain/stock-key';
import { findHandlingUnits } from '../infra/handling-unit-repository';
import { ensureVirtualLocation, findLocations } from '../infra/location-repository';
import { lockMaterialRequests } from '../infra/material-request-repository';
import { lockReservationsOfRequest } from '../infra/reservation-repository';
import {
  findStockKeys,
  internStockKeysInOrder,
  requireInternedKeyId,
  type StockKeyRecord,
} from '../infra/stock-key-repository';
import { lockBalancesFirst, type BalanceSession } from './balance-changes';
import { lockAndReadUnitContents, refuseChangedTrees } from './handling-unit-contents';
import { dimensionsWithLocation } from './move-stock';
import { lockMovingKeys, UNITS_CHANGED, type UnitNamedByLine } from './post-handling-unit-move';
import { dimensionsWithStatus } from './post-status-change';
import { isOpen } from './release-reservations';
import { readStoredOutput } from './stored-output';

/*
 * For a command that posts more than once. Each function takes every lock its postings will take, in
 * the order of one posting: handling units, new stock keys, then balances in stock key id order. A
 * later posting that took its own could hold what another command waits for (ADR-0029 D5). One gap
 * stays for a count and a status change: a unit nested elsewhere just before its lock is taken.
 * `lockStockToProduce` also locks a material request and its holds first, and names its own gaps.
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

interface LooseMove {
  readonly stockKeyId: string;
  readonly toLocationId: string;
}

interface UnitMove extends UnitNamedByLine {
  readonly toLocationId: string;
}

/** What a command moves to a production place, consumes there and brings in, over all its postings. */
export interface StockToProduce {
  readonly branchId: string;
  /** The request whose holds an issue lets go. */
  readonly materialRequestId: string | null;
  /** Loose stock that is issued or transferred. */
  readonly moved: readonly LooseMove[];
  /** Whole units that are issued or transferred. */
  readonly movedUnits: readonly UnitMove[];
  /** Stock that is consumed where it lies already. What the command moves need not be named again. */
  readonly consumedKeyIds: readonly string[];
  /** The produced lines of every production report. */
  readonly produced: ProductionReportCommand['produced'];
}

/**
 * Locks the units that move and the stored units that take output in one id order, then reads what
 * moves in the first. Refuses a unit that was nested elsewhere meanwhile, and a unit that moves and
 * is unknown or of another branch.
 */
async function lockUnitsToProduce(
  tx: AppDatabase,
  stock: StockToProduce,
  outputUnitIds: readonly string[],
): Promise<LooseMove[]> {
  const { branchId, movedUnits } = stock;
  const named = await findHandlingUnits(
    tx,
    movedUnits.map((move) => move.handlingUnitId),
  );
  const movedHere = [...named.values()].filter((unit) => unit.branchId === branchId);
  const trees = await lockAndReadUnitContents(tx, [
    ...movedHere.map((unit) => unit.id),
    ...outputUnitIds,
  ]);
  await refuseChangedTrees(tx, trees, { field: 'lines', message: UNITS_CHANGED });
  const { moving } = await lockMovingKeys(tx, movedUnits, branchId);
  return moving.map(({ content, line }) => ({
    stockKeyId: content.stockKeyId,
    toLocationId: line.toLocationId,
  }));
}

async function lockRequestAndHolds(tx: AppDatabase, materialRequestId: string | null) {
  if (materialRequestId === null) return [];
  await lockMaterialRequests(tx, [materialRequestId]);
  return lockReservationsOfRequest(tx, materialRequestId);
}

/** The keys the moved stock gets at its new place; a place of another branch is left out. */
async function keysAfterMove(
  tx: AppDatabase,
  keys: readonly StockKeyRecord[],
  moves: readonly LooseMove[],
): Promise<StockKeyDimensions[]> {
  const places = await findLocations(tx, [...new Set(moves.map((move) => move.toLocationId))]);
  const keyById = new Map(keys.map((key) => [key.id, key]));
  return moves.flatMap(({ stockKeyId, toLocationId }) => {
    const key = keyById.get(stockKeyId);
    return key !== undefined && places.get(toLocationId)?.branchId === key.branchId
      ? [dimensionsWithLocation(key, toLocationId)]
      : [];
  });
}

/**
 * Call before the first posting of a command that moves stock to a production place and reports
 * production there, in one report or more: takes every lock all of them need. A command that also
 * locks its own document locks the material requests that name it, then the document, then calls this.
 *
 * A produced lot or unit that is not stored yet is left out, with its stock key: the report makes
 * them, because only then are they checked and audited as new. If another command makes the same one
 * at that moment, or a count of the place it goes to is being opened, PostgreSQL can still end one of
 * the two; nothing of it is posted and it can be sent again.
 */
export async function lockStockToProduce(
  session: BalanceSession,
  stock: StockToProduce,
): Promise<void> {
  const { tx, stamp } = session;
  const { branchId, materialRequestId } = stock;
  const holds = await lockRequestAndHolds(tx, materialRequestId);
  // An issue of whole units that closes the request lets every open hold go.
  const openHolds = holds.filter((hold) => hold.branchId === branchId && isOpen(hold));
  const consumptionId = await ensureVirtualLocation(tx, stamp, { branchId, type: 'consumption' });
  const outputLocationId = await ensureVirtualLocation(tx, stamp, {
    branchId,
    type: 'production_output',
  });
  const output = await readStoredOutput(tx, { branchId, outputLocationId }, stock.produced);
  const unitContents = await lockUnitsToProduce(tx, stock, output.handlingUnitIds);
  const moves = [...stock.moved, ...unitContents];
  const keys = await findKeysHere(tx, branchId, [
    ...moves.map((move) => move.stockKeyId),
    ...stock.consumedKeyIds,
  ]);
  const moved = await keysAfterMove(tx, keys, moves);
  const consumed = keys.map((key) => dimensionsWithLocation(key, consumptionId));
  const idsByIdentity = await internStockKeysInOrder(tx, stamp, [
    ...moved,
    ...consumed,
    ...output.fromKeys,
    ...output.toKeys,
  ]);
  await lockBalancesFirst(session, branchId, [
    ...keys.map((key) => key.id),
    ...openHolds.map((hold) => hold.stockKeyId),
    ...[...moved, ...output.toKeys].map((key) => requireInternedKeyId(idsByIdentity, key)),
  ]);
}
