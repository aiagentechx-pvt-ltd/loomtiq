import { permissionKey } from '@loomtiq/auth';
import {
  dispatchErrors,
  dispatchGateOutResultSchema,
  recordDispatchGateOutSchema,
  type DispatchGateOutResult,
  type RecordDispatchGateOutInput,
} from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';
import {
  deriveCommandId,
  WriteError,
  WriteErrorCode,
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import { gateOutSave } from '../domain/permissions';
import {
  findDispatchLines,
  markDispatchShipped,
  type StoredDispatchLine,
} from '../infra/dispatch-repository';
import { assertBranchInScope, type CreateDispatchOptions } from './create-dispatch';
import { assertLifeLeft, leavingKeysOfDispatch } from './dispatch-life-check';
import type { HandlingUnitFacts } from './ports';
import { DISPATCH_FIELD, lockReadyDispatch, refuseWith, ShippingRefusal } from './refusal';

/** Where the owner of stock puts a refusal about a unit itself, not about the stock in it. */
const UNIT_FIELD = /^lines(\.\d+\.handlingUnitId)?$/;

const refuseUnitChanged = (detail: string): never =>
  refuseWith(dispatchErrors.dispatchUnitChanged, DISPATCH_FIELD, detail);

/** Each named unit once, in line order: a unit has one dispatch line per stock key it holds. */
const namedUnitIdsOf = (lines: readonly StoredDispatchLine[]): string[] => [
  ...new Set(lines.flatMap((line) => line.namedUnitId ?? [])),
];

/**
 * The pass lists what each unit held at create: the same keys and quantities, no more and no less.
 * It holds no lock on the units; the posting compares again under its own. This one comes first
 * because its refusal names the dispatch and the unit in the guard's words.
 */
export function assertUnitsUnchanged(
  dispatchNumber: string,
  lines: readonly StoredDispatchLine[],
  facts: ReadonlyMap<string, HandlingUnitFacts>,
): void {
  for (const unitId of namedUnitIdsOf(lines)) {
    const listed = lines.filter((line) => line.namedUnitId === unitId);
    const contents = facts.get(unitId)?.contents ?? [];
    const onHandByKey = new Map(contents.map((held) => [held.stockKeyId, held.onHand]));
    const isUnchanged =
      listed.length === onHandByKey.size &&
      listed.every(({ stockKeyId, quantityValue }) => {
        const onHand = onHandByKey.get(stockKeyId);
        return onHand !== undefined && compareDecimal(onHand, quantityValue) === 0;
      });
    if (!isUnchanged) {
      refuseUnitChanged(`${dispatchNumber}: unit ${listed[0]?.namedUnitCode}`);
    }
  }
}

/** Each named unit with what the dispatch lists for it, which is all that may leave with it. */
function unitLinesOf(lines: readonly StoredDispatchLine[]) {
  return namedUnitIdsOf(lines).map((handlingUnitId) => ({
    handlingUnitId,
    expectedContents: lines
      .filter((line) => line.namedUnitId === handlingUnitId)
      .map(({ stockKeyId, quantityValue, quantityUnit }) => ({
        stockKeyId,
        baseQuantity: { value: quantityValue, unit: quantityUnit },
      })),
  }));
}

/**
 * A unit emptied, refilled, shipped or nested after the check gets a plain `WRITE-001` at the
 * unit from the owner of stock. The guard sees a changed unit; every other error stays as it is.
 */
export function rethrowUnitRefusal(dispatchNumber: string, error: unknown): never {
  const isPlainRefusal =
    error instanceof WriteError &&
    !(error instanceof ShippingRefusal) &&
    error.code === WriteErrorCode.invalid;
  const refused = isPlainRefusal && error.fields?.find(({ field }) => UNIT_FIELD.test(field));
  if (refused) {
    refuseUnitChanged(`${dispatchNumber}: ${refused.message}`);
  }
  throw error;
}

function shippedAudit(
  target: { dispatchId: string; branchId: string },
  movements: { shipMovementId: string | null; shipUnitsMovementId: string | null },
): AuditedRow {
  return {
    entity: 'dispatch',
    entityId: target.dispatchId,
    action: 'update',
    branchId: target.branchId,
    fields: [
      { field: 'status', before: 'ready', after: 'shipped' },
      { field: 'ship_movement_id', before: null, after: movements.shipMovementId },
      { field: 'ship_units_movement_id', before: null, after: movements.shipUnitsMovementId },
    ],
  };
}

/**
 * Takes the whole units and then the loose lines out to the customer; null for a kind not listed.
 * Units go first because inventory locks units before balances in every posting: the other order
 * could deadlock with someone packing the same stock. A dispatch of both kinds posts twice, so it
 * first locks the stock of both.
 */
async function shipLines(
  options: CreateDispatchOptions,
  session: CommandSession<RecordDispatchGateOutInput>,
  dispatch: { id: string; number: string; lines: readonly StoredDispatchLine[] },
) {
  const { branchId, ports } = options;
  const { tx, input, executeNested } = session;
  const { id, number, lines } = dispatch;
  const call = { executeNested, branchId, companyId: await ports.companyOfBranch(tx, branchId) };
  const shared = {
    businessDate: options.businessDate,
    sourceDocument: { type: 'dispatch', id, code: number },
  };
  const looseLines = lines.filter((line) => line.namedUnitId === null);
  const unitLines = unitLinesOf(lines);
  if (looseLines.length > 0 && unitLines.length > 0) {
    await ports
      .lockStockToShip(session, {
        branchId,
        stockKeyIds: lines.map((line) => line.stockKeyId),
        handlingUnitIds: unitLines.map((line) => line.handlingUnitId),
      })
      .catch((error: unknown) => rethrowUnitRefusal(number, error));
  }
  let shipMovementId: string | null = null;
  let shipUnitsMovementId: string | null = null;
  if (unitLines.length > 0) {
    const command = {
      ...shared,
      commandId: deriveCommandId(input.commandId, 'ship_units'),
      lines: unitLines,
    };
    const shipped = await ports
      .shipUnits({ ...call, command })
      .catch((error: unknown) => rethrowUnitRefusal(number, error));
    shipUnitsMovementId = shipped.movementId;
  }
  if (looseLines.length > 0) {
    const command = {
      ...shared,
      commandId: deriveCommandId(input.commandId, 'ship'),
      lines: looseLines.map(({ stockKeyId, quantityValue, quantityUnit }) => ({
        stockKeyId,
        quantity: { value: quantityValue, unit: quantityUnit },
      })),
    };
    shipMovementId = (await ports.shipStock({ ...call, command })).movementId;
  }
  return { shipMovementId, shipUnitsMovementId };
}

/**
 * Lets a ready dispatch through the gate: takes its stock out to the customer and marks it
 * `shipped`, in one transaction. Nothing is kept unless all of it can leave.
 */
export function recordDispatchGateOutCommand(
  options: CreateDispatchOptions,
): CommandDefinition<RecordDispatchGateOutInput, DispatchGateOutResult> {
  const { branchId, ports, businessDate } = options;
  return {
    module: 'shipping',
    name: 'record_dispatch_gate_out',
    permission: { kind: 'catalogue', key: permissionKey(gateOutSave) },
    schema: recordDispatchGateOutSchema,
    commandId: (input) => input.commandId,
    resultSchema: dispatchGateOutResultSchema,
    handle: async (session) => {
      const { tx, input, scope, stamp, actor } = session;
      const { dispatchId, commandId } = input;
      assertBranchInScope(scope, branchId);
      const { id, number } = await lockReadyDispatch(tx, { dispatchId, branchId });
      const lines = await findDispatchLines(tx, id);
      const unitIds = namedUnitIdsOf(lines);
      if (unitIds.length > 0) {
        assertUnitsUnchanged(number, lines, await ports.describeHandlingUnits(tx, unitIds));
      }
      const leaving = leavingKeysOfDispatch(number, lines);
      await assertLifeLeft(session, { branchId, ports, day: businessDate }, leaving);
      const movements = await shipLines(options, session, { id, number, lines });
      const shippedBy = { id: actor.id, name: actor.label };
      if (!(await markDispatchShipped(tx, { dispatchId: id, shippedBy, ...movements, stamp }))) {
        refuseWith(dispatchErrors.dispatchAlreadyShipped, DISPATCH_FIELD, number);
      }
      const { shipMovementId, shipUnitsMovementId } = movements;
      const shipMovementIds = [shipMovementId, shipUnitsMovementId].filter((one) => one !== null);
      return {
        result: { commandId, dispatchId: id, shipMovementIds, shippedAt: stamp.at.toISOString() },
        auditedRows: [shippedAudit({ dispatchId: id, branchId }, movements)],
      };
    },
  };
}
