import fc from 'fast-check';
import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import {
  adjustCommand,
  changeStatusCommand,
  generalIssueCommand,
  issueToProductionCommand,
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
import { balance, location, movement, movementLine, stockKey } from '../../../infra/schema';
import {
  branchId,
  clerk,
  countRows,
  ports,
  qty,
  runCommand,
  seedItem,
  seedLocation,
} from '../inventory-fixtures';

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
  };
}

interface LiveKey {
  readonly id: string;
  readonly itemId: string;
  readonly locationId: string;
  readonly locationType: string;
  readonly status: string;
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
        locationId: stockKey.locationId,
        locationType: location.locationType,
        status: stockKey.status,
        onHand: balance.qtyBase,
      })
      .from(stockKey)
      .innerJoin(location, eq(location.id, stockKey.locationId))
      .innerJoin(balance, eq(balance.stockKeyId, stockKey.id)),
  );
  return rows.filter((row) => parseDecimal(row.onHand).greaterThan(0));
}

async function snapshot(database: TestDatabase): Promise<BalanceSnapshot> {
  const balances = await asUser(database, clerk(), (tx) =>
    tx.select({ stockKeyId: balance.stockKeyId, qtyBase: balance.qtyBase }).from(balance),
  );
  return {
    movements: await countRows(movement),
    lines: await countRows(movementLine),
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

/** Shared success / allowed-refusal path for tryCommand and reverseOne (R10). */
  readonly database: TestDatabase;
  readonly world: SimWorld;
}): Promise<void> {
  const before = await snapshot(args.database);
  try {
  } catch (error) {
    if (!(error instanceof InventoryRefusal) || !isAllowedRefusal(error.refusalCode)) {
      throw error;
    }
    args.world.refusals.add(error.refusalCode);
    assertUnchanged(before, await snapshot(args.database), error.refusalCode);
  }
  await checkAllInvariants(args.database, clerk());
}

  readonly database: TestDatabase;
  readonly world: SimWorld;
  readonly command: CommandDefinition<I, R>;
  readonly reversible: boolean;
  readonly kind?: StepKind;
}): Promise<void> {
  await runGuardedCommand({
    database: args.database,
    world: args.world,
      if (args.reversible) {
      }
      if (args.kind !== undefined) {
        args.world.postedKinds.add(args.kind);
      }
    },
  });
}

  context: StepContext,
  command: CommandDefinition<I, { movementId: string }>,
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
  await runGuardedCommand({
    database: context.database,
    world: context.world,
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
}): Promise<void> {
  await postReversible(args.context, args.command, {
    ...args.context.envelope,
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
};

/**
 * Heavier on stock-in, reverse and refusal kinds so TC4/TC5 are not vacuous.
 * INV-T33b kinds stay low-weight to keep the file near the ~90 s budget.
 */
  { weight: 4, arbitrary: fc.constant<StepKind>('receive') },
  { weight: 2, arbitrary: fc.constant<StepKind>('putAway') },
  { weight: 1, arbitrary: fc.constant<StepKind>('adjustDown') },
);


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
