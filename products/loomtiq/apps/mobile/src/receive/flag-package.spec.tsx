import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { packageIssueErrors, type GoodsReceiptDetail } from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import {
  COMMAND_ID_V7,
  answer,
  bodyOf,
  held,
  networkFailure,
  postsTo,
  readsOf,
  reply,
  scanCode,
  type Call,
} from '../testing/field-app-frame';
import {
  FLAG_PATH,
  OTHER_RECEIPT_ID,
  RECEIPT_ID,
  issueReasons,
  packagesOf,
  palletTypes,
  press,
  receiptOf,
  receiptReply,
  receiptReadsOf,
  renderReceive,
  runningUnloading,
  serverAnswers,
  stateOf,
  type Server,
} from './receive-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

const FIRST_PACKAGE_ID = packagesOf().rows[0]?.packageId ?? '';
const WET = 'Wet package';
const ISSUE_ID = '0190a3c4-0000-7000-8000-0000000d0001';

const wetIssue: GoodsReceiptDetail['packageIssues'][number] = {
  issueId: ISSUE_ID,
  packageId: FIRST_PACKAGE_ID,
  packageCode: 'R-0001',
  packageLabel: 'SUP-0001',
  reason: { code: 'wet', label: WET },
  photoFileIds: [],
  flaggedAt: '2026-12-21T09:10:00.000Z',
  flaggedBy: { id: '0190a3c4-0000-7000-8000-0000000b0002', name: 'Ravi' },
};

const flagged = () =>
  reply({
    commandId: '0190a3c4-0000-7000-8000-000000000001',
    goodsReceiptId: RECEIPT_ID,
    packageId: FIRST_PACKAGE_ID,
    issueId: ISSUE_ID,
  });

const receiptWith =
  (...packageIssues: GoodsReceiptDetail['packageIssues']) =>
  () =>
    reply({ ...receiptOf(runningUnloading), packageIssues });

const forbidden = () => answer(403, { code: 'forbidden', message: 'No right.' });

/** Opens the screen with package R-0001 in hand. */
async function renderWithPackage(server: Partial<Server> = {}) {
  const calls = serverAnswers({ receipts: [receiptReply(runningUnloading)], ...server });
  const view = await renderReceive();
  await screen.findByText('74 / 120');
  await scanCode('R-0001');
  await screen.findByText('R-0001');
  await waitFor(() =>
    expect(stateOf('floor.receive.flagIssue')).toMatchObject({ disabled: false }),
  );
  return { ...view, calls };
}

const why = (code: string) => translate('floor.receive.flag.why', { code });

async function flagAsWet() {
  await press('floor.receive.flagIssue');
  await fireEvent.press(await screen.findByRole('button', { name: WET }));
  await press('floor.receive.flag.send');
}

const flagBodies = (calls: Call[]) =>
  postsTo(calls)
    .filter((call) => call.url.endsWith(FLAG_PATH))
    .map(bodyOf);

/** The reason a turned-off button gives to a screen reader. */
const offReason = () =>
  screen.getByRole('button', { name: translate('floor.receive.flagIssue') }).props
    .accessibilityHint;

describe('#1779 flag a package', () => {
  it('#1779 TC1 flags a package', async () => {
    const { calls } = await renderWithPackage({
      receipts: [receiptReply(runningUnloading), receiptWith(wetIssue)],
      posts: [flagged],
    });
    await press('floor.receive.flagIssue');
    expect(await screen.findByText(why('R-0001'))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: WET }));
    await press('floor.receive.flag.send');

    expect(await screen.findByText(WET)).toBeTruthy();
    expect(screen.getAllByText(translate('floor.receive.flagged'))).toHaveLength(2);
    expect(screen.queryByText(why('R-0001'))).toBeNull();
    expect(flagBodies(calls)).toEqual([
      {
        commandId: expect.stringMatching(COMMAND_ID_V7),
        goodsReceiptId: RECEIPT_ID,
        packageId: FIRST_PACKAGE_ID,
        reasonCode: 'wet',
        photoFileIds: [],
      },
    ]);
  });

  it('#1779 TC2 records a repeated flag once', async () => {
    const { calls } = await renderWithPackage({
      receipts: [receiptReply(runningUnloading), receiptWith(wetIssue)],
      posts: [networkFailure, flagged],
    });
    await flagAsWet();
    await screen.findByText(translate('floor.receive.flag.about', { code: 'R-0001' }));
    expect(offReason()).toBe(translate('floor.receive.flag.off.unanswered'));
    await press('floor.receive.flag.sendAgain');

    expect(await screen.findByText(WET)).toBeTruthy();
    const [first, second, ...more] = flagBodies(calls);
    expect(second).toEqual(first);
    expect(more).toEqual([]);
    expect(
      screen.queryByRole('button', { name: translate('floor.receive.flag.sendAgain') }),
    ).toBeNull();
  });

  it('#1779 TC2 a flag that was saved the first time reads the delivery again', async () => {
    const { calls } = await renderWithPackage({
      receipts: [receiptReply(runningUnloading), receiptWith(wetIssue)],
      posts: [
        networkFailure,
        () => answer(409, { code: 'idempotency_conflict', message: 'Used already.' }),
      ],
    });
    await flagAsWet();
    await press('floor.receive.flag.sendAgain');
    expect(await screen.findByText(WET)).toBeTruthy();
    expect(receiptReadsOf(calls)).toHaveLength(2);
  });

  it('#1779 TC2 a repeated flag turned away for the right can still be sent again', async () => {
    const { calls } = await renderWithPackage({ posts: [networkFailure, forbidden, flagged] });
    await flagAsWet();
    await press('floor.receive.flag.sendAgain');
    await screen.findByText(translate('floor.receive.flag.forbidden'));
    await press('floor.receive.flag.sendAgain');
    await waitFor(() => expect(flagBodies(calls)).toHaveLength(3));
    expect(new Set(flagBodies(calls).map((body) => body['commandId'])).size).toBe(1);
  });

  it('#1779 TC2 two presses on Send the flag send one flag', async () => {
    const post = held();
    const { calls } = await renderWithPackage({ posts: [post.answer] });
    await press('floor.receive.flagIssue');
    await fireEvent.press(await screen.findByRole('button', { name: WET }));
    const send = screen.getByRole('button', { name: translate('floor.receive.flag.send') });
    await act(async () => {
      send.props.onClick();
      send.props.onClick();
      await Promise.resolve();
    });
    expect(flagBodies(calls)).toHaveLength(1);
    await act(async () => {
      post.release(flagged());
      await Promise.resolve();
    });
  });

  it('#1779 TC2 the next flag waits for the answer to the last one', async () => {
    const post = held();
    await renderWithPackage({ posts: [post.answer] });
    await flagAsWet();
    expect(offReason()).toBe(translate('floor.receive.off.sending'));
    await act(async () => {
      post.release(flagged());
      await Promise.resolve();
    });
  });

  it('#1779 TC2 a flag with no answer outlives a look at another delivery', async () => {
    const { calls, showReceipt } = await renderWithPackage({ posts: [networkFailure, flagged] });
    await flagAsWet();
    await screen.findByText(translate('floor.receive.flag.about', { code: 'R-0001' }));
    await showReceipt(OTHER_RECEIPT_ID);
    await showReceipt(RECEIPT_ID);
    await screen.findByText(translate('floor.receive.flag.about', { code: 'R-0001' }));
    await press('floor.receive.flag.sendAgain');
    await waitFor(() => expect(flagBodies(calls)).toHaveLength(2));
    const [first, second] = flagBodies(calls);
    expect(second).toEqual(first);
  });

  it('#1779 TC3 needs reasons', async () => {
    serverAnswers({
      receipts: [receiptReply(runningUnloading)],
      issueReasons: () => reply({ rows: [] }),
    });
    await renderReceive();
    await screen.findByText('74 / 120');
    await scanCode('R-0001');
    await waitFor(() => expect(offReason()).toBe(translate('floor.receive.flag.off.noReasons')));
    expect(stateOf('floor.receive.flagIssue')).toMatchObject({ disabled: true });
  });

  it('#1779 TC3 reasons that could not be read are read again on a press', async () => {
    let reads = 0;
    const calls = serverAnswers({
      receipts: [receiptReply(runningUnloading)],
      types: () => reply(palletTypes),
      issueReasons: () => {
        reads += 1;
        return reads === 1 ? answer(500, {}) : reply(issueReasons);
      },
    });
    await renderReceive();
    await screen.findByText('74 / 120');
    await waitFor(() =>
      expect(offReason()).toBe(translate('floor.receive.flag.off.reasonsFailed')),
    );
    await press('floor.receive.tryAgain');
    await waitFor(() => expect(offReason()).toBe(translate('floor.receive.flag.off.noPackage')));
    expect(readsOf(calls, 'package-issue-reasons')).toHaveLength(2);
  });

  it('#1779 a refusal shows its sentence with the package, whatever is in hand by then', async () => {
    const post = held();
    await renderWithPackage({ posts: [post.answer] });
    await flagAsWet();
    await scanCode('R-0002');
    const { code, message } = packageIssueErrors.reasonUnknown;
    await act(async () => {
      post.release(answer(422, { code, message }));
      await Promise.resolve();
    });
    expect(await screen.findByText(message)).toBeTruthy();
    expect(
      screen.getByText(translate('floor.receive.flag.about', { code: 'R-0001' })),
    ).toBeTruthy();
    await waitFor(() =>
      expect(stateOf('floor.receive.flag.send')).toMatchObject({ disabled: false }),
    );
    await press('floor.receive.flag.keep');
    expect(screen.queryByText(message)).toBeNull();
  });

  it('#1779 a delivery that is no longer a draft takes no flag', async () => {
    serverAnswers({
      receipts: [() => reply({ ...receiptOf(runningUnloading), status: 'confirmed' })],
    });
    await renderReceive();
    await screen.findByText('74 / 120');
    expect(offReason()).toBe(translate('floor.receive.off.notDraft'));
    await scanCode('R-0001');
    expect(offReason()).toBe(translate('floor.receive.off.notDraft'));
  });

  it('#1779 any scan closes the reasons, so a reason never goes to another package', async () => {
    const { calls } = await renderWithPackage();
    await press('floor.receive.flagIssue');
    await screen.findByText(why('R-0001'));
    await scanCode('R-0002');
    expect(screen.queryByText(why('R-0001'))).toBeNull();
    await press('floor.receive.flagIssue');
    expect(await screen.findByText(why('R-0002'))).toBeTruthy();
    await press('floor.receive.flag.keep');
    expect(screen.queryByText(why('R-0002'))).toBeNull();
    expect(flagBodies(calls)).toEqual([]);
  });

  it('#1779 the flagged packages are listed with the newest first', async () => {
    const tornIssue = {
      ...wetIssue,
      issueId: '0190a3c4-0000-7000-8000-0000000d0002',
      packageCode: 'R-0002',
      reason: { code: 'torn', label: 'Torn wrapping' },
    };
    serverAnswers({ receipts: [receiptWith(wetIssue, tornIssue)] });
    await renderReceive();
    await screen.findByText(WET);
    const codes = within(screen.root).getAllByText(/^R-000\d$/);
    expect(codes.map((code) => code.props.children)).toEqual(['R-0002', 'R-0001']);
  });

  it('#1779 a flag needs the network and a delivery read after the last answer', async () => {
    const reread = held();
    const { setConnection } = await renderWithPackage({
      receipts: [receiptReply(runningUnloading), reread.answer],
      posts: [flagged],
    });
    await setConnection('offline');
    expect(offReason()).toBe(translate('floor.off.needsNetwork'));
    await setConnection('online');
    await flagAsWet();
    await waitFor(() => expect(offReason()).toBe(translate('floor.receive.off.sending')));
    await act(async () => {
      reread.release(answer(500, {}));
      await Promise.resolve();
    });
    await waitFor(() => expect(offReason()).toBe(translate('floor.receive.off.stale')));
  });
});
