import fc from 'fast-check';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { uuidv7 } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { asUser, type SeededUser, type TestDatabase } from '@loomtiq/testing';
import { executeCommand, WriteError, WriteErrorCode, type CommandDefinition } from '@loomtiq/write';
import {
  adjustCommand,
  applyItemChange,
  changeStatusCommand,
  generalIssueCommand,
  issueToProductionCommand,
  locationPath,
  openingBalanceCommand,
  productionReportCommand,
  putAwayCommand,
  receiveStockCommand,
  reverseMovementCommand,
  scrapCommand,
  shipCommand,
  transferCommand,
} from '../../../index';
import { InventoryRefusal } from '../../../application/line-support';
import { insertLocation } from '../../../infra/location-repository';
import { outboxEvent } from '../../../infra/outbox-schema';
import { balance, location, movement, movementLine, stockKey } from '../../../infra/schema';
import { sampleItem, sampleVariant } from '../item-copy-fixtures';
import {
  branchId,
  callerOf,
  clerk,
  countRows,
  ports,
  qty,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
} from '../inventory-fixtures';
import { checkAllInvariants, throwIfDeadlockOrLockTimeout } from './invariants';

/** INV-T33 decision 4 / INV-T34 R8: whole at or above this draws an over-balance quantity. */
const OVERDRAW_WHOLE_THRESHOLD = 16;

export type AllowedRefusal = 'insufficient_stock' | 'route_not_allowed' | 'reversal_not_allowed';

/** INV-T33b step kinds that must post at least once across seeds (TC2). */
export const ISSUE_PRODUCTION_KINDS = [
  'scrap',
  'generalIssue',
  'ship',
  'issueProduction',
  'productionReport',
] as const;

export type IssueProductionKind = (typeof ISSUE_PRODUCTION_KINDS)[number];

const ALLOWED_REFUSALS: ReadonlySet<string> = new Set([
  'insufficient_stock',
  'route_not_allowed',
  'reversal_not_allowed',
]);

function isAllowedRefusal(code: string): code is AllowedRefusal {
  return ALLOWED_REFUSALS.has(code);
}

interface SimItem {
  readonly id: string;
  readonly unit: string;
  readonly decimals: 0 | 3;
}

type CoreStepKind =
  | 'receive'
  | 'opening'
  | 'putAway'
  | 'transfer'
  | 'statusHold'
  | 'statusRelease'
  | 'adjustDown'
  | 'adjustUp'
  | 'reverse'
  | 'overdraw'
  | 'badPutAway'
  | 'badReverse'
  | IssueProductionKind;

/** INV-T34 kinds: only the replay-tenancy suite draws these. */
type ReplayStepKind = 'foreignKey' | 'concurrentPair';

type StepKind = CoreStepKind | ReplayStepKind;

export interface ForeignTenantSeed {
  readonly clerk: SeededUser;
  readonly stockKeyIds: readonly string[];
  readonly movementIds: readonly string[];
  readonly balances: ReadonlyMap<string, string>;
}

export interface SimWorld {
  readonly items: readonly [SimItem, SimItem];
  readonly places: {
    readonly receiving: string;
    readonly quality: string;
    readonly staging: string;
    readonly production: string;
    readonly storageA: string;
    readonly storageB: string;
  };
  movements: string[];
  reversible: string[];
  reversalPosted: boolean;
  refusals: Set<AllowedRefusal>;
  postedKinds: Set<StepKind>;
  /** When true, every successful command is replayed (I6). */
  replayEnabled: boolean;
  foreignStockKeyIds: string[];
  foreignMovementIds: string[];
  foreignRefused: boolean;
  concurrentPosted: boolean;
  /** True when an opposing concurrent pair both posted (INV-T34 TC5b). */
  opposingPairPosted: boolean;
}

export interface SimStep {
  readonly kind: StepKind;
  readonly itemIndex: 0 | 1;
  readonly placeIndex: number;
  readonly keyIndex: number;
  readonly movementIndex: number;
  readonly whole: number;
  readonly fraction: number;
}

const BUSINESS_DATE = '2026-12-05';
/** Different valid date used only to force idempotency_conflict on I6 replay. */
const CHANGED_BUSINESS_DATE = '2026-12-06';

/** Every inventory command body carries these; I6 changes the date only. */
type ReplayableBody = {
  readonly commandId: string;
  readonly businessDate: string;
};

export async function seedSimulationWorld(): Promise<SimWorld> {
  return {
    items: [
      { id: await seedItem({ unit: 'NAR', decimals: 0 }), unit: 'NAR', decimals: 0 },
      { id: await seedItem({ unit: 'KGM', decimals: 3 }), unit: 'KGM', decimals: 3 },
    ],
    places: {
      receiving: await seedLocation('receiving'),
      quality: await seedLocation('quality'),
      staging: await seedLocation('staging'),
      production: await seedLocation('production'),
      storageA: await seedLocation('storage'),
      storageB: await seedLocation('storage'),
    },
    movements: [],
    reversible: [],
    reversalPosted: false,
    refusals: new Set(),
    postedKinds: new Set(),
    replayEnabled: false,
    foreignStockKeyIds: [],
    foreignMovementIds: [],
    foreignRefused: false,
    concurrentPosted: false,
    opposingPairPosted: false,
  };
}

interface LiveKey {
  readonly id: string;
  readonly itemId: string;
  readonly variantId: string | null;
  readonly locationId: string;
  readonly locationType: string;
  readonly status: string;
  readonly statusReason: string | null;
  readonly onHand: string;
}

interface StepContext {
  readonly database: TestDatabase;
  readonly world: SimWorld;
  readonly step: SimStep;
  readonly item: SimItem;
  readonly keys: readonly LiveKey[];
  readonly factory: { branchId: string; ports: typeof ports };
  readonly envelope: { commandId: string; businessDate: string };
}

type StepRunner = (context: StepContext) => Promise<void>;

type Quantity = ReturnType<typeof qty>;

interface BalanceSnapshot {
  readonly movements: number;
  readonly lines: number;
  readonly events: number;
  readonly balances: Map<string, string>;
}

function itemOf(world: SimWorld, itemId: string): SimItem {
  const match = world.items.find((entry) => entry.id === itemId);
  if (match === undefined) {
    return world.items[0];
  }
  return match;
}

function enteredQuantity(item: SimItem, whole: number, fraction: number): Quantity {
  const safeWhole = Math.max(1, whole);
  if (item.decimals === 0) {
    return qty(String(safeWhole), item.unit);
  }
  const fractionPart = String(fraction % 1000).padStart(3, '0');
  return qty(`${safeWhole}.${fractionPart}`, item.unit);
}

function halfOf(key: LiveKey, world: SimWorld): Quantity {
  const item = itemOf(world, key.itemId);
  const half = parseDecimal(key.onHand).dividedBy(2);
  if (item.decimals === 0) {
    const floored = half.toDecimalPlaces(0);
    if (floored.isZero()) {
      return qty('1', item.unit);
    }
    return qty(plainString(floored), item.unit);
  }
  const scaled = plainString(half.toDecimalPlaces(3));
  if (scaled === '0' || scaled.startsWith('0.000')) {
    return qty('0.001', item.unit);
  }
  return qty(scaled, item.unit);
}

function overOf(key: LiveKey, world: SimWorld): Quantity {
  const item = itemOf(world, key.itemId);
  const bump = item.decimals === 0 ? '1' : '0.001';
  const over = parseDecimal(key.onHand).plus(parseDecimal(bump));
  return qty(plainString(over), item.unit);
}

/** INV-T33 decision 4: some draws exceed the balance so refusals happen. */
function drawnQuantity(context: StepContext, key: LiveKey): Quantity {
  if (context.step.whole >= OVERDRAW_WHOLE_THRESHOLD) {
    return overOf(key, context.world);
  }
  return halfOf(key, context.world);
}

function atIndex<T>(rows: readonly T[], index: number): T | undefined {
  if (rows.length === 0) {
    return undefined;
  }
  return rows[index % rows.length];
}

function byType(keys: readonly LiveKey[], ...types: string[]): LiveKey | undefined {
  return keys.find((row) => types.includes(row.locationType));
}

function availableAt(keys: readonly LiveKey[], ...types: string[]): LiveKey | undefined {
  return keys.find((row) => row.status === 'available' && types.includes(row.locationType));
}

async function liveKeys(database: TestDatabase): Promise<LiveKey[]> {
  const rows = await asUser(database, clerk(), (tx) =>
    tx
      .select({
        id: stockKey.id,
        itemId: stockKey.itemId,
        variantId: stockKey.variantId,
        locationId: stockKey.locationId,
        locationType: location.locationType,
        status: stockKey.status,
        statusReason: stockKey.statusReason,
        onHand: balance.qtyBase,
      })
      .from(stockKey)
      .innerJoin(location, eq(location.id, stockKey.locationId))
      .innerJoin(balance, eq(balance.stockKeyId, stockKey.id)),
  );
  return rows.filter((row) => parseDecimal(row.onHand).greaterThan(0));
}

/** Same item, variant, status and status reason in a different place (opposing pair). */
function counterpartOf(key: LiveKey, keys: readonly LiveKey[]): LiveKey | undefined {
  return keys.find(
    (row) =>
      row.id !== key.id &&
      row.itemId === key.itemId &&
      row.variantId === key.variantId &&
      row.status === key.status &&
      row.statusReason === key.statusReason &&
      row.locationId !== key.locationId,
  );
}

async function snapshot(database: TestDatabase): Promise<BalanceSnapshot> {
  const balances = await asUser(database, clerk(), (tx) =>
    tx.select({ stockKeyId: balance.stockKeyId, qtyBase: balance.qtyBase }).from(balance),
  );
  return {
    movements: await countRows(movement),
    lines: await countRows(movementLine),
    events: await countRows(outboxEvent),
    balances: new Map(balances.map((row) => [row.stockKeyId, row.qtyBase])),
  };
}

function assertUnchanged(
  before: BalanceSnapshot,
  after: BalanceSnapshot,
  refusalCode: string,
): void {
  if (before.movements !== after.movements) {
    throw new Error(
      `refusal ${refusalCode} changed movement count from ${before.movements} to ${after.movements}`,
    );
  }
  if (before.lines !== after.lines) {
    throw new Error(
      `refusal ${refusalCode} changed line count from ${before.lines} to ${after.lines}`,
    );
  }
  if (before.events !== after.events) {
    throw new Error(
      `refusal ${refusalCode} changed event count from ${before.events} to ${after.events}`,
    );
  }
  if (before.balances.size !== after.balances.size) {
    throw new Error(
      `refusal ${refusalCode} changed balance key count from ${before.balances.size} to ${after.balances.size}`,
    );
  }
  for (const [stockKeyId, beforeQty] of before.balances) {
    const afterQty = after.balances.get(stockKeyId);
    if (afterQty === undefined) {
      throw new Error(
        `refusal ${refusalCode} removed balance for key ${stockKeyId} (was ${beforeQty})`,
      );
    }
    if (afterQty !== beforeQty) {
      throw new Error(
        `refusal ${refusalCode} changed key ${stockKeyId} balance from ${beforeQty} to ${afterQty}`,
      );
    }
  }
}

/** Runs an async action and returns what it threw, or undefined (R7). */
async function thrownBy(action: () => Promise<void>): Promise<unknown> {
  try {
    await action();
    return undefined;
  } catch (error) {
    return error;
  }
}

/** I6: same body replays; a changed businessDate is idempotency_conflict; neither writes. */
async function verifyIdempotentReplay<I, R, B extends ReplayableBody>(args: {
  readonly database: TestDatabase;
  readonly command: CommandDefinition<I, R>;
  readonly body: B;
  readonly firstResult: R;
}): Promise<void> {
  const before = await snapshot(args.database);
  const replay = await runCommand(args.command, args.body);
  expect(replay.data, 'I6 same-body replay returned a different result').toEqual(args.firstResult);
  assertUnchanged(before, await snapshot(args.database), 'idempotent_replay');

  const afterSame = await snapshot(args.database);
  const changedBody = {
    ...args.body,
    businessDate: CHANGED_BUSINESS_DATE,
  };
  const conflictError = await thrownBy(async () => {
    await runCommand(args.command, changedBody);
  });
  if (conflictError === undefined) {
    throw new Error('I6 changed-body replay did not raise idempotency_conflict');
  }
  if (
    conflictError instanceof WriteError &&
    conflictError.code === WriteErrorCode.idempotencyConflict
  ) {
    assertUnchanged(afterSame, await snapshot(args.database), 'idempotency_conflict');
    return;
  }
  throw conflictError;
}

/** Shared success / allowed-refusal path for tryCommand and reverseOne (R10). */
async function runGuardedCommand<
  I,
  R extends { movementId: string },
  B extends ReplayableBody,
>(args: {
  readonly database: TestDatabase;
  readonly world: SimWorld;
  readonly command: CommandDefinition<I, R>;
  readonly body: B;
  readonly onSuccess: (result: R) => void;
}): Promise<void> {
  const before = await snapshot(args.database);
  try {
    const outcome = await runCommand(args.command, args.body);
    args.onSuccess(outcome.data);
    if (args.world.replayEnabled) {
      await verifyIdempotentReplay({
        database: args.database,
        command: args.command,
        body: args.body,
        firstResult: outcome.data,
      });
    }
  } catch (error) {
    if (!(error instanceof InventoryRefusal) || !isAllowedRefusal(error.refusalCode)) {
      throw error;
    }
    args.world.refusals.add(error.refusalCode);
    assertUnchanged(before, await snapshot(args.database), error.refusalCode);
  }
  await checkAllInvariants(args.database, clerk());
}

async function tryCommand<I, R extends { movementId: string }, B extends ReplayableBody>(args: {
  readonly database: TestDatabase;
  readonly world: SimWorld;
  readonly command: CommandDefinition<I, R>;
  readonly body: B;
  readonly reversible: boolean;
  readonly kind?: StepKind;
}): Promise<void> {
  await runGuardedCommand({
    database: args.database,
    world: args.world,
    command: args.command,
    body: args.body,
    onSuccess: (result) => {
      args.world.movements.push(result.movementId);
      if (args.reversible) {
        args.world.reversible.push(result.movementId);
      }
      if (args.kind !== undefined) {
        args.world.postedKinds.add(args.kind);
      }
    },
  });
}

async function postReversible<I, B extends ReplayableBody>(
  context: StepContext,
  command: CommandDefinition<I, { movementId: string }>,
  body: B,
): Promise<void> {
  await tryCommand({
    database: context.database,
    world: context.world,
    command,
    body,
    reversible: true,
    kind: context.step.kind,
  });
}

async function reverseOne(
  context: StepContext,
  movementId: string,
  options: { readonly markPosted: boolean },
): Promise<void> {
  const body = {
    ...context.envelope,
    reasonCode: 'correction',
    movementId,
  };
  await runGuardedCommand({
    database: context.database,
    world: context.world,
    command: reverseMovementCommand(context.factory),
    body,
    onSuccess: (result) => {
      context.world.movements.push(result.movementId);
      if (options.markPosted) {
        context.world.reversalPosted = true;
      }
      context.world.reversible = context.world.reversible.filter((id) => id !== movementId);
    },
  });
}

async function moveKey<I>(args: {
  readonly context: StepContext;
  readonly command: CommandDefinition<I, { movementId: string }>;
  readonly key: LiveKey;
  readonly toLocationId: string;
  readonly quantity: Quantity;
  readonly sourceDocument?: null;
}): Promise<void> {
  await postReversible(args.context, args.command, {
    ...args.context.envelope,
    ...(args.sourceDocument === null ? { sourceDocument: null } : {}),
    lines: [
      {
        stockKeyId: args.key.id,
        quantity: args.quantity,
        toLocationId: args.toLocationId,
      },
    ],
  });
}

async function runReceive(context: StepContext): Promise<void> {
  const places = context.world.places;
  const destinations = [places.receiving, places.storageA, places.quality];
  const toLocationId = destinations[context.step.placeIndex % destinations.length];
  await postReversible(context, receiveStockCommand(context.factory), {
    ...context.envelope,
    sourceDocument: null,
    lines: [
      {
        itemId: context.item.id,
        variantId: null,
        quantity: enteredQuantity(context.item, context.step.whole, context.step.fraction),
        toLocationId,
      },
    ],
  });
}

async function runOpening(context: StepContext): Promise<void> {
  const places = context.world.places;
  const destinations = [
    places.storageA,
    places.storageB,
    places.quality,
    places.staging,
    places.production,
  ];
  const toLocationId = destinations[context.step.placeIndex % destinations.length];
  await postReversible(context, openingBalanceCommand(context.factory), {
    ...context.envelope,
    lines: [
      {
        itemId: context.item.id,
        variantId: null,
        quantity: enteredQuantity(context.item, context.step.whole, context.step.fraction),
        toLocationId,
        status: 'available',
      },
    ],
  });
}

async function runPutAway(context: StepContext): Promise<void> {
  const from = byType(context.keys, 'receiving', 'quality', 'staging');
  if (from === undefined) {
    return;
  }
  const places = context.world.places;
  const destinations = [places.storageA, places.storageB, places.staging];
  const toLocationId = destinations[context.step.placeIndex % destinations.length];
  if (toLocationId === undefined) {
    return;
  }
  await moveKey({
    context,
    command: putAwayCommand(context.factory),
    key: from,
    toLocationId,
    quantity: halfOf(from, context.world),
  });
}

async function runTransfer(context: StepContext): Promise<void> {
  const key = atIndex(context.keys, context.step.keyIndex);
  if (key === undefined) {
    return;
  }
  const destinations = Object.values(context.world.places).filter((id) => id !== key.locationId);
  const toLocationId = atIndex(destinations, context.step.placeIndex);
  if (toLocationId === undefined) {
    return;
  }
  await moveKey({
    context,
    command: transferCommand(context.factory),
    key,
    toLocationId,
    quantity: halfOf(key, context.world),
  });
}

async function changeTo(context: StepContext, fromStatus: string, toStatus: string): Promise<void> {
  const target = context.keys.find((row) => row.status === fromStatus);
  if (target === undefined) {
    return;
  }
  await postReversible(context, changeStatusCommand(context.factory), {
    ...context.envelope,
    reasonCode: 'simulation',
    dispositionId: null,
    lines: [
      {
        stockKeyId: target.id,
        quantity: halfOf(target, context.world),
        toStatus,
        toStatusReason: null,
      },
    ],
  });
}

async function runAdjustDown(context: StepContext): Promise<void> {
  const target = byType(context.keys, 'storage', 'quality', 'staging');
  if (target === undefined) {
    return;
  }
  const half = halfOf(target, context.world);
  await postReversible(context, adjustCommand(context.factory), {
    ...context.envelope,
    reasonCode: 'count_variance',
    lines: [{ stockKeyId: target.id, quantity: { value: `-${half.value}`, unit: half.unit } }],
  });
}

async function runAdjustUp(context: StepContext): Promise<void> {
  const target = byType(context.keys, 'storage', 'quality', 'staging');
  if (target === undefined) {
    return;
  }
  await postReversible(context, adjustCommand(context.factory), {
    ...context.envelope,
    reasonCode: 'count_variance',
    lines: [
      {
        stockKeyId: target.id,
        quantity: enteredQuantity(
          itemOf(context.world, target.itemId),
          context.step.whole,
          context.step.fraction,
        ),
      },
    ],
  });
}

async function runReverse(context: StepContext): Promise<void> {
  // INV-T33b decision 3: may pick any posted movement, including non-reversible ones.
  const movementId = atIndex(context.world.movements, context.step.movementIndex);
  if (movementId === undefined) {
    return;
  }
  await reverseOne(context, movementId, { markPosted: true });
}

async function runScrap(context: StepContext): Promise<void> {
  const key = byType(context.keys, 'storage', 'quality', 'staging', 'production');
  if (key === undefined) {
    return;
  }
  await postReversible(context, scrapCommand(context.factory), {
    ...context.envelope,
    reasonCode: 'write_off',
    lines: [{ stockKeyId: key.id, quantity: drawnQuantity(context, key) }],
  });
}

async function runGeneralIssue(context: StepContext): Promise<void> {
  const key = availableAt(context.keys, 'storage', 'staging');
  if (key === undefined) {
    return;
  }
  await postReversible(context, generalIssueCommand(context.factory), {
    ...context.envelope,
    reasonCode: 'sample',
    lines: [{ stockKeyId: key.id, quantity: drawnQuantity(context, key) }],
  });
}

async function runShip(context: StepContext): Promise<void> {
  const key = availableAt(context.keys, 'storage', 'staging');
  if (key === undefined) {
    return;
  }
  // Source document required → assertReversible refuses; keep out of reversible.
  await tryCommand({
    database: context.database,
    world: context.world,
    command: shipCommand(context.factory),
    body: {
      ...context.envelope,
      sourceDocument: { type: 'dispatch', id: null, code: `DN-${context.step.whole}` },
      lines: [{ stockKeyId: key.id, quantity: drawnQuantity(context, key) }],
    },
    reversible: false,
    kind: context.step.kind,
  });
}

async function runIssueProduction(context: StepContext): Promise<void> {
  const key = availableAt(context.keys, 'storage', 'staging');
  if (key === undefined) {
    return;
  }
  await moveKey({
    context,
    command: issueToProductionCommand(context.factory),
    key,
    toLocationId: context.world.places.production,
    quantity: drawnQuantity(context, key),
    sourceDocument: null,
  });
}

async function runProductionReport(context: StepContext): Promise<void> {
  const wip = context.keys.find(
    (row) =>
      row.locationType === 'production' &&
      (row.status === 'available' || row.status === 'quality_hold'),
  );
  if (wip === undefined) {
    return;
  }
  const producedItem = context.world.items[1 - context.step.itemIndex] ?? context.item;
  const destinations = [
    context.world.places.storageA,
    context.world.places.storageB,
    context.world.places.staging,
    context.world.places.quality,
    context.world.places.production,
  ];
  const toLocationId = destinations[context.step.placeIndex % destinations.length];
  if (toLocationId === undefined) {
    return;
  }
  // Source document required → not reversible.
  await tryCommand({
    database: context.database,
    world: context.world,
    command: productionReportCommand(context.factory),
    body: {
      ...context.envelope,
      sourceDocument: { type: 'cut_order', id: null, code: `CO-${context.step.whole}` },
      consumed: [{ stockKeyId: wip.id, quantity: drawnQuantity(context, wip) }],
      produced: [
        {
          itemId: producedItem.id,
          variantId: null,
          quantity: enteredQuantity(producedItem, context.step.whole, context.step.fraction),
          toLocationId,
          status: 'available',
        },
      ],
    },
    reversible: false,
    kind: context.step.kind,
  });
}

async function runOverdraw(context: StepContext): Promise<void> {
  const key = atIndex(context.keys, context.step.keyIndex);
  if (key === undefined) {
    return;
  }
  const places = context.world.places;
  const toLocationId = key.locationId === places.storageA ? places.storageB : places.storageA;
  await moveKey({
    context,
    command: transferCommand(context.factory),
    key,
    toLocationId,
    quantity: overOf(key, context.world),
  });
}

async function runBadPutAway(context: StepContext): Promise<void> {
  const fromStorage = byType(context.keys, 'storage');
  if (fromStorage === undefined) {
    return;
  }
  await moveKey({
    context,
    command: putAwayCommand(context.factory),
    key: fromStorage,
    toLocationId: context.world.places.staging,
    quantity: halfOf(fromStorage, context.world),
  });
}

async function runBadReverse(context: StepContext): Promise<void> {
  const spent = context.world.movements.find((id) => !context.world.reversible.includes(id));
  const movementId = spent ?? context.world.movements[0];
  if (movementId === undefined) {
    return;
  }
  await reverseOne(context, movementId, { markPosted: false });
}

function fieldsNameStockKeyId(error: WriteError): boolean {
  return (error.fields ?? []).some((field) => field.field === 'lines.0.stockKeyId');
}

function assertForeignKeyRefusal(error: unknown): void {
  if (!(error instanceof WriteError) || !fieldsNameStockKeyId(error)) {
    throw error;
  }
}

function assertForeignMovementRefusal(error: unknown): void {
  if (!(error instanceof WriteError) || error.code !== WriteErrorCode.notFound) {
    throw error;
  }
}

async function attemptForeignStockKey(context: StepContext, foreignKeyId: string): Promise<void> {
  const toLocationId =
    context.world.places.storageA === foreignKeyId
      ? context.world.places.storageB
      : context.world.places.storageA;
  await runCommand(transferCommand(context.factory), {
    ...context.envelope,
    lines: [
      {
        stockKeyId: foreignKeyId,
        quantity: qty('1', context.item.unit),
        toLocationId,
      },
    ],
  });
}

async function attemptForeignMovement(
  context: StepContext,
  foreignMovementId: string,
): Promise<void> {
  await runCommand(reverseMovementCommand(context.factory), {
    ...context.envelope,
    reasonCode: 'correction',
    movementId: foreignMovementId,
  });
}

interface ForeignAttempt {
  readonly run: () => Promise<void>;
  readonly assertRefusal: (error: unknown) => void;
}

function foreignAttemptOf(context: StepContext): ForeignAttempt | undefined {
  const foreignKeyId = atIndex(context.world.foreignStockKeyIds, context.step.keyIndex);
  const foreignMovementId = atIndex(context.world.foreignMovementIds, context.step.movementIndex);
  const preferKey = context.step.whole % 2 === 0 || foreignMovementId === undefined;
  if (preferKey && foreignKeyId !== undefined) {
    return {
      run: () => attemptForeignStockKey(context, foreignKeyId),
      assertRefusal: assertForeignKeyRefusal,
    };
  }
  if (foreignMovementId !== undefined) {
    return {
      run: () => attemptForeignMovement(context, foreignMovementId),
      assertRefusal: assertForeignMovementRefusal,
    };
  }
  return undefined;
}

/** I7: tenant A names a tenant B key or movement; must be refused as not found. */
async function runForeignKey(context: StepContext): Promise<void> {
  const attempt = foreignAttemptOf(context);
  if (attempt === undefined) {
    return;
  }
  const before = await snapshot(context.database);
  const error = await thrownBy(attempt.run);
  if (error === undefined) {
    throw new Error('I7 foreign id was accepted');
  }
  attempt.assertRefusal(error);
  assertUnchanged(before, await snapshot(context.database), 'foreign_not_found');
  context.world.foreignRefused = true;
  context.world.postedKinds.add(context.step.kind);
  await checkAllInvariants(context.database, clerk());
}

async function recordConcurrentSuccess<
  I,
  R extends { movementId: string },
  B extends ReplayableBody,
>(args: {
  readonly context: StepContext;
  readonly command: CommandDefinition<I, R>;
  readonly body: B;
  readonly result: R;
}): Promise<void> {
  args.context.world.movements.push(args.result.movementId);
  args.context.world.reversible.push(args.result.movementId);
  args.context.world.concurrentPosted = true;
  args.context.world.postedKinds.add(args.context.step.kind);
  if (!args.context.world.replayEnabled) {
    return;
  }
  await verifyIdempotentReplay({
    database: args.context.database,
    command: args.command,
    body: args.body,
    firstResult: args.result,
  });
}

function refuseOrRethrowConcurrent(
  world: SimWorld,
  reason: unknown,
  commandIds: readonly [string, string],
): void {
  throwIfDeadlockOrLockTimeout(reason, commandIds);
  if (reason instanceof InventoryRefusal && reason.refusalCode === 'insufficient_stock') {
    world.refusals.add('insufficient_stock');
    return;
  }
  throw reason;
}

/** Two transfer legs: opposing when a counterpart exists, else two moves off one key. */
function concurrentLegs(
  context: StepContext,
  key: LiveKey,
):
  | { opposing: boolean; legs: { stockKeyId: string; toLocationId: string; quantity: Quantity }[] }
  | undefined {
  const counterpart = counterpartOf(key, context.keys);
  if (counterpart !== undefined) {
    return {
      opposing: true,
      legs: [
        {
          stockKeyId: key.id,
          toLocationId: counterpart.locationId,
          quantity: halfOf(key, context.world),
        },
        {
          stockKeyId: counterpart.id,
          toLocationId: key.locationId,
          quantity: halfOf(counterpart, context.world),
        },
      ],
    };
  }
  const destinations = Object.values(context.world.places).filter((id) => id !== key.locationId);
  const firstTo = atIndex(destinations, context.step.placeIndex);
  const secondTo = atIndex(destinations, context.step.placeIndex + 1);
  if (firstTo === undefined || secondTo === undefined) {
    return undefined;
  }
  const quantity = halfOf(key, context.world);
  return {
    opposing: false,
    legs: [
      { stockKeyId: key.id, toLocationId: firstTo, quantity },
      { stockKeyId: key.id, toLocationId: secondTo, quantity },
    ],
  };
}

/** Concurrent overlapping transfers; deadlock fails the run (rule 10). */
async function runConcurrentPair(context: StepContext): Promise<void> {
  const key = atIndex(context.keys, context.step.keyIndex);
  if (key === undefined) {
    return;
  }
  const plan = concurrentLegs(context, key);
  if (plan === undefined) {
    return;
  }
  const command = transferCommand(context.factory);
  const bodies = plan.legs.map((leg) => ({
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    lines: [
      {
        stockKeyId: leg.stockKeyId,
        quantity: leg.quantity,
        toLocationId: leg.toLocationId,
      },
    ],
  }));
  const firstId = bodies[0]?.commandId;
  const secondId = bodies[1]?.commandId;
  if (firstId === undefined || secondId === undefined) {
    return;
  }
  const commandIds = [firstId, secondId] as const;
  const settled = await Promise.allSettled(bodies.map((body) => runCommand(command, body)));
  let successes = 0;
  for (const [index, outcome] of settled.entries()) {
    const body = bodies[index];
    if (body === undefined) {
      continue;
    }
    if (outcome.status === 'fulfilled') {
      successes += 1;
      await recordConcurrentSuccess({
        context,
        command,
        body,
        result: outcome.value.data,
      });
      continue;
    }
    refuseOrRethrowConcurrent(context.world, outcome.reason, commandIds);
  }
  if (plan.opposing && successes === 2) {
    context.world.opposingPairPosted = true;
  }
  await checkAllInvariants(context.database, clerk());
}

/** One small function per step kind (decision 9); INV-T33b / INV-T34 add entries here. */
const stepRunners: Record<StepKind, StepRunner> = {
  receive: runReceive,
  opening: runOpening,
  putAway: runPutAway,
  transfer: runTransfer,
  statusHold: (context) => changeTo(context, 'available', 'quality_hold'),
  statusRelease: (context) => changeTo(context, 'quality_hold', 'available'),
  adjustDown: runAdjustDown,
  adjustUp: runAdjustUp,
  reverse: runReverse,
  overdraw: runOverdraw,
  badPutAway: runBadPutAway,
  badReverse: runBadReverse,
  scrap: runScrap,
  generalIssue: runGeneralIssue,
  ship: runShip,
  issueProduction: runIssueProduction,
  productionReport: runProductionReport,
  foreignKey: runForeignKey,
  concurrentPair: runConcurrentPair,
};

/**
 * Heavier on stock-in, reverse and refusal kinds so TC4/TC5 are not vacuous.
 * INV-T33b kinds stay low-weight to keep the file near the ~90 s budget.
 * INV-T34 kinds are not in this draw (replay-tenancy suite has its own).
 */
const kindArbitrary: fc.Arbitrary<CoreStepKind> = fc.oneof(
  { weight: 4, arbitrary: fc.constant<CoreStepKind>('receive') },
  { weight: 3, arbitrary: fc.constant<CoreStepKind>('opening') },
  { weight: 2, arbitrary: fc.constant<CoreStepKind>('putAway') },
  { weight: 2, arbitrary: fc.constant<CoreStepKind>('transfer') },
  { weight: 1, arbitrary: fc.constant<CoreStepKind>('statusHold') },
  { weight: 1, arbitrary: fc.constant<CoreStepKind>('statusRelease') },
  { weight: 1, arbitrary: fc.constant<CoreStepKind>('adjustDown') },
  { weight: 1, arbitrary: fc.constant<CoreStepKind>('adjustUp') },
  { weight: 6, arbitrary: fc.constant<CoreStepKind>('reverse') },
  { weight: 3, arbitrary: fc.constant<CoreStepKind>('overdraw') },
  { weight: 3, arbitrary: fc.constant<CoreStepKind>('badPutAway') },
  { weight: 3, arbitrary: fc.constant<CoreStepKind>('badReverse') },
  { weight: 2, arbitrary: fc.constant<CoreStepKind>('scrap') },
  { weight: 2, arbitrary: fc.constant<CoreStepKind>('generalIssue') },
  { weight: 2, arbitrary: fc.constant<CoreStepKind>('ship') },
  { weight: 3, arbitrary: fc.constant<CoreStepKind>('issueProduction') },
  { weight: 2, arbitrary: fc.constant<CoreStepKind>('productionReport') },
);

/** INV-T34: core kinds plus foreign and concurrent, weighted for coverage under ~90 s. */
const replayKindArbitrary: fc.Arbitrary<StepKind> = fc.oneof(
  { weight: 4, arbitrary: fc.constant<StepKind>('receive') },
  { weight: 2, arbitrary: fc.constant<StepKind>('opening') },
  { weight: 2, arbitrary: fc.constant<StepKind>('putAway') },
  { weight: 3, arbitrary: fc.constant<StepKind>('transfer') },
  { weight: 1, arbitrary: fc.constant<StepKind>('adjustDown') },
  { weight: 2, arbitrary: fc.constant<StepKind>('reverse') },
  { weight: 2, arbitrary: fc.constant<StepKind>('overdraw') },
  { weight: 3, arbitrary: fc.constant<StepKind>('foreignKey') },
  { weight: 4, arbitrary: fc.constant<StepKind>('concurrentPair') },
  { weight: 1, arbitrary: fc.constant<StepKind>('scrap') },
);

function stepRecord(kind: fc.Arbitrary<StepKind>): fc.Arbitrary<SimStep> {
  return fc.record({
    kind,
    itemIndex: fc.constantFrom<0 | 1>(0, 1),
    placeIndex: fc.nat({ max: 5 }),
    keyIndex: fc.nat({ max: 31 }),
    movementIndex: fc.nat({ max: 31 }),
    whole: fc.integer({ min: 1, max: 20 }),
    fraction: fc.nat({ max: 999 }),
  });
}

export const stepArbitrary: fc.Arbitrary<SimStep> = stepRecord(kindArbitrary);

/** Own draw for the I6/I7/concurrent suite (INV-T34). */
export const replayStepArbitrary: fc.Arbitrary<SimStep> = stepRecord(replayKindArbitrary);

export async function runSimStep(
  database: TestDatabase,
  world: SimWorld,
  step: SimStep,
): Promise<void> {
  await stepRunners[step.kind]({
    database,
    world,
    step,
    item: world.items[step.itemIndex],
    keys: await liveKeys(database),
    factory: { branchId: branchId(), ports },
    envelope: { commandId: uuidv7(), businessDate: BUSINESS_DATE },
  });
}

export async function runSimSequence(
  database: TestDatabase,
  world: SimWorld,
  steps: readonly SimStep[],
): Promise<void> {
  for (const step of steps) {
    await runSimStep(database, world, step);
  }
}

/** Tenant B posts a receipt and a transfer; returns ids A must never see (I7). */
export async function seedForeignTenantStock(database: TestDatabase): Promise<ForeignTenantSeed> {
  const tenantB = database.fixture.tenants[1];
  if (!tenantB) {
    throw new Error('the fixture needs a second tenant');
  }
  const clerkB = tenantB.users.corporate;
  const branch = tenantB.branches[0];
  if (!branch) {
    throw new Error('tenant B needs a branch');
  }
  const item = sampleItem({
    code: `B-${uuidv7().slice(-6)}`,
    baseDecimals: 0,
  });
  unitCodeOf.set(item.baseUnitId, 'NAR');
  await asUser(database, clerkB, (tx) =>
    applyItemChange({
      tx,
      tenantId: clerkB.tenantId,
      change: { item, variant: sampleVariant(item.id) },
    }),
  );
  const receivingId = uuidv7();
  const storageId = uuidv7();
  const storageBId = uuidv7();
  for (const place of [
    { id: receivingId, type: 'receiving', code: 'BR' },
    { id: storageId, type: 'storage', code: 'BS' },
    { id: storageBId, type: 'storage', code: 'BT' },
  ]) {
    await asUser(database, clerkB, (tx) =>
      insertLocation(tx, {
        id: place.id,
        branchId: branch.id,
        parentId: null,
        locationType: place.type,
        code: `${place.code}-${place.id.slice(-4)}`,
        name: place.type,
        path: locationPath(null, `${place.code}-${place.id.slice(-4)}`),
        tenantId: clerkB.tenantId,
        actorId: clerkB.id,
        at: new Date(),
      }),
    );
  }
  const caller = await callerOf(clerkB);
  const factory = { branchId: branch.id, ports };
  const receipt = await executeCommand(caller, receiveStockCommand(factory), {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    sourceDocument: null,
    lines: [
      {
        itemId: item.id,
        variantId: null,
        quantity: qty('20', 'NAR'),
        toLocationId: receivingId,
      },
    ],
  });
  const keysAfterReceipt = await asUser(database, clerkB, (tx) =>
    tx
      .select({ id: stockKey.id, locationId: stockKey.locationId, onHand: balance.qtyBase })
      .from(stockKey)
      .innerJoin(balance, eq(balance.stockKeyId, stockKey.id)),
  );
  const fromKey = keysAfterReceipt.find((row) => row.locationId === receivingId);
  if (fromKey === undefined) {
    throw new Error('tenant B receipt left no receiving key');
  }
  const transfer = await executeCommand(caller, transferCommand(factory), {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    lines: [
      {
        stockKeyId: fromKey.id,
        quantity: qty('8', 'NAR'),
        toLocationId: storageId,
      },
    ],
  });
  const keyRows = await asUser(database, clerkB, (tx) =>
    tx.select({ id: stockKey.id }).from(stockKey),
  );
  const balanceRows = await asUser(database, clerkB, (tx) =>
    tx.select({ stockKeyId: balance.stockKeyId, qtyBase: balance.qtyBase }).from(balance),
  );
  return {
    clerk: clerkB,
    stockKeyIds: keyRows.map((row) => row.id),
    movementIds: [receipt.data.movementId, transfer.data.movementId],
    balances: new Map(balanceRows.map((row) => [row.stockKeyId, row.qtyBase])),
  };
}

export function attachForeignSeed(world: SimWorld, seed: ForeignTenantSeed): void {
  world.foreignStockKeyIds = [...seed.stockKeyIds];
  world.foreignMovementIds = [...seed.movementIds];
}

/** Tenant A's visible ids from the four ledger tables and the outbox, used by I7. */
export async function tenantVisibleIds(
  database: TestDatabase,
  user: SeededUser,
): Promise<{
  movements: string[];
  /** Each visible line's movement id (INV-T34 follow-up: TC4 must check these). */
  movementLineMovementIds: string[];
  /** Each visible event's movement id. */
  eventMovementIds: string[];
  stockKeys: string[];
  balances: string[];
}> {
  return asUser(database, user, async (tx) => {
    const movements = await tx.select({ id: movement.id }).from(movement);
    const movementLines = await tx
      .select({ movementId: movementLine.movementId })
      .from(movementLine);
    const events = await tx.select({ movementId: outboxEvent.movementId }).from(outboxEvent);
    const stockKeys = await tx.select({ id: stockKey.id }).from(stockKey);
    const balances = await tx.select({ stockKeyId: balance.stockKeyId }).from(balance);
    return {
      movements: movements.map((row) => row.id),
      movementLineMovementIds: movementLines.map((row) => row.movementId),
      eventMovementIds: events.map((row) => row.movementId),
      stockKeys: stockKeys.map((row) => row.id),
      balances: balances.map((row) => row.stockKeyId),
    };
  });
}

export async function balancesOfUser(
  database: TestDatabase,
  user: SeededUser,
): Promise<Map<string, string>> {
  const rows = await asUser(database, user, (tx) =>
    tx.select({ stockKeyId: balance.stockKeyId, qtyBase: balance.qtyBase }).from(balance),
  );
  return new Map(rows.map((row) => [row.stockKeyId, row.qtyBase]));
}
