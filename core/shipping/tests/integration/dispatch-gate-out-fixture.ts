import {
  movementResultSchema,
  moveHandlingUnitsResultSchema,
  shipCommandSchema,
  shipHandlingUnitsCommandSchema,
  type ShipCommand,
  type ShipHandlingUnitsCommand,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import {
  createDispatchCommand,
  recordDispatchGateOutCommand,
  ShippingRefusal,
  type ShippingPorts,
  type UnitContentFacts,
} from '../../index';
import {
  ALL_KEYS,
  callerWith,
  HOST_BUSINESS_DATE,
  type FakeStock,
} from './create-dispatch-fixture';
import { branchOf, home } from './dispatch-fixture';

interface StockPosting {
  readonly commandId: string;
}

/** Writes an audit row and a receipt inside the gate-out's transaction, as a real stock posting does. */
function stockPosting<Input extends StockPosting, Result extends { movementId: string }>(
  posting: Pick<CommandDefinition<Input, Result>, 'name' | 'schema' | 'resultSchema'>,
  resultOf: (input: Input, movementId: string) => Result,
): CommandDefinition<Input, Result> {
  return {
    ...posting,
    module: 'stock',
    permission: { kind: 'authenticated' },
    commandId: (input) => input.commandId,
    handle: ({ input }) => {
      const result = resultOf(input, uuidv7());
      const fields = [{ field: 'movement_type', after: 'ship' }];
      return Promise.resolve({
        result,
        auditedRows: [
          {
            entity: 'movement',
            entityId: result.movementId,
            action: 'insert',
            branchId: branchOf(home()),
            fields,
          },
        ],
      });
    },
  };
}

/** The owner of stock at gate-out: records what it is sent, and posts, waits or refuses as told. */
export class FakeShipping {
  readonly lockedStock: Parameters<ShippingPorts['lockStockToShip']>[1][] = [];
  readonly stockCommands: ShipCommand[] = [];
  readonly unitCommands: ShipHandlingUnitsCommand[] = [];
  readonly movementIds: string[] = [];
  describeCalls = 0;
  /** What a unit holds now, when that is no longer what it held at create. */
  readonly changedContents = new Map<string, readonly UnitContentFacts[]>();
  lockRefusal: Error | null = null;
  stockRefusal: Error | null = null;
  unitRefusal: Error | null = null;
  /** The unit posting, the first of the two, does not finish before this does. */
  hold: Promise<void> = Promise.resolve();

  constructor(private readonly stock: FakeStock) {}

  ports(): ShippingPorts {
    const stockPorts = this.stock.ports();
    const describeHandlingUnits: ShippingPorts['describeHandlingUnits'] = async (tx, unitIds) => {
      this.describeCalls += 1;
      const units = await stockPorts.describeHandlingUnits(tx, unitIds);
      return new Map(
        [...units].map(([id, unit]) => [
          id,
          { ...unit, contents: this.changedContents.get(id) ?? unit.contents },
        ]),
      );
    };
    return {
      ...stockPorts,
      describeHandlingUnits,
      lockStockToShip: async (_session, stock) => {
        this.lockedStock.push(stock);
        if (this.lockRefusal) {
          throw this.lockRefusal;
        }
      },
      shipStock: async ({ executeNested, command }) => {
        this.stockCommands.push(command);
        if (this.stockRefusal) {
          throw this.stockRefusal;
        }
        const posting = stockPosting(
          { name: 'ship', schema: shipCommandSchema, resultSchema: movementResultSchema },
          ({ commandId, lines }, movementId) => ({
            commandId,
            movementId,
            lineIds: lines.map(() => uuidv7()),
          }),
        );
        return this.posted(await executeNested(posting, command));
      },
      shipUnits: async ({ executeNested, command }) => {
        this.unitCommands.push(command);
        await this.hold;
        if (this.unitRefusal) {
          throw this.unitRefusal;
        }
        const heldKeys = this.stock.contentKeysOf(command.lines.map((line) => line.handlingUnitId));
        const lines = heldKeys.map((key) => ({
          ...key,
          lineId: uuidv7(),
          toStockKeyId: uuidv7(),
        }));
        const posting = stockPosting(
          {
            name: 'ship_handling_units',
            schema: shipHandlingUnitsCommandSchema,
            resultSchema: moveHandlingUnitsResultSchema,
          },
          ({ commandId }, movementId) => ({
            commandId,
            movementId,
            lineIds: lines.map((line) => line.lineId),
            lines,
          }),
        );
        return this.posted(await executeNested(posting, command));
      },
    };
  }

  private posted<Result extends { movementId: string }>(result: Result): Result {
    this.movementIds.push(result.movementId);
    return result;
  }
}

type DispatchedLine =
  | { kind: 'stock'; stockKeyId: string; quantity: { value: string; unit: string } }
  | { kind: 'unit'; handlingUnitId: string };

/** A ready dispatch made by the create command, so its lines are real snapshots. */
export async function readyDispatch(
  stock: FakeStock,
  lines: readonly DispatchedLine[],
): Promise<{ dispatchId: string; number: string }> {
  const command = createDispatchCommand({
    branchId: branchOf(home()),
    ports: stock.ports(),
    businessDate: HOST_BUSINESS_DATE,
  });
  const created = await executeCommand(await callerWith(home().users.corporate), command, {
    commandId: uuidv7(),
    businessDate: HOST_BUSINESS_DATE,
    customerName: 'Customer A',
    customerReference: 'ORD-0001',
    vehicleRef: 'TRK-4471',
    driverName: 'Driver A',
    lines,
  });
  return created.data;
}

/** Sends a gate-out as the corporate user, with every key unless the test names the keys or the branch. */
export async function gateOutWith(
  shipping: FakeShipping,
  body: object,
  {
    granted = ALL_KEYS,
    branchId = branchOf(home()),
    businessDate = HOST_BUSINESS_DATE,
  }: { granted?: string[]; branchId?: string; businessDate?: string } = {},
) {
  const command = recordDispatchGateOutCommand({
    branchId,
    ports: shipping.ports(),
    businessDate,
  });
  return executeCommand(await callerWith(home().users.corporate, granted), command, body);
}

/** The code of the shipping refusal an attempt ends in; any other outcome fails the test. */
export async function refusalCodeOf(attempt: Promise<unknown>): Promise<string> {
  const refusal = await attempt.then(
    () => null,
    (error: unknown) => error,
  );
  if (!(refusal instanceof ShippingRefusal)) {
    throw new Error(`expected a shipping refusal, got ${String(refusal)}`);
  }
  return refusal.toBody().code;
}
