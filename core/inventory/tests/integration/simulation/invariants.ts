import { eq } from 'drizzle-orm';
import { inventoryEventNames } from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { asUser, type SeededUser, type TestDatabase } from '@loomtiq/testing';
import { virtualLocationTypes } from '../../../domain/location-type';
import { outboxEvent } from '../../../infra/outbox-schema';
import { balance, location, movement, movementLine, stockKey } from '../../../infra/schema';

const virtualTypes = new Set<string>(virtualLocationTypes);
type Dec = ReturnType<typeof parseDecimal>;

type InvariantId = 'I1' | 'I2' | 'I3' | 'I5';

/** Names the invariant and the key or item that broke it (R16). */
export class InvariantBreach extends Error {
  constructor(
    readonly invariant: InvariantId,
    message: string,
  ) {
    super(`${invariant}: ${message}`);
    this.name = 'InvariantBreach';
  }
}

export interface KeyRow {
  readonly id: string;
  readonly itemId: string;
  readonly variantId: string | null;
  readonly locationId: string;
  readonly locationType: string;
}
export interface BalanceStripe {
  readonly stockKeyId: string;
  readonly qtyBase: string;
  readonly reservedBase: string;
}
export interface LineRow {
  readonly movementId: string;
  readonly fromStockKeyId: string;
  readonly toStockKeyId: string;
  readonly baseQuantity: string;
}
export interface MovementRow {
  readonly id: string;
  readonly reversalOf: string | null;
}

function addNet(map: Map<string, Dec>, key: string, delta: Dec): void {
  map.set(key, (map.get(key) ?? parseDecimal('0')).plus(delta));
}

/** I1: each line keeps item/variant; per item+variant, sum(in − out) over keys is zero. */
export function assertI1(keys: readonly KeyRow[], lines: readonly LineRow[]): void {
  const byId = new Map(keys.map((key) => [key.id, key]));
  const perItem = new Map<string, Dec>();
  for (const line of lines) {
    const from = byId.get(line.fromStockKeyId);
    const to = byId.get(line.toStockKeyId);
    if (!from || !to) {
      throw new InvariantBreach(
        'I1',
        `line keys missing from=${line.fromStockKeyId} to=${line.toStockKeyId}`,
      );
    }
    if (from.itemId !== to.itemId || from.variantId !== to.variantId) {
      throw new InvariantBreach(
        'I1',
        `line item/variant diverge from=${from.itemId}/${from.variantId} to=${to.itemId}/${to.variantId}`,
      );
    }
    const qty = parseDecimal(line.baseQuantity);
    const group = `${from.itemId}|${from.variantId ?? ''}`;
    addNet(perItem, `${group}#${from.id}`, qty.negated());
    addNet(perItem, `${group}#${to.id}`, qty);
  }
  const totals = new Map<string, Dec>();
  for (const [tagged, amount] of perItem) {
    addNet(totals, tagged.slice(0, tagged.indexOf('#')), amount);
  }
  for (const [group, total] of totals) {
    if (!total.isZero()) {
      throw new InvariantBreach(
        'I1',
        `item/variant ${group} net ${plainString(total)} (expected 0)`,
      );
    }
  }
}

/** I2: physical key balance = ledger net; virtual keys have no balance row. */
export function assertI2(
  keys: readonly KeyRow[],
  stripes: readonly BalanceStripe[],
  lines: readonly LineRow[],
): void {
  const ledger = new Map<string, Dec>();
  for (const line of lines) {
    const qty = parseDecimal(line.baseQuantity);
    addNet(ledger, line.fromStockKeyId, qty.negated());
    addNet(ledger, line.toStockKeyId, qty);
  }
  const onHand = new Map<string, Dec>();
  for (const stripe of stripes) {
    addNet(onHand, stripe.stockKeyId, parseDecimal(stripe.qtyBase));
  }
  for (const key of keys) {
    const actual = onHand.get(key.id);
    if (virtualTypes.has(key.locationType)) {
      if (actual !== undefined) {
        throw new InvariantBreach(
          'I2',
          `virtual key ${key.id} on ${key.locationType} has balance ${plainString(actual)}`,
        );
      }
      continue;
    }
    const expected = ledger.get(key.id) ?? parseDecimal('0');
    const shown = actual ?? parseDecimal('0');
    if (actual === undefined && expected.isZero()) continue;
    if (actual === undefined || !shown.equals(expected)) {
      throw new InvariantBreach(
        'I2',
        `key ${key.id} balance ${plainString(shown)} ledger ${plainString(expected)}`,
      );
    }
  }
}

/** I3: every balance on-hand ≥ 0, reserved ≥ 0, reserved ≤ on-hand. */
export function assertI3(stripes: readonly BalanceStripe[]): void {
  const byKey = new Map<string, { onHand: Dec; reserved: Dec }>();
  for (const stripe of stripes) {
    const current = byKey.get(stripe.stockKeyId) ?? {
      onHand: parseDecimal('0'),
      reserved: parseDecimal('0'),
    };
    current.onHand = current.onHand.plus(parseDecimal(stripe.qtyBase));
    current.reserved = current.reserved.plus(parseDecimal(stripe.reservedBase));
    byKey.set(stripe.stockKeyId, current);
  }
  for (const [stockKeyId, totals] of byKey) {
    if (totals.onHand.isNegative()) {
      throw new InvariantBreach(
        'I3',
        `key ${stockKeyId} on-hand ${plainString(totals.onHand)} is negative`,
      );
    }
    if (totals.reserved.isNegative()) {
      throw new InvariantBreach(
        'I3',
        `key ${stockKeyId} reserved ${plainString(totals.reserved)} is negative`,
      );
    }
    if (totals.reserved.greaterThan(totals.onHand)) {
      throw new InvariantBreach(
        'I3',
        `key ${stockKeyId} reserved ${plainString(totals.reserved)} > on-hand ${plainString(totals.onHand)}`,
      );
    }
  }
}

/** I5: each reversal and its original net to zero per key. */
export function assertI5(movements: readonly MovementRow[], lines: readonly LineRow[]): void {
  const byMovement = new Map<string, LineRow[]>();
  for (const line of lines) {
    const list = byMovement.get(line.movementId) ?? [];
    list.push(line);
    byMovement.set(line.movementId, list);
  }
  for (const reversal of movements.filter((row) => row.reversalOf !== null)) {
    const originalId = reversal.reversalOf ?? '';
    const net = new Map<string, Dec>();
    for (const line of [
      ...(byMovement.get(originalId) ?? []),
      ...(byMovement.get(reversal.id) ?? []),
    ]) {
      const qty = parseDecimal(line.baseQuantity);
      addNet(net, line.fromStockKeyId, qty.negated());
      addNet(net, line.toStockKeyId, qty);
    }
    for (const [stockKeyId, total] of net) {
      if (!total.isZero()) {
        throw new InvariantBreach(
          'I5',
          `reversal ${reversal.id} of ${originalId} key ${stockKeyId} net ${plainString(total)}`,
        );
      }
    }
  }
}

/** INV-T34 decision 4: every movement has exactly one `stock_moved` event. */
export function assertOneStockMovedEach(
  movements: readonly Pick<MovementRow, 'id'>[],
  stockMovedMovementIds: readonly string[],
): void {
  const totals = new Map<string, number>();
  for (const movementId of stockMovedMovementIds) {
    totals.set(movementId, (totals.get(movementId) ?? 0) + 1);
  }
  for (const { id } of movements) {
    const total = totals.get(id) ?? 0;
    if (total !== 1) {
      throw new Error(`Movement ${id} has ${total} stock_moved events (expected 1)`);
    }
  }
}

export interface InvariantSnapshot {
  readonly keys: KeyRow[];
  readonly stripes: BalanceStripe[];
  readonly lines: LineRow[];
  readonly movements: MovementRow[];
  /** The movement id of each `stock_moved` event. */
  readonly stockMovedMovementIds: string[];
}

/** Loads ledger, keys and balances as the corporate clerk (no `sql` template). */
async function loadInvariantRows(
  database: TestDatabase,
  clerk: SeededUser,
): Promise<InvariantSnapshot> {
  return asUser(database, clerk, async (tx) => ({
    keys: await tx
      .select({
        id: stockKey.id,
        itemId: stockKey.itemId,
        variantId: stockKey.variantId,
        locationId: stockKey.locationId,
        locationType: location.locationType,
      })
      .from(stockKey)
      .innerJoin(location, eq(location.id, stockKey.locationId)),
    stripes: await tx
      .select({
        stockKeyId: balance.stockKeyId,
        qtyBase: balance.qtyBase,
        reservedBase: balance.reservedBase,
      })
      .from(balance),
    lines: await tx
      .select({
        movementId: movementLine.movementId,
        fromStockKeyId: movementLine.fromStockKeyId,
        toStockKeyId: movementLine.toStockKeyId,
        baseQuantity: movementLine.baseQuantity,
      })
      .from(movementLine),
    movements: await tx.select({ id: movement.id, reversalOf: movement.reversalOf }).from(movement),
    stockMovedMovementIds: (
      await tx
        .select({ movementId: outboxEvent.movementId })
        .from(outboxEvent)
        .where(eq(outboxEvent.eventName, inventoryEventNames.stockMoved))
    ).map((event) => event.movementId),
  }));
}

/** Checks I1, I2, I3, I5 and the events against the current database. */
export async function checkAllInvariants(
  database: TestDatabase,
  clerk: SeededUser,
): Promise<InvariantSnapshot> {
  const rows = await loadInvariantRows(database, clerk);
  assertI1(rows.keys, rows.lines);
  assertI2(rows.keys, rows.stripes, rows.lines);
  assertI3(rows.stripes);
  assertI5(rows.movements, rows.lines);
  assertOneStockMovedEach(rows.movements, rows.stockMovedMovementIds);
  return rows;
}

/** I7: tenant B's balances must match the snapshot taken before tenant A's run. */
export function assertBalanceMapUnchanged(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
  label: string,
): void {
  if (before.size !== after.size) {
    throw new Error(`I7 ${label} balance key count changed from ${before.size} to ${after.size}`);
  }
  for (const [stockKeyId, beforeQty] of before) {
    const afterQty = after.get(stockKeyId);
    if (afterQty === undefined) {
      throw new Error(`I7 ${label} lost balance for key ${stockKeyId} (was ${beforeQty})`);
    }
    if (afterQty !== beforeQty) {
      throw new Error(
        `I7 ${label} key ${stockKeyId} balance changed from ${beforeQty} to ${afterQty}`,
      );
    }
  }
}

const LOCK_FAILURE_SQL_STATES = new Set(['40P01', '55P03']);
/** Named depth for walking `cause` (R8). */
const LOCK_FAILURE_CAUSE_DEPTH = 8;

function lockFailureSqlState(error: unknown): string | null {
  let probe: unknown = error;
  for (let depth = 0; depth < LOCK_FAILURE_CAUSE_DEPTH; depth += 1) {
    if (!probe || typeof probe !== 'object') {
      return null;
    }
    if (
      'code' in probe &&
      typeof probe.code === 'string' &&
      LOCK_FAILURE_SQL_STATES.has(probe.code)
    ) {
      return probe.code;
    }
    probe = 'cause' in probe ? probe.cause : undefined;
  }
  return null;
}

/** INV-T34 TC5c: report both command ids and the SQLSTATE, or return. */
export function throwIfDeadlockOrLockTimeout(
  error: unknown,
  commandIds: readonly [string, string],
): void {
  const sqlState = lockFailureSqlState(error);
  if (sqlState === null) {
    return;
  }
  throw new Error(
    `Concurrent transfer pair deadlocked (SQLSTATE ${sqlState}) for commandIds ${commandIds[0]} and ${commandIds[1]}`,
    { cause: error },
  );
}
