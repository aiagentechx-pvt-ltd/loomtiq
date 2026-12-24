import type { AppDatabase } from '@loomtiq/db';
import { addDecimal, compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import type { WriteStamp } from '@loomtiq/write';
import { lockBalances, type LockedBalance } from '../infra/balance-repository';
import {
  changeBalances,
  increaseBalances,
  lockOrCreateBalances,
  type BalanceChange,
} from '../infra/posting.sql-escape';

const NOTHING = '0';
const NO_BALANCE: LockedBalance = { onHand: NOTHING, reserved: NOTHING };

export interface BalanceSession {
  readonly tx: AppDatabase;
  readonly stamp: WriteStamp;
}

/** What one line does to the balance of one stock key. */
export interface BalanceStep {
  readonly stockKeyId: string;
  /** Added to on-hand; negative when stock leaves the key. A decimal string in the base unit. */
  readonly onHandChange: string;
  /** Added to the reserved quantity; negative when a hold is let go. */
  readonly reservedChange: string;
  /** Called with the balance the earlier steps left, when that balance does not cover this step. */
  readonly refuse: (balance: LockedBalance) => never;
}

type KeyTotal = Omit<BalanceChange, 'stockKeyId'>;

const NO_CHANGE: KeyTotal = { onHandChange: NOTHING, reservedChange: NOTHING, lineCount: 0 };

function isNegative(quantity: string): boolean {
  return compareDecimal(quantity, NOTHING) < 0;
}

function addsStock(step: BalanceStep): boolean {
  return compareDecimal(step.onHandChange, NOTHING) > 0;
}

/** The one statement that only adds writes on-hand alone: a change of holds would be lost in it. */
function onlyAddsStock(step: BalanceStep): boolean {
  return addsStock(step) && compareDecimal(step.reservedChange, NOTHING) === 0;
}

/** On-hand stock that no reservation holds. */
export function freeOf(balance: LockedBalance): string {
  return subtractDecimal(balance.onHand, balance.reserved);
}

/** Stock key order, the lock order of every posting; steps on one key keep the order given. */
function inKeyOrder<Step extends { readonly stockKeyId: string }>(steps: readonly Step[]): Step[] {
  return [...steps].sort((left, right) => left.stockKeyId.localeCompare(right.stockKeyId));
}

/** Only what a step lowers is checked: stock added to a key below zero is never refused. */
function isCovered(step: BalanceStep, after: LockedBalance): boolean {
  const lowersFree = isNegative(subtractDecimal(step.onHandChange, step.reservedChange));
  if (lowersFree && isNegative(freeOf(after))) {
    return false;
  }
  return !(isNegative(step.reservedChange) && isNegative(after.reserved));
}

/** Sums the steps per key; `steps` are in key order, and so are the totals. */
function totalsOf(
  steps: readonly Pick<BalanceStep, 'stockKeyId' | 'onHandChange' | 'reservedChange'>[],
): ReadonlyMap<string, KeyTotal> {
  const totals = new Map<string, KeyTotal>();
  for (const step of steps) {
    const earlier = totals.get(step.stockKeyId) ?? NO_CHANGE;
    totals.set(step.stockKeyId, {
      onHandChange: addDecimal(earlier.onHandChange, step.onHandChange),
      reservedChange: addDecimal(earlier.reservedChange, step.reservedChange),
      lineCount: earlier.lineCount + 1,
    });
  }
  return totals;
}

/** Refuses the first step, in the order given, that the locked balances do not cover. */
function refuseUncovered(
  steps: readonly BalanceStep[],
  locked: ReadonlyMap<string, LockedBalance>,
): void {
  const balances = new Map(locked);
  for (const step of steps) {
    const before = balances.get(step.stockKeyId) ?? NO_BALANCE;
    const after = {
      onHand: addDecimal(before.onHand, step.onHandChange),
      reserved: addDecimal(before.reserved, step.reservedChange),
    };
    if (!isCovered(step, after)) {
      step.refuse(before);
    }
    balances.set(step.stockKeyId, after);
  }
}

function writerOf(session: BalanceSession, branchId: string) {
  const { tenantId, actorId, at } = session.stamp;
  return { tenantId, branchId, actorId, at };
}

/**
 * Takes the balance locks of a command that has work to do before it changes them. A key with no
 * balance row gets one of zero. `changeBalancesTogether` locks the same keys again later; that never
 * waits, because this transaction already holds them.
 */
export async function lockBalancesFirst(
  session: BalanceSession,
  branchId: string,
  stockKeyIds: readonly string[],
): Promise<void> {
  await lockOrCreateBalances(session.tx, {
    ...writerOf(session, branchId),
    stockKeyIds: [...new Set(stockKeyIds)],
  });
}

/** Raises the keys in one statement, whose own row order is the lock order. */
async function increaseTotals(
  session: BalanceSession,
  branchId: string,
  totals: ReadonlyMap<string, KeyTotal>,
): Promise<void> {
  await increaseBalances(session.tx, {
    ...writerOf(session, branchId),
    rows: [...totals].map(([stockKeyId, { onHandChange, lineCount }]) => ({
      stockKeyId,
      qtyBase: onHandChange,
      lineCount,
    })),
  });
}

/**
 * Raises every named key in one statement, for a posting that only adds stock. Lines on the same
 * key are summed, and the keys go in stock key order, the lock order of every posting.
 */
export async function increaseBalancesTogether(
  session: BalanceSession,
  branchId: string,
  increases: readonly { readonly stockKeyId: string; readonly qtyBase: string }[],
): Promise<void> {
  const steps = increases.map(({ stockKeyId, qtyBase }) => ({
    stockKeyId,
    onHandChange: qtyBase,
    reservedChange: NOTHING,
  }));
  await increaseTotals(session, branchId, totalsOf(inKeyOrder(steps)));
}

/**
 * Applies every step with one lock, one read and one update, whatever their number. The locks come
 * first and in stock key order, so racing commands wait for each other instead of deadlocking; the
 * steps are then checked one by one against the locked balances. Steps that only add stock need no
 * check, so one statement does them. Steps that only take or hold make no balance row: a key without
 * one has nothing to take, and the step is refused.
 */
export async function changeBalancesTogether(
  session: BalanceSession,
  branchId: string,
  steps: readonly BalanceStep[],
): Promise<void> {
  if (steps.length === 0) {
    return;
  }
  const ordered = inKeyOrder(steps);
  const totals = totalsOf(ordered);
  if (ordered.every(onlyAddsStock)) {
    await increaseTotals(session, branchId, totals);
    return;
  }
  const stockKeyIds = [...totals.keys()];
  if (ordered.some(addsStock)) {
    await lockBalancesFirst(session, branchId, stockKeyIds);
  }
  refuseUncovered(ordered, await lockBalances(session.tx, { branchId, stockKeyIds }));
  await changeBalances(session.tx, {
    ...writerOf(session, branchId),
    rows: [...totals].map(([stockKeyId, total]) => ({ stockKeyId, ...total })),
  });
}
