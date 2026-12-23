import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProductionReportCommand, ProductionResult } from '@loomtiq/contracts';
import {
  FinishedGoodsScreen,
  httpMaterialRequestApi,
  IssueScreen,
  materialRequestSample,
  MemoryMaterialRequestApi,
  PutAwayScreen,
  RaiseMaterialRequestScreen,
  type InventoryCommandApi,
  type HandlingUnitApi,
  type MaterialRequestApi,
} from '@loomtiq/inventory/ui';
import { CommandNotJudgedError } from '@loomtiq/write/envelope';
import {
  bodyOf,
  busyGateway,
  refusalAt,
  unknownWords,
  type FetchStub,
} from '../lost-answer-fixtures';
import { SignedIn } from '../signed-in';
import {
  changeTo,
  findSamplePlaces,
  looseName,
  looseRow,
  palletName,
  pick,
  placeResult,
  putAwayTable,
  readApiOver,
  unitResult,
  unitRow,
} from './put-away-screen-fixtures';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const [request] = materialRequestSample.requests;
const productionPlace = { value: '0199b2a0-7c31-7abc-8def-770000000001', label: 'PRD-1' };
const looseItem = {
  itemId: '0199b2a0-7c31-7abc-8def-770000000001',
  code: 'ITEM-B',
  name: 'Item B',
  baseUnit: 'H87',
  variants: [],
  handlingUnitTracked: false,
};
const received: ProductionResult = {
  commandId: '0199b2a0-7c31-7abc-8def-770000000009',
  movementId: '0199b2a0-7c31-7abc-8def-770000000008',
  lineIds: [],
  consumed: [],
  produced: [],
};
const gatewayTimeout = () =>
  new CommandNotJudgedError(504, 'The server answered 504 without a refusal.');

/** Leaves the screen and opens it again, as after a reload or a new sign-in. */
function reopen(screenUnderTest: ReactNode, personId?: string) {
  cleanup();
  render(<SignedIn personId={personId}>{screenUnderTest}</SignedIn>);
}

const sendAgainButton = () => screen.findByRole('button', { name: 'Send it again' });
const noOffer = () => expect(screen.queryByRole('button', { name: 'Send it again' })).toBeNull();

function choose(selectName: string, optionTitle: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: selectName }));
  const option = screen.getAllByTitle(optionTitle).at(-1);
  if (option === undefined) {
    throw new Error(`No option ${optionTitle} for ${selectName}.`);
  }
  fireEvent.click(option);
}

async function issueApi(fetchImpl: FetchStub) {
  const memory = new MemoryMaterialRequestApi();
  await memory.allocate({
    commandId: '0199b2a0-7c31-7abc-8def-990000000001',
    businessDate: '2026-12-14',
    requestLineIds: request.lines.map((line) => line.lineId),
  });
  return Object.assign(memory, { issue: httpMaterialRequestApi(fetchImpl).issue });
}

function issueScreen(api: MaterialRequestApi) {
  return (
    <IssueScreen
      api={api}
      materialRequestId={request.materialRequestId}
      canIssue
      boardHref="/allocation"
      stockHref="/stock"
    />
  );
}

/** Issues the first line, whose answer is lost. */
async function loseFirstIssue() {
  await screen.findByRole('table', { name: 'Stock held for this request' });
  fireEvent.click(screen.getAllByRole('checkbox')[0] ?? document.body);
  fireEvent.click(screen.getByRole('button', { name: /Confirm issue/ }));
  await screen.findByText(unknownWords);
}

describe('an inventory command kept over a new sign-in', () => {
  it('#975 TC1 issue against a request: the same issue is offered to the same person only', async () => {
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(busyGateway()));
    const issue = issueScreen(await issueApi(fetchImpl));
    reopen(issue);
    await loseFirstIssue();

    reopen(issue, 'person-2');
    await screen.findByRole('table', { name: 'Stock held for this request' });
    noOffer();

    reopen(issue);
    const sendAgain = await sendAgainButton();
    for (const box of screen.getAllByRole('checkbox')) {
      expect(box).toBeDisabled();
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    fireEvent.click(sendAgain);

    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
  });

  it.each([
    [
      'the stock it names is no longer held',
      () => refusalAt('lines.0.reservationId', 'The reservation is not open.'),
      'The reservation is not open.',
    ],
    [
      'it was already saved',
      () =>
        Response.json(
          { code: 'idempotency_conflict', message: 'Used with different content.' },
          { status: 409 },
        ),
      'This was already saved the first time it was sent. Check it. To enter the same again on purpose, reload the page first.',
    ],
  ])('#975 TC1 issue against a request: says above the table that %s', async (_, answer, words) => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(busyGateway())
      .mockImplementation(() => Promise.resolve(answer()));
    const api = await issueApi(fetchImpl);
    reopen(issueScreen(api));
    await loseFirstIssue();
    const reservations = await api.reservations(request.materialRequestId);
    const nothingHeld = { ...reservations, rows: [] };

    reopen(issueScreen(Object.assign(api, { reservations: () => Promise.resolve(nothingHeld) })));
    fireEvent.click(await sendAgainButton());

    expect(await screen.findByText(words)).toBeInTheDocument();
    noOffer();
  });

  it('#975 TC1 raise a request: a dropped offer frees the form and does not come back', async () => {
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(busyGateway()));
    const raise = (
      <RaiseMaterialRequestScreen
        api={Object.assign(new MemoryMaterialRequestApi(), {
          raise: httpMaterialRequestApi(fetchImpl).raise,
        })}
        productionPlaces={[productionPlace]}
      />
    );
    reopen(raise);
    await screen.findByRole('table', { name: 'Items requested' });
    choose('Production place', 'PRD-1');
    choose('Item for line 1', 'ITEM-A Item A');
    const quantity = () => screen.getByRole('textbox', { name: 'Quantity for line 1' });
    fireEvent.change(quantity(), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: /Raise request/ }));
    await screen.findByText(unknownWords);

    reopen(raise);
    fireEvent.click(await sendAgainButton());
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
    await screen.findByText(unknownWords);
    expect(quantity()).toBeDisabled();

    const drop = screen.getByRole('button', { name: 'Do not send it' });
    await waitFor(() => expect(drop).toBeEnabled());
    fireEvent.click(drop);

    expect(quantity()).toBeEnabled();
    expect(screen.queryByText(unknownWords)).toBeNull();
    reopen(raise);
    await screen.findByRole('table', { name: 'Items requested' });
    noOffer();
  });

  it('#975 TC1 finished goods: the same receipt is offered with its job, then not again', async () => {
    const productionReport = vi
      .fn<(command: ProductionReportCommand) => Promise<ProductionResult>>()
      .mockRejectedValueOnce(gatewayTimeout())
      .mockResolvedValue(received);
    const receive = (
      <FinishedGoodsScreen
        api={{ productionReport }}
        findItems={() => Promise.resolve([looseItem])}
        findPlaces={() => Promise.resolve({ rows: [productionPlace], nextPageToken: null })}
        packageTypeKey="package_a"
        groupTypeKey={null}
        timeZone="UTC"
        onPosted={vi.fn()}
      />
    );
    reopen(receive);
    await userEvent.type(screen.getByRole('textbox', { name: /Production job/ }), 'JOB-0042');
    await userEvent.type(screen.getByRole('combobox', { name: 'Item' }), 'ite');
    fireEvent.click(await screen.findByTitle('ITEM-B Item B'));
    await userEvent.type(screen.getByRole('textbox', { name: /Quantity/ }), '10');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Place' }));
    fireEvent.click(await screen.findByTitle('PRD-1'));
    await userEvent.click(screen.getByRole('button', { name: /Receive$/ }));
    await screen.findByText(unknownWords);

    reopen(receive);
    const sendAgain = await sendAgainButton();
    expect(screen.getByText(/^JOB-0042/)).toBeInTheDocument();
    fireEvent.click(sendAgain);

    expect(await screen.findByText('Finished goods received.')).toBeInTheDocument();
    const [first, second] = productionReport.mock.calls.map(([command]) => command);
    expect(second).toEqual(first);
    reopen(receive);
    noOffer();
  });

  it('#975 TC1 put-away: the pallet and the loose line are both sent again as they were', async () => {
    const putAway = vi
      .fn<InventoryCommandApi['putAway']>()
      .mockRejectedValueOnce(gatewayTimeout())
      .mockResolvedValue(placeResult);
    const putAwayUnits = vi.fn<HandlingUnitApi['putAwayUnits']>().mockResolvedValue(unitResult);
    const putAwayScreen = (
      <PutAwayScreen
        api={readApiOver(() => [unitRow, looseRow])}
        commands={{ putAway }}
        unitCommands={{ putAwayUnits }}
        findPlaces={findSamplePlaces}
        canSave
      />
    );
    reopen(putAwayScreen);
    await putAwayTable();
    pick(palletName);
    pick(looseName);
    await changeTo(palletName, 'S-01');
    await changeTo(looseName, 'S-02');
    fireEvent.click(screen.getByRole('button', { name: 'Put away selected (2)' }));
    await screen.findByText(unknownWords);

    reopen(putAwayScreen);
    fireEvent.click(await sendAgainButton());

    expect(await screen.findByText('Put-away complete (2 selected).')).toBeInTheDocument();
    for (const send of [putAway, putAwayUnits]) {
      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    }
    reopen(putAwayScreen);
    await putAwayTable();
    noOffer();
  });

  it('#975 TC1 put-away: a pallet that was already saved does not keep the loose line from being sent', async () => {
    const putAway = vi.fn<InventoryCommandApi['putAway']>().mockResolvedValue(placeResult);
    const alreadySaved = new CommandNotJudgedError(409, 'Used with another body.', 'alreadySaved');
    reopen(
      <PutAwayScreen
        api={readApiOver(() => [unitRow, looseRow])}
        commands={{ putAway }}
        unitCommands={{ putAwayUnits: () => Promise.reject(alreadySaved) }}
        findPlaces={findSamplePlaces}
        canSave
      />,
    );
    await putAwayTable();
    pick(palletName);
    pick(looseName);
    await changeTo(palletName, 'S-01');
    await changeTo(looseName, 'S-02');
    fireEvent.click(screen.getByRole('button', { name: 'Put away selected (2)' }));

    expect(await screen.findByText('Put-away complete (2 selected).')).toBeInTheDocument();
    expect(putAway).toHaveBeenCalledTimes(1);
  });

  it('#975 TC2 a locked put-away announces its tabs as unavailable and stays on the open one', async () => {
    const putAway = vi.fn<InventoryCommandApi['putAway']>(() => Promise.reject(gatewayTimeout()));
    reopen(
      <PutAwayScreen
        api={readApiOver(() => [looseRow])}
        commands={{ putAway }}
        findPlaces={findSamplePlaces}
        canSave
      />,
    );
    await putAwayTable();
    const tabs = () => screen.getAllByRole('tab');
    for (const tab of tabs()) {
      expect(tab).not.toHaveAttribute('aria-disabled');
    }
    pick(looseName);
    await changeTo(looseName, 'S-01');
    fireEvent.click(screen.getByRole('button', { name: 'Put away selected (1)' }));
    await screen.findByText(unknownWords);

    const [released, toInspection] = tabs();
    released?.focus();
    await userEvent.keyboard('{ArrowRight}');
    fireEvent.click(toInspection ?? document.body);

    expect(released).toHaveFocus();
    expect(released).toHaveAttribute('aria-selected', 'true');
    for (const tab of tabs()) {
      expect(tab).toHaveAttribute('aria-disabled', 'true');
    }
  });
});
