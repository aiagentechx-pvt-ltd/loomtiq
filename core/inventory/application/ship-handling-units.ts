import { permissionKey } from '@loomtiq/auth';
import {
  moveHandlingUnitsResultSchema,
  shipHandlingUnitsCommandSchema,
  type MoveHandlingUnitsResult,
  type ShipHandlingUnitsCommand,
} from '@loomtiq/contracts';
import type { AuditedRow, CommandDefinition, CommandSession } from '@loomtiq/write';
import { shipSave } from '../domain/permissions';
import { setHandlingUnitParent } from '../infra/handling-unit-repository';
import { assertBranchInScope } from './create-stock';
import { unitTakenOutAudit } from './move-handling-units';
import {
  lockMovingKeys,
  movingAt,
  unitsLeavingParents,
  type MovingKey,
  type UnitNamedByLine,
  type UnitTakenOut,
} from './post-handling-unit-move';
import { postSinkLines, type SinkCommand } from './post-sink';
import { loadPostingLookups, type PostingLookups } from './posting-lookups';
import type { SinkStockFactoryInput } from './sink-stock';

const MOVEMENT_TYPE = 'ship';

interface PostedShipment {
  readonly result: MoveHandlingUnitsResult;
  readonly unitsTakenOut: readonly UnitTakenOut[];
}

/** One sink line per content key: its whole on-hand, in the item's base unit. */
function sinkLinesOf(
  moving: readonly MovingKey<UnitNamedByLine>[],
  lookups: PostingLookups,
  branchId: string,
): SinkCommand['lines'] {
  return moving.map(({ content, lineIndex }) => {
    const { item } = lookups.stockKeyWithPlace({
      branchId,
      stockKeyId: content.stockKeyId,
      field: `lines.${lineIndex}`,
    });
    const baseUnit = lookups.unitCodes.get(item.baseUnitId);
    if (baseUnit === undefined) {
      throw new Error(`Item ${item.id} has base unit ${item.baseUnitId}, which has no unit code.`);
    }
    return { stockKeyId: content.stockKeyId, quantity: { value: content.onHand, unit: baseUnit } };
  });
}

/**
 * Locks the units and their contents through the whole-unit move path, takes each named unit off
 * its parent, then posts every content key to the customer through the sink path, in one movement.
 * The units lock before the balances, as in every posting.
 */
async function postShipment(
  session: CommandSession<ShipHandlingUnitsCommand>,
  factory: SinkStockFactoryInput,
): Promise<PostedShipment> {
  const { input, tx } = session;
  const { trees, moving } = await lockMovingKeys(tx, input.lines, factory.branchId);
  const lookups = await loadPostingLookups(tx, factory.ports, {
    stockKeyIds: moving.map(({ content }) => content.stockKeyId),
    itemIds: [],
    locationIds: [],
  });
  const command: SinkCommand = {
    commandId: input.commandId,
    businessDate: input.businessDate,
    note: input.note,
    sourceDocument: input.sourceDocument,
    lines: sinkLinesOf(moving, lookups, factory.branchId),
  };
  const unitsTakenOut = unitsLeavingParents(trees, input.lines);
  await setHandlingUnitParent(tx, session.stamp, {
    handlingUnitIds: unitsTakenOut.map((unit) => unit.handlingUnitId),
    parentHandlingUnitId: null,
  });
  const stored = await postSinkLines(
    { tx, stamp: session.stamp, actor: session.actor, input: command },
    factory,
    { type: MOVEMENT_TYPE, command, lookups },
  );
  const lines = stored.lines.map((line, index) => ({
    handlingUnitId: movingAt(moving, index).content.handlingUnitId,
    ...line,
  }));
  return { result: { ...stored, commandId: input.commandId, lines }, unitsTakenOut };
}

/**
 * Ships whole handling units, with every unit nested in them, from storage or staging to the
 * customer in one `ship` movement. A unit named alone leaves its parent. Nothing ships unless
 * every key of every named unit can.
 */
export function shipHandlingUnitsCommand(
  factory: SinkStockFactoryInput,
): CommandDefinition<ShipHandlingUnitsCommand, MoveHandlingUnitsResult> {
  return {
    module: 'inventory',
    name: 'ship_handling_units',
    permission: { kind: 'catalogue', key: permissionKey(shipSave) },
    schema: shipHandlingUnitsCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: moveHandlingUnitsResultSchema,
    handle: async (session) => {
      assertBranchInScope(session.scope, factory.branchId);
      const { result, unitsTakenOut } = await postShipment(session, factory);
      const movementAudit: AuditedRow = {
        entity: 'movement',
        entityId: result.movementId,
        action: 'insert',
        branchId: factory.branchId,
        fields: [
          { field: 'movement_type', after: MOVEMENT_TYPE },
          { field: 'line_count', after: result.lineIds.length },
        ],
      };
      return { result, auditedRows: [movementAudit, ...unitsTakenOut.map(unitTakenOutAudit)] };
    },
  };
}
