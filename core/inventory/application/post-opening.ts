import { inventoryCommandErrors, type OpeningBalanceCommand } from '@loomtiq/contracts';
import { type CommandSession } from '@loomtiq/write';
import { locationTypeSchema } from '../domain/location-type';
import { checkMovementLine, coreMovementTypes, type MovementType } from '../domain/movement-type';
import { ensureVirtualLocation } from '../infra/location-repository';
import {
  asStockStatus,
  assertInboundVariantsBelong,
  finishInboundLines,
  increaseInboundBalances,
  loadActiveItemCopy,
  loadBranchTargetLocation,
  prepareInboundLineBody,
  refuseMovementLineProblem,
  storeInboundLedger,
  type InboundLineDraft,
  type PostedInbound,
} from './create-stock';
import { refuseWith } from './line-support';
import type { InventoryPorts } from './ports';

type OpeningLine = OpeningBalanceCommand['lines'][number];

const OPENING_BALANCE_KEY = 'opening_balance';

export interface OpeningContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

function openingMovementType(): MovementType {
  const found = coreMovementTypes.find((type) => type.key === OPENING_BALANCE_KEY);
  if (!found) {
    throw new Error(`The core movement types have no "${OPENING_BALANCE_KEY}" type.`);
  }
  return found;
}

async function prepareLine(
  session: CommandSession<OpeningBalanceCommand>,
  context: OpeningContext,
  placed: { line: OpeningLine; index: number; openingLocationId: string },
): Promise<InboundLineDraft> {
  const { line, index, openingLocationId } = placed;
  const field = `lines.${index}`;
  const { tx } = session;
  if (line.unitCost !== undefined) {
    refuseWith(inventoryCommandErrors.notSupportedYet, `${field}.unitCost`, 'unitCost');
  }
  const item = await loadActiveItemCopy(tx, line.itemId, field);
  const target = await loadBranchTargetLocation(tx, {
    branchId: context.branchId,
    locationId: line.toLocationId,
  });
  const status = asStockStatus(line.status);
  const [problem] = checkMovementLine(openingMovementType(), {
    from: { locationId: openingLocationId, locationType: 'opening', status },
    to: {
      locationId: target.id,
      locationType: locationTypeSchema.parse(target.locationType),
      status,
    },
    reasonCode: null,
    sourceDocumentType: null,
  });
  if (problem) {
    refuseMovementLineProblem(`${field}.toLocationId`, problem);
  }
  return prepareInboundLineBody({
    tx,
    ports: context.ports,
    field,
    item,
    quantity: line.quantity,
    variantId: line.variantId,
    branchId: context.branchId,
    status,
    statusReason: null,
    fromLocationId: openingLocationId,
    toLocationId: target.id,
  });
}

export type PostedOpening = PostedInbound;

/** Posts the opening balance in the command's transaction: keys, ledger, then balances. */
export async function postOpening(
  session: CommandSession<OpeningBalanceCommand>,
  context: OpeningContext,
): Promise<PostedOpening> {
  const openingLocationId = await ensureVirtualLocation(session.tx, session.stamp, {
    branchId: context.branchId,
    type: 'opening',
  });
  const openingVariantLines = session.input.lines.map((line, index) => ({
    itemId: line.itemId,
    variantId: line.variantId,
    field: `lines.${index}`,
  }));
  await assertInboundVariantsBelong(session.tx, openingVariantLines);
  const drafts: InboundLineDraft[] = [];
  for (const [index, line] of session.input.lines.entries()) {
    drafts.push(await prepareLine(session, context, { line, index, openingLocationId }));
  }
  const prepared = await finishInboundLines(session, drafts);
  const posted = await storeInboundLedger(session, {
    branchId: context.branchId,
    movementType: OPENING_BALANCE_KEY,
    commandId: session.input.commandId,
    businessDate: session.input.businessDate,
    note: session.input.note ?? null,
    sourceDocument: null,
    prepared,
  });
  await increaseInboundBalances(session, context.branchId, prepared);
  return posted;
}
