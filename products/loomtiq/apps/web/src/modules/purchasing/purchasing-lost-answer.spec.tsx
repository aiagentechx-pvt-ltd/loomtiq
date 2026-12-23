import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GatePassSheet,
  httpPurchasingApi,
  httpSupplierPortalApi,
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
  sampleGatePassSheet,
} from '@loomtiq/purchasing/ui';
import {
  bodyOf,
  busyGateway,
  refusalAt,
  unknownWords,
  type FetchStub,
} from '../lost-answer-fixtures';
import { SignedIn } from '../signed-in';

const beforeMidnight = new Date('2026-12-14T23:59:00.000Z');
const afterMidnight = new Date('2026-12-15T00:01:00.000Z');

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'], now: beforeMidnight });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const lostAnswers = () => vi.fn<typeof fetch>(() => Promise.resolve(busyGateway()));
const sendAgainButton = () => screen.findByRole('button', { name: 'Send it again' });

async function expectSentTwiceAlike(fetchImpl: FetchStub) {
  await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
  expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
}

const receiptId = '0199b2a0-7c31-7abc-8def-010000000001';

const gatePassClients = [
  { client: 'staff', httpApi: httpPurchasingApi },
  { client: 'supplier portal', httpApi: httpSupplierPortalApi },
];

async function openGatePass(
  issueGatePass: ReturnType<typeof httpPurchasingApi>['issueGatePass'],
  personId?: string,
) {
  cleanup();
  render(
    <SignedIn personId={personId}>
      <GatePassSheet
        api={{
          gatePassSheet: () => Promise.resolve(sampleGatePassSheet(receiptId, { issued: false })),
          gatePassByCode: () => Promise.resolve(null),
          issueGatePass,
        }}
        expectedReceiptId={receiptId}
        canIssue
      />
    </SignedIn>,
  );
  await screen.findByRole('button', { name: 'Issue gate pass' });
}

const driver = () => screen.getByRole('textbox', { name: /^Driver/ });

async function issueWithLostAnswer() {
  fireEvent.change(screen.getByRole('textbox', { name: /^Vehicle/ }), {
    target: { value: 'VEH-0001' },
  });
  fireEvent.change(driver(), { target: { value: 'Driver One' } });
  fireEvent.click(screen.getByRole('button', { name: 'Issue gate pass' }));
  expect(await screen.findByText(unknownWords)).toBeInTheDocument();
}

describe('a gate pass whose answer is lost', () => {
  it.each(gatePassClients)(
    '#975 TC3 $client: a press after midnight sends the same body from a locked form',
    async ({ httpApi }) => {
      const fetchImpl = lostAnswers();
      await openGatePass(httpApi(fetchImpl).issueGatePass);
      await issueWithLostAnswer();
      expect(driver()).toBeDisabled();

      vi.setSystemTime(afterMidnight);
      fireEvent.click(screen.getByRole('button', { name: 'Issue gate pass' }));

      await expectSentTwiceAlike(fetchImpl);
    },
  );

  it('#975 TC1 is offered again to the same person only', async () => {
    const fetchImpl = lostAnswers();
    const { issueGatePass } = httpPurchasingApi(fetchImpl);
    await openGatePass(issueGatePass);
    await issueWithLostAnswer();

    await openGatePass(issueGatePass, 'person-2');
    expect(screen.queryByRole('button', { name: 'Send it again' })).toBeNull();

    await openGatePass(issueGatePass);
    expect(screen.getByText(/^VEH-0001/)).toBeInTheDocument();
    fireEvent.click(await sendAgainButton());
    await expectSentTwiceAlike(fetchImpl);
  });
});

/** The in-memory receipt, with every weighing sent through the real http client. */
function weighingApiOver(fetchImpl: FetchStub) {
  const { recordPackageWeight } = httpPurchasingApi(fetchImpl);
  return Object.assign(
    new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id }),
    { recordPackageWeight },
  );
}

async function openReceiving(api: MemoryPurchasingApi) {
  cleanup();
  render(
    <SignedIn>
      <ReceivingScreen
        api={api}
        expectedReceiptId={receivingSampleIds.expectedReceipt}
        defaultLocationId={receivingSampleIds.location}
        locations={receivingSampleLocations}
        reasonOptions={receivingSampleReasons}
        canApprove={false}
        onConfirmed={vi.fn()}
      />
    </SignedIn>,
  );
  await screen.findByRole('button', { name: 'Review & confirm GRN' });
}

const weightBox = (code: string) =>
  screen.getByRole('textbox', { name: `Gross weight of ${code}` });
const saveButton = (code: string) =>
  within(screen.getByRole('row', { name: new RegExp(code) })).getByRole('button', { name: 'Save' });

async function weighWithLostAnswer(api: MemoryPurchasingApi) {
  await openReceiving(api);
  await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await screen.findByRole('table', { name: 'Packages' });
  await userEvent.type(weightBox('PKG-000004'), '30.1{Enter}');
  expect(await screen.findByText(unknownWords)).toBeInTheDocument();
}

describe('a weighing whose answer is lost', () => {
  it('#975 TC3 a press after midnight sends the same body, and no other package can be weighed', async () => {
    const fetchImpl = lostAnswers();
    await weighWithLostAnswer(weighingApiOver(fetchImpl));
    expect(weightBox('PKG-000004')).toHaveAttribute('readonly');
    expect(weightBox('PKG-000004')).toHaveValue('30.1');
    expect(weightBox('PKG-000002')).toBeDisabled();
    expect(saveButton('PKG-000002')).toBeDisabled();
    for (const filter of screen.getAllByRole('tab', { name: /All|Not weighed|Beyond/ })) {
      expect(filter).toHaveAttribute('aria-disabled', 'true');
    }

    vi.setSystemTime(afterMidnight);
    fireEvent.click(saveButton('PKG-000004'));

    await expectSentTwiceAlike(fetchImpl);
  });

  it('#975 TC1 is offered again at its package when the receipt is opened again', async () => {
    const fetchImpl = lostAnswers();
    const api = weighingApiOver(fetchImpl);
    await weighWithLostAnswer(api);

    await openReceiving(api);
    const sendAgain = await sendAgainButton();
    expect(weightBox('PKG-000004')).toHaveValue('30.1');
    fireEvent.click(sendAgain);

    await expectSentTwiceAlike(fetchImpl);
  });

  it('#975 TC3 a refusal is shown above the table when the packages cannot be read', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(busyGateway())
      .mockResolvedValueOnce(refusalAt('grossWeight', 'Too many decimals.'));
    const api = weighingApiOver(fetchImpl);
    await weighWithLostAnswer(api);
    vi.spyOn(api, 'receivedPackages').mockRejectedValue(new TypeError('Failed to fetch'));

    await openReceiving(api);
    fireEvent.click(await sendAgainButton());

    expect(await screen.findByText('The request is not valid.')).toBeInTheDocument();
  });

  it('#975 TC3 a refusal frees the packages again', async () => {
    const reason = 'The quantity has more decimals than its unit allows.';
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(busyGateway())
      .mockResolvedValueOnce(refusalAt('grossWeight', reason));
    await weighWithLostAnswer(weighingApiOver(fetchImpl));

    fireEvent.click(saveButton('PKG-000004'));

    expect(await screen.findByText('The request is not valid.')).toBeInTheDocument();
    expect(weightBox('PKG-000002')).toBeEnabled();
  });
});
