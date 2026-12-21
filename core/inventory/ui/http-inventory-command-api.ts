import { z } from 'zod';
import {
  inventoryMovementPaths,
  movementResultSchema,
  placeResultSchema,
  productionResultSchema,
  receiveResultSchema,
  type AdjustCommand,
  type ChangeStatusCommand,
  type GeneralIssueCommand,
  type IssueToProductionCommand,
  type MovementResult,
  type OpeningBalanceCommand,
  type PlaceResult,
  type ProductionReportCommand,
  type ProductionResult,
  type PutAwayCommand,
  type ReceiveCommand,
  type ReceiveResult,
  type ReturnFromProductionCommand,
  type ReverseCommand,
  type ScrapCommand,
  type ShipCommand,
  type TransferCommand,
} from '@loomtiq/contracts';
import { readCommandRefusal, refusalSentence } from '@loomtiq/write/envelope';

const envelopeSchema = z.object({ ['data']: z.unknown() });

/**
 * The server judged the command and refused it: the stable code and the first field, when present.
 * An answer that does not judge the command is a `CommandNotJudgedError`, never this.
 */
export class InventoryCommandFailure extends Error {
  readonly outcome = 'refused';
  readonly code: string;
  readonly field: string | undefined;
  /** The first refusal field's detail, such as another count's number or a line limit. */
  readonly fieldMessage: string | undefined;

  constructor(input: { code: string; message: string; field?: string; fieldMessage?: string }) {
    super(input.message);
    this.name = 'InventoryCommandFailure';
    this.code = input.code;
    this.field = input.field;
    this.fieldMessage = input.fieldMessage;
  }
}

export interface InventoryCommandApi {
  receiveStock(command: ReceiveCommand): Promise<ReceiveResult>;
  putAway(command: PutAwayCommand): Promise<PlaceResult>;
  transfer(command: TransferCommand): Promise<PlaceResult>;
  adjust(command: AdjustCommand): Promise<MovementResult>;
  changeStatus(command: ChangeStatusCommand): Promise<MovementResult>;
  issueToProduction(command: IssueToProductionCommand): Promise<PlaceResult>;
  returnFromProduction(command: ReturnFromProductionCommand): Promise<PlaceResult>;
  generalIssue(command: GeneralIssueCommand): Promise<MovementResult>;
  ship(command: ShipCommand): Promise<MovementResult>;
  scrap(command: ScrapCommand): Promise<MovementResult>;
  openingBalance(command: OpeningBalanceCommand): Promise<ReceiveResult>;
  productionReport(command: ProductionReportCommand): Promise<ProductionResult>;
  reverseMovement(command: ReverseCommand): Promise<MovementResult>;
}

async function readData(response: Response): Promise<unknown> {
  return envelopeSchema.parse(await response.json()).data;
}

async function refuseNonOk(response: Response): Promise<never> {
  const refusal = await readCommandRefusal(response);
  throw new InventoryCommandFailure({
    code: refusal.code,
    message: refusalSentence(refusal),
    field: refusal.fields?.[0]?.field,
    fieldMessage: refusal.fields?.[0]?.message,
  });
}

export async function postCommand<Result>(options: {
  fetchImpl: typeof fetch;
  path: string;
  command: unknown;
  parse: (value: unknown) => Result;
}): Promise<Result> {
  const response = await options.fetchImpl(options.path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(options.command),
  });
  if (!response.ok) {
    return refuseNonOk(response);
  }
  return options.parse(await readData(response));
}

/** Browser client for the inventory movement command routes. The shell proxies `/v1` to the api. */
export function httpInventoryCommandApi(fetchImpl: typeof fetch = fetch): InventoryCommandApi {
  const post = <Result>(path: string, command: unknown, parse: (value: unknown) => Result) =>
    postCommand({ fetchImpl, path, command, parse });

  return {
    receiveStock: (command) =>
      post(inventoryMovementPaths.receipt, command, (value) => receiveResultSchema.parse(value)),
    putAway: (command) =>
      post(inventoryMovementPaths.putAway, command, (value) => placeResultSchema.parse(value)),
    transfer: (command) =>
      post(inventoryMovementPaths.transfer, command, (value) => placeResultSchema.parse(value)),
    adjust: (command) =>
      post(inventoryMovementPaths.adjustment, command, (value) =>
        movementResultSchema.parse(value),
      ),
    changeStatus: (command) =>
      post(inventoryMovementPaths.statusChange, command, (value) =>
        movementResultSchema.parse(value),
      ),
    issueToProduction: (command) =>
      post(inventoryMovementPaths.issueToProduction, command, (value) =>
        placeResultSchema.parse(value),
      ),
    returnFromProduction: (command) =>
      post(inventoryMovementPaths.returnFromProduction, command, (value) =>
        placeResultSchema.parse(value),
      ),
    generalIssue: (command) =>
      post(inventoryMovementPaths.generalIssue, command, (value) =>
        movementResultSchema.parse(value),
      ),
    ship: (command) =>
      post(inventoryMovementPaths.ship, command, (value) => movementResultSchema.parse(value)),
    scrap: (command) =>
      post(inventoryMovementPaths.scrap, command, (value) => movementResultSchema.parse(value)),
    openingBalance: (command) =>
      post(inventoryMovementPaths.openingBalance, command, (value) =>
        receiveResultSchema.parse(value),
      ),
    productionReport: (command) =>
      post(inventoryMovementPaths.productionReport, command, (value) =>
        productionResultSchema.parse(value),
      ),
    reverseMovement: (command) =>
      post(inventoryMovementPaths.reversal, command, (value) => movementResultSchema.parse(value)),
  };
}
