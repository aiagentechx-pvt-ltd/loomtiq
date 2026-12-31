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
  afterMidnight,
  bodyOf,
  busyGateway,
  cleanUpAndRestoreClock,
  isLeaveWarned,
  refusalAt,
  startJustBeforeMidnight,
  unknownWords,
  type FetchStub,
} from '../lost-answer-fixtures';
import { SignedIn } from '../signed-in';

beforeEach(startJustBeforeMidnight);
afterEach(cleanUpAndRestoreClock);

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

const openSheet = sampleGatePassSheet(receiptId, { issued: false });
const draftSheet = {
  ...openSheet,
  expectedReceipt: { ...openSheet.expectedReceipt, status: 'draft' as const },
};

function renderGatePass(
  issueGatePass: ReturnType<typeof httpPurchasingApi>['issueGatePass'],
  { personId, sheet = openSheet }: { personId?: string; sheet?: typeof openSheet } = {},
) {
  cleanup();
  render(
    <SignedIn personId={personId}>
      <GatePassSheet
        api={{
          gatePassSheet: () => Promise.resolve(sheet),
          gatePassByCode: () => Promise.resolve(null),
          issueGatePass,
        }}
        expectedReceiptId={receiptId}
        canIssue
      />
    </SignedIn>,
  );
}

async function openGatePass(
  issueGatePass: ReturnType<typeof httpPurchasingApi>['issueGatePass'],
  personId?: string,
) {
  renderGatePass(issueGatePass, { personId });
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

  it('#1077 TC2 a receipt that is no longer submitted offers nothing and lets the page go', async () => {
    const { issueGatePass } = httpPurchasingApi(lostAnswers());
    await openGatePass(issueGatePass);
    await issueWithLostAnswer();
    expect(isLeaveWarned()).toBe(true);

    renderGatePass(issueGatePass, { sheet: draftSheet });

    expect(
      await screen.findByText(
        'This expected receipt is not submitted yet, so no gate pass can be issued.',
      ),
    ).toBeInTheDocument();
    expect(isLeaveWarned()).toBe(false);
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

describe('a confirm whose answer is lost', () => {
  it('#2478 TC4 a press after a gateway timeout sends the same body', async () => {
    const fetchImpl = lostAnswers();
    const { confirmGoodsReceipt } = httpPurchasingApi(fetchImpl);
    const api = Object.assign(
      new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id }),
      { confirmGoodsReceipt },
    );
    await openReceiving(api);
    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));
    const notKnown =
      /^The server did not answer, so it is not known whether the goods receipt is confirmed/;
    expect(await screen.findByText(notKnown)).toBeInTheDocument();

    vi.setSystemTime(afterMidnight);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));

    await expectSentTwiceAlike(fetchImpl);
  });
});

describe('a draft save whose answer is lost', () => {
  it('#2481 TC1 TC2 a press after a gateway timeout sends the same body', async () => {
    const fetchImpl = lostAnswers();
    const { saveGoodsReceiptDraft } = httpPurchasingApi(fetchImpl);
    const api = Object.assign(
      new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id }),
      { saveGoodsReceiptDraft },
    );
    await openReceiving(api);
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const notKnown = /^The server did not answer, so it is not known whether the draft is saved/;
    expect(await screen.findByText(notKnown)).toBeInTheDocument();

    vi.setSystemTime(afterMidnight);
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await expectSentTwiceAlike(fetchImpl);
  });
});

describe('a discard whose answer is lost', () => {
  it('#2486 TC1 TC2 a press after a gateway timeout sends the same body', async () => {
    const fetchImpl = lostAnswers();
    const { discardGoodsReceiptDraft } = httpPurchasingApi(fetchImpl);
    const api = Object.assign(
      new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id }),
      { discardGoodsReceiptDraft },
    );
    await openReceiving(api);
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByText(/^Saved /);
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Discard this draft?' }));
    fireEvent.change(dialog.getByLabelText(/^Reason/), { target: { value: 'Wrong delivery' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Discard' }));
    const notKnown =
      /^The server did not answer, so it is not known whether the draft is discarded/;
    expect(await screen.findByText(notKnown)).toBeInTheDocument();

    // The page's own button opens the dialog again; the closed one stays in the test's document.
    const [openDialog] = screen.getAllByRole('button', { name: 'Discard' });
    if (!openDialog) throw new Error('The page has no button Discard.');
    fireEvent.click(openDialog);
    fireEvent.click(dialog.getByRole('button', { name: 'Discard' }));

    await expectSentTwiceAlike(fetchImpl);
  });
});
