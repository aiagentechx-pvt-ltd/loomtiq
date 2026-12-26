import { permissionKey } from '@loomtiq/auth';
import {
  changeHandlingUnitStatusCommandSchema,
  holdReleasedReasonCode,
  inventoryCommandErrors,
  moveHandlingUnitsResultSchema,
  type ChangeHandlingUnitStatusCommand,
  type MoveHandlingUnitsResult,
} from '@loomtiq/contracts';
import type { CommandDefinition, CommandSession } from '@loomtiq/write';
import { statusChangeSave } from '../domain/permissions';
import { AWAITING_QC } from '../domain/receipt-status';
import type { StockKeyRecord } from '../infra/stock-key-repository';
import { statusChangeAudit } from './change-status';
import { assertBranchInScope } from './create-stock';
import type { UnitTrees } from './handling-unit-contents';
import { refuse, refuseWith } from './line-support';
import { finishMoveLines, type MoveLineDraft } from './move-stock';
import type { InventoryPorts } from './ports';
import {
  lockMovingKeys,
  movingAt,
  namedUnitOf,
  wholeOnHandOf,
  type MovingKey,
  type UnitNamedByLine,
} from './post-handling-unit-move';
import {
  dimensionsWithStatus,
  refuseDisallowedStatusChange,
  storeStatusChange,
  type StatusTarget,
} from './post-status-change';
import { loadPostingLookups, type PostingLookups } from './posting-lookups';

const NOTHING_TO_HOLD = 'Nothing in this handling unit is available, so there is nothing to hold.';
const NOTHING_TO_RELEASE = 'Nobody put stock in this handling unit on hold.';

type UnitKey = MovingKey<UnitNamedByLine>;

export interface ChangeHandlingUnitStatusFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

/** Which stock in a unit changes, what it changes to, and what to say when there is none. */
interface UnitStatusChange {
  readonly reasonCode: string;
  readonly target: StatusTarget;
  readonly isAffected: (key: StockKeyRecord) => boolean;
  readonly nothingToChange: string;
}

/** A hold leaves stock that cannot be used already as it is, so quality's stock stays quality's. */
function unitHold(reasonCode: string): UnitStatusChange {
  return {
    reasonCode,
    target: { toStatus: 'quality_hold', toStatusReason: reasonCode },
    isAffected: (key) => key.status === 'available',
    nothingToChange: NOTHING_TO_HOLD,
  };
}

/** A release frees what a person held. Blocked and damaged stock stays: quality rejected it. */
const unitRelease: UnitStatusChange = {
  reasonCode: holdReleasedReasonCode,
  target: { toStatus: 'available', toStatusReason: null },
  isAffected: (key) => key.status === 'quality_hold',
  nothingToChange: NOTHING_TO_RELEASE,
};

function requireStockKey(lookups: PostingLookups, stockKeyId: string): StockKeyRecord {
  const key = lookups.stockKey(stockKeyId);
  if (key === undefined) {
    throw new Error(`Stock key ${stockKeyId} is in a handling unit but was not read.`);
  }
  return key;
}

/** Only quality frees stock that waits for it, so one such key refuses the whole command. */
function refuseWaitingForQuality(
  moving: readonly UnitKey[],
  lookups: PostingLookups,
  trees: UnitTrees,
): void {
  const waiting = moving.findIndex(
    ({ content }) => requireStockKey(lookups, content.stockKeyId).statusReason === AWAITING_QC,
  );
  if (waiting >= 0) {
    const { field, unitCode } = namedUnitOf(trees, moving, waiting);
    refuseWith(inventoryCommandErrors.dispositionRequired, field, unitCode);
  }
}

/** The keys that change. Every named unit must have at least one. */
function findChangingKeys(
  moving: readonly UnitKey[],
  change: UnitStatusChange,
  { lookups, trees }: { readonly lookups: PostingLookups; readonly trees: UnitTrees },
): UnitKey[] {
  const changing = moving.filter(({ content }) =>
    change.isAffected(requireStockKey(lookups, content.stockKeyId)),
  );
  const changedLines = new Set(changing.map((key) => key.lineIndex));
  const untouched = moving.findIndex((key) => !changedLines.has(key.lineIndex));
  if (untouched >= 0) {
    const { field, unitCode } = namedUnitOf(trees, moving, untouched);
    refuse(field, change.nothingToChange, unitCode);
  }
  return changing;
}

function statusDraft(
  source: { readonly branchId: string; readonly lookups: PostingLookups },
  change: UnitStatusChange,
  { index, unitKey }: { readonly index: number; readonly unitKey: UnitKey },
): MoveLineDraft {
  const { branchId, lookups } = source;
  const { onHand, stockKeyId } = unitKey.content;
  const field = `lines.${unitKey.lineIndex}`;
  const { key, item, place } = lookups.stockKeyWithPlace({ branchId, stockKeyId, field });
  refuseDisallowedStatusChange(
    { key, place },
    {
      toStatus: change.target.toStatus,
      reasonCode: change.reasonCode,
      field: `${field}.handlingUnitId`,
    },
  );
  return {
    index,
    ...wholeOnHandOf(lookups, item, { onHand, field }),
    fromStockKeyId: key.id,
    toDimensions: dimensionsWithStatus(key, change.target),
  };
}

/** Locks the units with everything nested in them, then changes their stock in one movement. */
async function postUnitStatusChange(
  session: CommandSession<ChangeHandlingUnitStatusCommand>,
  factory: ChangeHandlingUnitStatusFactoryInput,
  change: UnitStatusChange,
): Promise<MoveHandlingUnitsResult> {
  const { input, tx } = session;
  const { trees, moving } = await lockMovingKeys(tx, input.lines, factory.branchId);
  const lookups = await loadPostingLookups(tx, factory.ports, {
    stockKeyIds: moving.map(({ content }) => content.stockKeyId),
    itemIds: [],
    locationIds: [],
  });
  if (input.change === 'release') {
    refuseWaitingForQuality(moving, lookups, trees);
  }
  const changingKeys = findChangingKeys(moving, change, { lookups, trees });
  const source = { branchId: factory.branchId, lookups };
  const drafts = changingKeys.map((unitKey, index) =>
    statusDraft(source, change, { index, unitKey }),
  );
  // No room check: every key changes whole, so no unit gets more keys than it has.
  const prepared = (await finishMoveLines(session, drafts)).map((move) => {
    const { field } = namedUnitOf(trees, changingKeys, move.index);
    return { ...move, quantityField: field, stockKeyField: field };
  });
  const stored = await storeStatusChange(session, {
    branchId: factory.branchId,
    prepared,
    fields: {
      commandId: input.commandId,
      businessDate: input.businessDate,
      reasonCode: change.reasonCode,
      note: input.note ?? null,
      dispositionId: null,
    },
  });
  const lines = stored.lines.map((line, index) => ({
    handlingUnitId: movingAt(changingKeys, index).content.handlingUnitId,
    ...line,
  }));
  return { ...stored, commandId: input.commandId, lines };
}

/**
 * Holds whole handling units for a reason, or releases units a person held, with every unit nested
 * in them. The units keep their place and their parent.
 */
export function changeHandlingUnitStatusCommand(
  factory: ChangeHandlingUnitStatusFactoryInput,
): CommandDefinition<ChangeHandlingUnitStatusCommand, MoveHandlingUnitsResult> {
  return {
    module: 'inventory',
    name: 'change_handling_unit_status',
    permission: { kind: 'catalogue', key: permissionKey(statusChangeSave) },
    schema: changeHandlingUnitStatusCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: moveHandlingUnitsResultSchema,
    handle: async (session) => {
      assertBranchInScope(session.scope, factory.branchId);
      const { input } = session;
      const change = input.change === 'hold' ? unitHold(input.reasonCode) : unitRelease;
      const result = await postUnitStatusChange(session, factory, change);
      return {
        result,
        auditedRows: [statusChangeAudit(result, factory.branchId, change.reasonCode)],
      };
    },
  };
}
