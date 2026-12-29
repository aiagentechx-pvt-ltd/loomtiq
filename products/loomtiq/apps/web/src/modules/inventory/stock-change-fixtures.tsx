import { fireEvent, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  holdReleasedReasonCode,
  type ChangeHandlingUnitStatusCommand,
  type ChangeStatusCommand,
  type HandlingUnitView,
  type LedgerRow,
  type MoveHandlingUnitsCommand,
  type PlaceResult,
  type StockLine,
  type TransferCommand,
} from '@loomtiq/contracts';
import { subtractDecimal } from '@loomtiq/decimal';
import {
  httpHandlingUnitApi,
  httpInventoryCommandApi,
  inventorySample,
  MemoryInventoryReadApi,
  StockExplorer,
  type StockChangeSetup,
} from '@loomtiq/inventory/ui';
import type { FetchStub } from '../lost-answer-fixtures';
import { SignedIn } from '../signed-in';

export const movedKeyId = '0199b2a0-7c31-7abc-8def-770000000001';
export const movementId = '0199b2a0-7c31-7abc-8def-770000000002';
export const lineId = '0199b2a0-7c31-7abc-8def-770000000003';
export const targetPlace = {
  id: '0199b2a0-7c31-7abc-8def-770000000004',
  code: 'B-07',
  name: 'Bin 7',
  type: 'storage',
  path: 'WH1/B/07',
};

function sampleLine(isWanted: (line: StockLine) => boolean): StockLine {
  const line = inventorySample.lines.find(isWanted);
  if (!line) throw new Error('The sample has no such stock line.');
  return line;
}

export const looseLine: StockLine = {
  ...sampleLine((line) => line.handlingUnit === null && line.lot !== null),
  status: 'available',
  statusReason: null,
  onHand: { value: '100', unit: 'MTR' },
  reserved: { value: '0', unit: 'MTR' },
  availableToPromise: { value: '100', unit: 'MTR' },
};
export const unitLine: StockLine = {
  ...sampleLine((line) => line.handlingUnit !== null),
  status: 'available',
  statusReason: null,
};

interface Taken {
  stockKeyId: string;
  amount: string;
  movementType: LedgerRow['movementType'];
}

const releasedStock: Partial<StockLine> = { status: 'available', statusReason: null };
const heldFor = (reasonCode: string): Partial<StockLine> => ({
  status: 'quality_hold',
  statusReason: reasonCode,
});

/** The answer to a change of a whole unit: each line also names its unit. */
function unitResult(line: StockLine, result: PlaceResult) {
  const handlingUnitId = line.handlingUnit?.id ?? '';
  return { ...result, lines: result.lines.map((moved) => ({ ...moved, handlingUnitId })) };
}

/** The line with its available quantity worked out again, as the server does after a change. */
function withAvailable(line: StockLine): StockLine {
  const { value, unit } = line.onHand;
  const free = { value: subtractDecimal(value, line.reserved?.value ?? '0'), unit };
  return { ...line, availableToPromise: line.status === 'available' ? free : null };
}

/** The stock of one branch: a change takes from the line and makes a new one, as on the server. */
export class StoreStock extends MemoryInventoryReadApi {
  private readonly ledgerRows: Record<string, LedgerRow[]>;

  constructor(
    private readonly lines: StockLine[],
    private readonly unitChange: Partial<HandlingUnitView> = {},
  ) {
    const ledger: Record<string, LedgerRow[]> = {};
    super({ ...inventorySample, lines, ledger });
    this.ledgerRows = ledger;
  }

  override async handlingUnit(handlingUnitId: string) {
    const unit = await super.handlingUnit(handlingUnitId);
    return unit && { ...unit, ...this.unitChange };
  }

  private take(
    { stockKeyId, amount, movementType }: Taken,
    change: Partial<StockLine>,
    reasonCode: string | null = null,
  ): PlaceResult {
    const index = this.lines.findIndex((line) => line.stockKeyId === stockKeyId);
    const from = this.lines[index];
    if (from === undefined) throw new Error(`No stock line ${stockKeyId}.`);
    const left = subtractDecimal(from.onHand.value, amount);
    const kept =
      left === '0' ? [] : [withAvailable({ ...from, onHand: { ...from.onHand, value: left } })];
    const moved = withAvailable({
      ...from,
      stockKeyId: movedKeyId,
      ...change,
      onHand: { ...from.onHand, value: amount },
    });
    this.lines.splice(index, 1, ...kept, moved);
    const [sampleRow] = Object.values(inventorySample.ledger).flat();
    if (sampleRow === undefined) throw new Error('The sample has no ledger.');
    this.ledgerRows[movedKeyId] = [
      { ...sampleRow, movementId, movementType, reasonCode, quantity: moved.onHand },
    ];
    return {
      commandId: movedKeyId,
      movementId,
      lineIds: [lineId],
      lines: [{ lineId, fromStockKeyId: stockKeyId, toStockKeyId: movedKeyId }],
    };
  }

  transfer(command: TransferCommand): Promise<PlaceResult> {
    const [line] = command.lines;
    if (line === undefined) throw new Error('The command has no line.');
    return Promise.resolve(
      this.take(
        { stockKeyId: line.stockKeyId, amount: line.quantity.value, movementType: 'transfer' },
        { location: targetPlace },
      ),
    );
  }

  changeStatus(command: ChangeStatusCommand): Promise<PlaceResult> {
    const [line] = command.lines;
    if (line === undefined) throw new Error('The command has no line.');
    return Promise.resolve(
      this.take(
        { stockKeyId: line.stockKeyId, amount: line.quantity.value, movementType: 'status_change' },
        { status: line.toStatus, statusReason: line.toStatusReason },
        command.reasonCode,
      ),
    );
  }

  private lineInUnit(handlingUnitId = ''): StockLine {
    const line = this.lines.find((held) => held.handlingUnit?.id === handlingUnitId);
    if (line === undefined) throw new Error(`No stock in the unit "${handlingUnitId}".`);
    return line;
  }

  transferUnits(command: MoveHandlingUnitsCommand) {
    const line = this.lineInUnit(command.lines[0]?.handlingUnitId);
    const taken = { stockKeyId: line.stockKeyId, amount: line.onHand.value };
    return Promise.resolve(
      unitResult(
        line,
        this.take({ ...taken, movementType: 'transfer' }, { location: targetPlace }),
      ),
    );
  }

  changeUnitStatus(command: ChangeHandlingUnitStatusCommand) {
    const line = this.lineInUnit(command.lines[0]?.handlingUnitId);
    const taken = { stockKeyId: line.stockKeyId, amount: line.onHand.value };
    const [change, reasonCode] =
      command.change === 'hold'
        ? [heldFor(command.reasonCode), command.reasonCode]
        : [releasedStock, holdReleasedReasonCode];
    return Promise.resolve(
      unitResult(line, this.take({ ...taken, movementType: 'status_change' }, change, reasonCode)),
    );
  }
}

const findPlaces = () =>
  Promise.resolve({
    rows: [{ value: targetPlace.id, label: targetPlace.path }],
    nextPageToken: null,
  });

const allRights = { canMove: true, canChangeStatus: true };

export function changesOf(store: StoreStock): StockChangeSetup {
  return {
    commands: {
      transfer: (command) => store.transfer(command),
      changeStatus: (command) => store.changeStatus(command),
      returnFromProduction: () => Promise.reject(new Error('The test returns no stock.')),
    },
    unitCommands: {
      transferUnits: (command) => store.transferUnits(command),
      changeUnitStatus: (command) => store.changeUnitStatus(command),
      returnUnitsFromProduction: () => Promise.reject(new Error('The test returns no unit.')),
    },
    ...allRights,
    findPlaces,
  };
}

/** Commands sent over the network, so a test decides what each one is answered. */
export function changesOver(fetchImpl: FetchStub): StockChangeSetup {
  return {
    commands: httpInventoryCommandApi(fetchImpl),
    unitCommands: httpHandlingUnitApi(fetchImpl),
    ...allRights,
    findPlaces,
  };
}

export const page = (store: StoreStock, changes?: StockChangeSetup): ReactNode => (
  <SignedIn>
    <StockExplorer api={store} changes={changes} />
  </SignedIn>
);

export const stockTable = () => screen.findByRole('table', { name: 'Stock' });
export const dialog = async () => within(await screen.findByRole('dialog'));

export async function openLine(name: string) {
  fireEvent.click(within(await stockTable()).getByRole('button', { name: /^ITEM-/ }));
  return within(await screen.findByRole('region', { name }));
}

export const looseName = looseLine.lot?.code ?? '';
export const unitCode = unitLine.handlingUnit?.code ?? '';
