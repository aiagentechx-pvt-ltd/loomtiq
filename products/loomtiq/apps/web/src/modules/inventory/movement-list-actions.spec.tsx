// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  qualityHoldReasonCode,
  type PlaceResult,
  type ReturnFromProductionCommand,
  type StockLine,
} from '@loomtiq/contracts';
import {
  inventorySample,
  MemoryInventoryReadApi,
  MovementList,
  type MovementListActions,
} from '@loomtiq/inventory/ui';
import { CommandOwnerProvider, UiKitProvider } from '@loomtiq/ui/shell';

const sampleLine = inventorySample.lines[1];
if (!sampleLine?.lot) throw new Error('The sample has no loose line with a lot.');

const looseLine: StockLine = {
  ...sampleLine,
  handlingUnit: null,
  status: 'available',
  statusReason: null,
};

const productionLine: StockLine = {
  ...looseLine,
  location: {
    ...looseLine.location,
    type: 'production',
    code: 'FL-1',
    path: 'Floor / FL-1',
  },
};

const sampleUnitLine = inventorySample.lines.find((line) => line.handlingUnit !== null);
if (!sampleUnitLine?.handlingUnit) throw new Error('The sample has no line in a unit.');

const unitProductionLine: StockLine = {
  ...sampleUnitLine,
  status: 'available',
  statusReason: null,
  location: productionLine.location,
};
const unitCode = sampleUnitLine.handlingUnit.code;

const otherProductionLine: StockLine = {
  ...productionLine,
  stockKeyId: '0199b2a0-7c31-7abc-8def-770000000005',
  lot: { ...sampleLine.lot, code: 'LOT-OTHER' },
};

const waitingForQuality = { status: 'quality_hold', statusReason: qualityHoldReasonCode } as const;

const bin = {
  id: '0199b2a0-7c31-7abc-8def-770000000004',
  path: 'WH1/B/07',
};

const findBin = () =>
  Promise.resolve({ rows: [{ value: bin.id, label: bin.path }], nextPageToken: null });

const moved: PlaceResult = {
  commandId: '0199b2a0-7c31-7abc-8def-770000000001',
  movementId: '0199b2a0-7c31-7abc-8def-770000000002',
  lineIds: ['0199b2a0-7c31-7abc-8def-770000000003'],
  lines: [
    {
      lineId: '0199b2a0-7c31-7abc-8def-770000000003',
      fromStockKeyId: productionLine.stockKeyId,
      toStockKeyId: '0199b2a0-7c31-7abc-8def-770000000001',
    },
  ],
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

function commandsWith(
  overrides: Partial<MovementListActions['commands']>,
): MovementListActions['commands'] {
  return {
    transfer: () => Promise.resolve(moved),
    changeStatus: () => Promise.reject(new Error('The test changes no status.')),
    returnFromProduction: () => Promise.resolve(moved),
    ...overrides,
  };
}

function actionsOf(
  lines: StockLine[],
  overrides: Partial<MovementListActions> = {},
): { api: MemoryInventoryReadApi; actions: MovementListActions } {
  const api = new MemoryInventoryReadApi({ ...inventorySample, lines });
  const actions: MovementListActions = {
    commands: commandsWith({}),
    unitCommands: {
      transferUnits: () => Promise.reject(new Error('The test moves no unit.')),
      changeUnitStatus: () => Promise.reject(new Error('The test changes no unit.')),
      returnUnitsFromProduction: () => Promise.reject(new Error('The test returns no unit.')),
    },
    findPlaces: findBin,
    findReturnPlaces: findBin,
    canTransfer: true,
    canReturn: true,
    onOpenCounts: () => undefined,
    onFilterChange: () => undefined,
    ...overrides,
  };
  return { api, actions };
}

function renderActions(
  lines: StockLine | StockLine[],
  overrides: Partial<MovementListActions> = {},
) {
  const built = actionsOf([lines].flat(), overrides);
  render(
    <UiKitProvider timeZone="UTC">
      <CommandOwnerProvider owner={{ tenantId: 'T1', personId: 'P1', branchId: 'B1' }}>
        <MovementList
          api={built.api}
          movementHref={(movementId) => `/inventory/movement/${movementId}`}
          actions={built.actions}
        />
      </CommandOwnerProvider>
    </UiKitProvider>,
  );
  return built;
}

async function findAndChoose(code: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Find stock' }), {
    target: { value: code },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Find' }));
  fireEvent.click(await screen.findByRole('button', { name: code }));
}

async function startOn(action: 'Bin transfer' | 'Return', line: StockLine) {
  fireEvent.click(await screen.findByRole('button', { name: action }));
  await findAndChoose(line.lot?.code ?? '');
}

async function chooseBin(placeName: 'Move to' | 'Return to') {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: placeName }));
  fireEvent.click(await screen.findByTitle(bin.path));
}

const openDialog = () => within(screen.getByRole('dialog'));

const lostAnswer = () => Promise.reject(new Error('The network is gone.'));
const settleFirst = 'The result of the last change is not known. Send it again first.';

async function loseTheAnswerOfATransfer() {
  await startOn('Bin transfer', productionLine);
  await chooseBin('Move to');
  fireEvent.click(openDialog().getByRole('button', { name: 'Move' }));
  await openDialog().findByRole('alert');
  fireEvent.click(openDialog().getByRole('button', { name: 'Cancel' }));
}

async function loseTheAnswerOfAReturn(quantity: string) {
  await startOn('Return', productionLine);
  await chooseBin('Return to');
  fireEvent.change(openDialog().getByRole('textbox', { name: /Quantity/ }), {
    target: { value: quantity },
  });
  fireEvent.click(openDialog().getByRole('button', { name: 'Return' }));
  await openDialog().findByRole('alert');
  fireEvent.click(openDialog().getByRole('button', { name: 'Cancel' }));
}

describe('starting a movement from the list', () => {
  it('#1829 TC1 starts a transfer', async () => {
    renderActions(looseLine);
    await screen.findByRole('table', { name: 'Stock movements' });

    fireEvent.click(screen.getByRole('button', { name: 'Bin transfer' }));
    await findAndChoose(looseLine.lot?.code ?? '');

    expect(
      await screen.findByRole('dialog', { name: `Move ${looseLine.lot?.code}` }),
    ).toBeInTheDocument();
  });

  it('#1829 TC2 returns stock from production', async () => {
    const returnFromProduction = vi.fn((_command: ReturnFromProductionCommand) =>
      Promise.resolve(moved),
    );
    renderActions(productionLine, {
      commands: commandsWith({ returnFromProduction }),
    });
    await startOn('Return', productionLine);
    await chooseBin('Return to');
    fireEvent.click(openDialog().getByRole('button', { name: 'Return' }));

    expect(await screen.findByText(`${productionLine.lot?.code} was returned`)).toBeInTheDocument();
    expect(returnFromProduction).toHaveBeenCalledTimes(1);
    expect(returnFromProduction.mock.calls[0]?.[0].lines).toEqual([
      {
        stockKeyId: productionLine.stockKeyId,
        quantity: { value: productionLine.onHand.value, unit: productionLine.onHand.unit },
        toLocationId: bin.id,
      },
    ]);
  });

  it('#1829 TC3 says what waits', async () => {
    renderActions(looseLine);
    await screen.findByRole('table', { name: 'Stock movements' });

    for (const name of ['Disposal', 'Adjustment', 'Customer-order transfer']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    expect(screen.getByText('Disposal is not built yet')).toBeInTheDocument();
    expect(screen.getByText('Adjustment is not built yet')).toBeInTheDocument();
    expect(screen.getByText('Customer-order transfer is not built yet')).toBeInTheDocument();
    // #1830 moved Needs my approval into the tab strip, as INV-Movements draws it.
    const needsApproval = screen.getByRole('tab', { name: 'Needs my approval' });
    expect(needsApproval).toHaveAttribute('aria-disabled', 'true');
    expect(needsApproval).toHaveAccessibleDescription('Approvals are not built yet');
  });

  it('#1829 TC4 filters the list', async () => {
    const onFilterChange = vi.fn();
    renderActions(looseLine, { onFilterChange });
    const table = await screen.findByRole('table', { name: 'Stock movements' });
    expect(within(table).getAllByRole('row')).toHaveLength(4);

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Type' }));
    fireEvent.click(await screen.findByTitle('Received'));

    const filtered = await screen.findByRole('table', { name: 'Stock movements' });
    expect(within(filtered).getByText('RN-901')).toBeInTheDocument();
    expect(within(filtered).queryByText('Moved')).toBeNull();

    const date = screen.getByLabelText(/Date/);
    await userEvent.click(date);
    await userEvent.clear(date);
    await userEvent.type(date, '2026-11-01');
    await userEvent.keyboard('{Enter}');

    const dated = await screen.findByRole('table', { name: 'Stock movements' });
    expect(within(dated).getByText('RN-901')).toBeInTheDocument();
    expect(within(dated).queryByText('Moved')).toBeNull();
    expect(onFilterChange).toHaveBeenLastCalledWith({
      movementType: 'receipt',
      from: '2026-11-01',
      to: '2026-11-01',
    });
  });

  it('#1829 TC5 opens the counts', async () => {
    const onOpenCounts = vi.fn();
    renderActions(looseLine, { onOpenCounts });
    await screen.findByRole('table', { name: 'Stock movements' });

    fireEvent.click(screen.getByRole('button', { name: 'Cycle count' }));

    expect(onOpenCounts).toHaveBeenCalledTimes(1);
  });

  it('#1829 TC6 says why stock that waits for quality stays, and opens nothing', async () => {
    const waiting = { ...productionLine, ...waitingForQuality };
    renderActions(waiting);

    await startOn('Bin transfer', waiting);
    expect(
      await screen.findByText(
        'This stock waits for quality. It can be moved after the inspection is decided.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Return' }));
    expect(screen.queryByText(/It can be moved after/)).toBeNull();
    await findAndChoose(waiting.lot?.code ?? '');
    expect(
      await screen.findByText(
        'This stock waits for quality. It can be returned after the inspection is decided.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('#1829 TC7 moves no other line while a move has no answer', async () => {
    const transfer = vi.fn(() => Promise.reject(new Error('The network is gone.')));
    renderActions([looseLine, otherProductionLine], { commands: commandsWith({ transfer }) });

    await startOn('Bin transfer', looseLine);
    await chooseBin('Move to');
    fireEvent.click(openDialog().getByRole('button', { name: 'Move' }));
    await openDialog().findByRole('alert');
    fireEvent.click(openDialog().getByRole('button', { name: 'Cancel' }));
    await startOn('Bin transfer', otherProductionLine);

    expect(
      await screen.findByText('The result of the last change is not known. Send it again first.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(transfer).toHaveBeenCalledTimes(1);
  });

  it('#1829 TC8 sends a return without an answer again as it was', async () => {
    const answers = [
      () => Promise.reject(new Error('The network is gone.')),
      () => Promise.resolve(moved),
    ];
    const returnFromProduction = vi.fn(
      (_command: ReturnFromProductionCommand): Promise<PlaceResult> =>
        answers.shift()?.() ?? Promise.reject(new Error('The test sends a return twice.')),
    );
    renderActions(productionLine, { commands: commandsWith({ returnFromProduction }) });

    await startOn('Return', productionLine);
    await chooseBin('Return to');
    fireEvent.click(openDialog().getByRole('button', { name: 'Return' }));
    await openDialog().findByRole('alert');
    expect(openDialog().getByRole('textbox', { name: /Quantity/ })).toHaveAttribute('readonly');
    expect(openDialog().getByRole('combobox', { name: 'Return to' })).toBeDisabled();
    fireEvent.click(openDialog().getByRole('button', { name: /Return$/ }));

    expect(await screen.findByText(`${productionLine.lot?.code} was returned`)).toBeInTheDocument();
    expect(returnFromProduction).toHaveBeenCalledTimes(2);
    expect(returnFromProduction.mock.calls[1]?.[0]).toEqual(
      returnFromProduction.mock.calls[0]?.[0],
    );
  });

  it('#1829 TC9 keeps the dialog open while the return is sent', async () => {
    renderActions(productionLine, {
      commands: commandsWith({ returnFromProduction: () => new Promise(() => undefined) }),
    });

    await startOn('Return', productionLine);
    await chooseBin('Return to');
    fireEvent.click(openDialog().getByRole('button', { name: 'Return' }));
    fireEvent.click(openDialog().getByRole('button', { name: 'Cancel' }));

    expect(openDialog().getByRole('combobox', { name: 'Return to' })).toBeInTheDocument();
  });

  it.each(['0', '999999999'])('#1829 TC10 does not send a return of %s', async (quantity) => {
    const returnFromProduction = vi.fn(() => Promise.resolve(moved));
    renderActions(productionLine, { commands: commandsWith({ returnFromProduction }) });

    await startOn('Return', productionLine);
    await chooseBin('Return to');
    fireEvent.change(openDialog().getByRole('textbox', { name: /Quantity/ }), {
      target: { value: quantity },
    });
    fireEvent.click(openDialog().getByRole('button', { name: 'Return' }));

    expect(
      await screen.findByText(
        'Enter a quantity above zero, no more than is on hand, and choose a place.',
      ),
    ).toBeInTheDocument();
    expect(returnFromProduction).not.toHaveBeenCalled();
  });

  it('#1829 TC11 says that the stock was moved', async () => {
    renderActions(looseLine);

    await startOn('Bin transfer', looseLine);
    await chooseBin('Move to');
    fireEvent.click(openDialog().getByRole('button', { name: 'Move' }));

    expect(await screen.findByText(`${looseLine.lot?.code} was moved`)).toBeInTheDocument();
  });

  it('#1829 TC12 starts no other return or transfer while a return has no answer', async () => {
    const returnFromProduction = vi.fn(lostAnswer);
    const transfer = vi.fn(() => Promise.resolve(moved));
    renderActions([productionLine, otherProductionLine], {
      commands: commandsWith({ returnFromProduction, transfer }),
    });
    await loseTheAnswerOfAReturn('1');

    for (const [action, line] of [
      ['Bin transfer', productionLine],
      ['Return', productionLine],
      ['Return', otherProductionLine],
    ] as const) {
      await startOn(action, line);
      expect(await screen.findByText(settleFirst)).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).toBeNull();
    }
    expect(returnFromProduction).toHaveBeenCalledTimes(1);
    expect(transfer).not.toHaveBeenCalled();
  });

  it('#1829 TC13 starts no return while a transfer has no answer', async () => {
    const returnFromProduction = vi.fn(() => Promise.resolve(moved));
    renderActions(productionLine, {
      commands: commandsWith({ transfer: lostAnswer, returnFromProduction }),
    });
    await loseTheAnswerOfATransfer();

    await startOn('Return', productionLine);

    expect(await screen.findByText(settleFirst)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(returnFromProduction).not.toHaveBeenCalled();
  });

  it('#1829 TC14 names what a return without an answer sends again, also after a reload', async () => {
    const returnFromProduction = vi
      .fn((_command: ReturnFromProductionCommand) => Promise.resolve(moved))
      .mockImplementationOnce(lostAnswer);
    const overrides = { commands: commandsWith({ returnFromProduction }) };
    renderActions(productionLine, overrides);
    await loseTheAnswerOfAReturn('1');
    const whatIsSent = new RegExp(`It returns 1 \\S+ to ${bin.path}`);
    expect(await screen.findByText(whatIsSent)).toBeInTheDocument();

    cleanup();
    renderActions(productionLine, overrides);
    expect(await screen.findByText(whatIsSent)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send it again' }));

    expect(await screen.findByText(`${productionLine.lot?.code} was returned`)).toBeInTheDocument();
    expect(returnFromProduction.mock.calls[1]?.[0]).toEqual(
      returnFromProduction.mock.calls[0]?.[0],
    );
    await startOn('Bin transfer', productionLine);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('#1829 TC15 keeps the last choice when the unit of an earlier one is read late', async () => {
    const { api } = renderActions([unitProductionLine, productionLine]);
    const readUnit = api.handlingUnit.bind(api);
    let answerUnit: (answer: null) => void = () => undefined;
    const asked = new Promise<null>((resolve) => {
      answerUnit = resolve;
    });
    const unitRead = vi.spyOn(api, 'handlingUnit').mockImplementation(async (unitId) => {
      await asked;
      return readUnit(unitId);
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Return' }));
    await findAndChoose(unitCode);
    await findAndChoose(productionLine.lot?.code ?? '');
    const title = `Return ${productionLine.lot?.code}`;
    await screen.findByRole('dialog', { name: title });
    await act(async () => {
      answerUnit(null);
      await unitRead.mock.results[0]?.value;
    });

    expect(screen.getByRole('dialog', { name: title })).toBeInTheDocument();
  });
});

const MILLISECONDS_PER_DAY = 86_400_000;

interface KeptEntry {
  sentAt: string;
  command: Record<string, unknown>;
}

/** Rewrites every command kept in the browser, and leaves what else is stored there. */
function changeKeptCommands(change: (entry: KeptEntry) => KeptEntry) {
  const keptKeys = Object.keys(localStorage).filter((key) => key.startsWith('loomtiq.keptCommand'));
  for (const key of keptKeys) {
    const entry: KeptEntry = JSON.parse(localStorage.getItem(key) ?? '');
    localStorage.setItem(key, JSON.stringify(change(entry)));
  }
}

/** Makes every command kept in the browser this many days old. */
function ageKeptCommands(days: number) {
  const sentAt = new Date(Date.now() - days * MILLISECONDS_PER_DAY).toISOString();
  changeKeptCommands((entry) => ({ ...entry, sentAt }));
}

describe('a return or a transfer without an answer that the page kept', () => {
  it('#2378 TC1 names the new return beside one that is too old to send', async () => {
    const returnFromProduction = vi.fn(lostAnswer);
    const overrides = { commands: commandsWith({ returnFromProduction }) };
    renderActions([productionLine, otherProductionLine], overrides);
    await loseTheAnswerOfAReturn('1');
    cleanup();
    ageKeptCommands(8);
    renderActions([otherProductionLine, productionLine], overrides);
    expect(await screen.findByText(/can no longer be sent again/)).toBeInTheDocument();

    await startOn('Return', otherProductionLine);
    await chooseBin('Return to');
    fireEvent.click(openDialog().getByRole('button', { name: 'Return' }));
    await openDialog().findByRole('alert');
    fireEvent.click(openDialog().getByRole('button', { name: 'Cancel' }));

    expect(screen.getAllByText(/Return LOT-OTHER/)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Send it again' }));
    await vi.waitFor(() => expect(returnFromProduction).toHaveBeenCalledTimes(3));
    expect(returnFromProduction.mock.calls[2]).toEqual(returnFromProduction.mock.calls[1]);
    expect(await screen.findByText(/can no longer be sent again/)).toBeInTheDocument();
  });

  it.each([
    {
      name: '#2378 TC2 starts no transfer after a reload while a return has no answer',
      action: 'Bin transfer',
      loseTheAnswer: () => loseTheAnswerOfAReturn('1'),
    },
    {
      name: '#2378 TC3 starts no return after a reload while a transfer has no answer',
      action: 'Return',
      loseTheAnswer: loseTheAnswerOfATransfer,
    },
  ] as const)('$name', async ({ action, loseTheAnswer }) => {
    const overrides = {
      commands: commandsWith({ returnFromProduction: lostAnswer, transfer: lostAnswer }),
    };
    renderActions(productionLine, overrides);
    await loseTheAnswer();
    cleanup();
    renderActions(productionLine, overrides);
    expect(await screen.findByRole('button', { name: 'Send it again' })).toBeInTheDocument();

    await startOn(action, productionLine);

    expect(await screen.findByText(settleFirst)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('#2374 TC4 offers the second kept return as soon as the first is settled', async () => {
    const lost = { commands: commandsWith({ returnFromProduction: lostAnswer }) };
    for (const line of [productionLine, otherProductionLine]) {
      const kept = { ...localStorage };
      localStorage.clear();
      renderActions(line, lost);
      await startOn('Return', line);
      await chooseBin('Return to');
      fireEvent.click(openDialog().getByRole('button', { name: 'Return' }));
      await openDialog().findByRole('alert');
      cleanup();
      Object.entries(kept).forEach(([key, entry]) => localStorage.setItem(key, String(entry)));
    }
    renderActions([productionLine, otherProductionLine]);

    fireEvent.click(await screen.findByRole('button', { name: 'Send it again' }));

    expect(await screen.findByText(/was returned$/)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Send it again$/ })).toBeInTheDocument();
  });

  it('#2374 TC5 takes the warning away when the return is settled', async () => {
    const returnFromProduction = vi
      .fn(() => Promise.resolve(moved))
      .mockImplementationOnce(lostAnswer);
    renderActions(productionLine, { commands: commandsWith({ returnFromProduction }) });
    await loseTheAnswerOfAReturn('1');
    await startOn('Bin transfer', productionLine);
    expect(await screen.findByText(settleFirst)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Send it again' }));

    expect(await screen.findByText(/was returned$/)).toBeInTheDocument();
    expect(screen.queryByText(settleFirst)).toBeNull();
  });

  it.each(['Bin transfer', 'Return'] as const)(
    '#2395 TC1 starts no %s while a kept return without a bin name has no answer',
    async (action) => {
      const overrides = { commands: commandsWith({ returnFromProduction: lostAnswer }) };
      renderActions(productionLine, overrides);
      await loseTheAnswerOfAReturn('1');
      cleanup();
      changeKeptCommands((entry) => ({ ...entry, command: { ...entry.command, placeName: '' } }));
      renderActions(productionLine, overrides);
      expect(await screen.findByRole('button', { name: 'Send it again' })).toBeInTheDocument();

      await startOn(action, productionLine);

      expect(await screen.findByText(settleFirst)).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).toBeNull();
    },
  );
});
