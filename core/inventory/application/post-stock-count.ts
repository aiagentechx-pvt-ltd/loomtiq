import {
  postStockCountCommandSchema,
  postStockCountResultSchema,
  stockCountAdjustmentReason,
  stockCountErrors,
  stockCountLimits,
  type PostStockCountCommand,
  type PostStockCountResult,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import { compareDecimal } from '@loomtiq/decimal';
import {
  deriveCommandId,
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import { stockCountApprove } from '../domain/permissions';
import { countVariance, splitIntoBatches, stockCountAllows } from '../domain/stock-count';
import { readOnHandByKey } from '../infra/balance-repository';
import { findItemCopies } from '../infra/item-copy-repository';
import {
  findLinesToPost,
  markStockCountPosted,
  releaseCountFreeze,
  setPostedMovements,
  type CountLineToPost,
  type StockCountRecord,
} from '../infra/stock-count-repository';
import { assertBranchInScope } from './create-stock';
import { refuseWith } from './line-support';
import { lockStockToAdjust } from './lock-stock-first';
import type { InventoryPorts } from './ports';
import { postSinkLines, type SinkCommand } from './post-sink';
import { loadPostingLookups, type PostingLookups } from './posting-lookups';
import { lockedStockCountOf, stockCountVersionConflict } from './stock-count-lock';

const POSTED_STATE = 'posted' as const;
const ADJUSTMENT_TYPE = 'adjustment';
const ZERO_QUANTITY = '0';
const FIRST_BATCH_NUMBER = 1;

export interface PostStockCountFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

type Session = CommandSession<PostStockCountCommand>;

interface VarianceLine {
  readonly stockKeyId: string;
  readonly varianceBase: string;
  readonly unitCode: string;
}

function refuseIfPosterCounted(
  count: StockCountRecord,
  lines: readonly CountLineToPost[],
  actorId: string,
): void {
  if (lines.some((line) => line.countedById === actorId)) {
    refuseWith(stockCountErrors.posterCounted, 'stockCountId', `${count.number} ${actorId}`);
  }
}

function assertFreezeHeld(
  lines: readonly CountLineToPost[],
  onHandByKey: ReadonlyMap<string, string>,
): void {
  for (const line of lines) {
    const onHand = onHandByKey.get(line.stockKeyId) ?? ZERO_QUANTITY;
    if (compareDecimal(onHand, line.expectedBase) !== 0) {
      throw new Error(
        `The freeze did not hold for stock key ${line.stockKeyId}: expected ${line.expectedBase}, on-hand ${onHand}.`,
      );
    }
  }
}

function countedBaseOf(line: CountLineToPost): string {
  if (line.countedBase === null) {
    throw new Error(`Stock count line ${line.id} has no counted quantity.`);
  }
  return line.countedBase;
}

async function varianceLinesOf(
  tx: AppDatabase,
  factory: PostStockCountFactoryInput,
  lines: readonly CountLineToPost[],
): Promise<VarianceLine[]> {
  const items = await findItemCopies(tx, [...new Set(lines.map((line) => line.itemId))]);
  const unitCodes = await factory.ports.unitCodes(tx, [
    ...new Set([...items.values()].map((item) => item.baseUnitId)),
  ]);
  const variances: VarianceLine[] = [];
  for (const line of lines) {
    const varianceBase = countVariance(line.expectedBase, countedBaseOf(line));
    if (compareDecimal(varianceBase, ZERO_QUANTITY) === 0) {
      continue;
    }
    const item = items.get(line.itemId);
    if (!item) {
      throw new Error(
        `Stock count line ${line.id} names item ${line.itemId}, which has no item copy.`,
      );
    }
    const unitCode = unitCodes.get(item.baseUnitId);
    if (unitCode === undefined) {
      throw new Error(`Item ${item.id} has base unit ${item.baseUnitId}, which has no unit code.`);
    }
    variances.push({ stockKeyId: line.stockKeyId, varianceBase, unitCode });
  }
  return variances;
}

function sinkCommandOf(
  input: PostStockCountCommand,
  batch: readonly VarianceLine[],
  batchNumber: number,
): SinkCommand {
  return {
    commandId: deriveCommandId(input.commandId, `count-variance-${batchNumber}`),
    businessDate: input.businessDate,
    reasonCode: stockCountAdjustmentReason,
    lines: batch.map((line) => ({
      stockKeyId: line.stockKeyId,
      quantity: { value: line.varianceBase, unit: line.unitCode },
    })),
  };
}

/**
 * Several batches lock their stock together first. Their balances are in key order already, but a later
 * batch would lock its units and make its adjustment keys after the balances of the first.
 */
async function lockVariances(
  session: Session,
  branchId: string,
  counted: { readonly variances: readonly VarianceLine[]; readonly lookups: PostingLookups },
): Promise<void> {
  await lockStockToAdjust(
    session,
    branchId,
    counted.variances.flatMap(({ stockKeyId, varianceBase }) => {
      const key = counted.lookups.stockKey(stockKeyId);
      const gainsStock = compareDecimal(varianceBase, ZERO_QUANTITY) > 0;
      // A key that cannot be read is refused by its posting, so only the locks leave it out.
      return key === undefined ? [] : [{ key, gainsStock }];
    }),
  );
}

async function postVarianceBatches(
  session: Session,
  factory: PostStockCountFactoryInput,
  variances: readonly VarianceLine[],
): Promise<{ movementIds: string[]; auditedRows: AuditedRow[] }> {
  const batches = splitIntoBatches(variances, stockCountLimits.adjustmentLinesMax);
  const lookups = await loadPostingLookups(session.tx, factory.ports, {
    stockKeyIds: variances.map((variance) => variance.stockKeyId),
    itemIds: [],
    locationIds: [],
  });
  if (batches.length > 1) {
    await lockVariances(session, factory.branchId, { variances, lookups });
  }
  const movementIds: string[] = [];
  const auditedRows: AuditedRow[] = [];
  for (const [batchIndex, batch] of batches.entries()) {
    const command = sinkCommandOf(session.input, batch, batchIndex + FIRST_BATCH_NUMBER);
    const posted = await postSinkLines(
      { tx: session.tx, stamp: session.stamp, actor: session.actor, input: command },
      factory,
      { type: ADJUSTMENT_TYPE, command, lookups },
    );
    movementIds.push(posted.movementId);
    auditedRows.push({
      entity: 'movement',
      entityId: posted.movementId,
      action: 'insert',
      branchId: factory.branchId,
      fields: [
        { field: 'movement_type', after: ADJUSTMENT_TYPE },
        { field: 'line_count', after: posted.lineIds.length },
      ],
    });
  }
  return { movementIds, auditedRows };
}

function postedRowOf(count: StockCountRecord, movementIds: readonly string[]): AuditedRow {
  return {
    entity: 'stock_count',
    entityId: count.id,
    action: 'update',
    branchId: count.branchId,
    fields: [
      { field: 'state', before: count.state, after: POSTED_STATE },
      { field: 'posted_movement_ids', before: [], after: [...movementIds] },
    ],
  };
}

async function postCount(session: Session, factory: PostStockCountFactoryInput) {
  const { input, tx, stamp, actor } = session;
  assertBranchInScope(session.scope, factory.branchId);
  const count = await lockedStockCountOf(tx, input.stockCountId, factory.branchId);
  if (!stockCountAllows(count.state, 'post')) {
    refuseWith(stockCountErrors.stateNotAllowed, 'stockCountId', `${count.number} ${count.state}`);
  }
  if (count.version !== input.expectedVersion) {
    throw stockCountVersionConflict(count);
  }
  const lines = await findLinesToPost(tx, count.id);
  refuseIfPosterCounted(count, lines, actor.id);
  const onHandByKey = await readOnHandByKey(
    tx,
    lines.map((line) => line.stockKeyId),
  );
  assertFreezeHeld(lines, onHandByKey);
  const variances = await varianceLinesOf(tx, factory, lines);
  const written = await markStockCountPosted(tx, {
    current: count,
    stamp,
    postedOn: input.businessDate,
    postedByName: actor.label,
  });
  if (written === 'conflict') {
    throw stockCountVersionConflict(count);
  }
  await releaseCountFreeze(tx, { stockCountId: count.id, stamp });
  const posted = await postVarianceBatches(session, factory, variances);
  await setPostedMovements(tx, {
    stockCountId: count.id,
    stamp,
    movementIds: posted.movementIds,
  });
  return {
    result: {
      commandId: input.commandId,
      stockCountId: count.id,
      state: POSTED_STATE,
      version: count.version + 1,
      movementIds: posted.movementIds,
    },
    auditedRows: [postedRowOf(count, posted.movementIds), ...posted.auditedRows],
  };
}

/** Posts a reviewed stock count: marks it posted, releases the freeze and posts the variances. */
export function postStockCountCommand(
  factory: PostStockCountFactoryInput,
): CommandDefinition<PostStockCountCommand, PostStockCountResult> {
  return {
    module: 'inventory',
    name: 'post_stock_count',
    permission: { kind: 'catalogue', key: permissionKey(stockCountApprove) },
    schema: postStockCountCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: postStockCountResultSchema,
    handle: async (session) => postCount(session, factory),
  };
}
