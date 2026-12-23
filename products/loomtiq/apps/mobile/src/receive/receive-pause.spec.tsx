import { AccessibilityInfo, TextInput } from 'react-native';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { purchasingLimits } from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import {
  COMMAND_ID_V7,
  answer,
  bodyOf,
  held,
  networkFailure,
  postsTo,
  reply,
  scanCode,
} from '../testing/field-app-frame';
import {
  OTHER_RECEIPT_ID,
  RECEIPT_ID,
  REFUSAL,
  UNLOADING_PATH,
  unloadingRefusal,
  stateOf,
  pausedUnloading,
  press,
  receiptReadsOf,
  receiptReply,
  renderReceive,
  runningUnloading,
  serverAnswers,
  unloadingResult,
} from './receive-test-kit';

// The device index loads every Expo native module; the camera is not what these tests are about.
jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

const pausedOk = () => reply(unloadingResult('paused'));
const resumedOk = () => reply(unloadingResult('running'));
const REASON = 'Break';

async function renderRunning(server: Parameters<typeof serverAnswers>[0]) {
  const calls = serverAnswers(server);
  const view = await renderReceive();
  await screen.findByText('74 / 120');
  return { calls, view };
}

async function pauseForBreak() {
  await press('floor.receive.pause');
  await press('floor.receive.pauseReason.break');
}

it('APP-FA09 TC2 a pause with a reason is one POST with the reason and a v7 commandId, and the button turns to Resume', async () => {
  const { calls } = await renderRunning({
    receipts: [receiptReply(runningUnloading), receiptReply(pausedUnloading)],
    posts: [pausedOk],
  });
  await pauseForBreak();
  expect(
    await screen.findByRole('button', { name: translate('floor.receive.resume') }),
  ).toBeTruthy();
  const posts = postsTo(calls);
  expect(posts).toHaveLength(1);
  expect(posts[0]?.url).toContain(UNLOADING_PATH);
  expect(bodyOf(posts[0])).toEqual({
    commandId: expect.stringMatching(COMMAND_ID_V7),
    goodsReceiptId: RECEIPT_ID,
    action: 'pause',
    reason: REASON,
  });
  expect(receiptReadsOf(calls)).toHaveLength(2);
});

it('APP-FA09 TC2 a pause asks for its reason first and sends nothing until one is chosen', async () => {
  const { calls } = await renderRunning({ receipts: [receiptReply(runningUnloading)] });
  await press('floor.receive.pause');
  expect(screen.getByText(translate('floor.receive.pauseWhy'))).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(0);
  await press('floor.receive.keepUnloading');
  expect(screen.queryByText(translate('floor.receive.pauseWhy'))).toBeNull();
  expect(postsTo(calls)).toHaveLength(0);
});

it('APP-FA09 TC2 a resume is one POST without a reason', async () => {
  const { calls } = await renderRunning({
    receipts: [receiptReply(pausedUnloading), receiptReply(runningUnloading)],
    posts: [resumedOk],
  });
  await press('floor.receive.resume');
  expect(
    await screen.findByRole('button', { name: translate('floor.receive.pause') }),
  ).toBeTruthy();
  const posts = postsTo(calls);
  expect(posts).toHaveLength(1);
  expect(bodyOf(posts[0])).toEqual({
    commandId: expect.stringMatching(COMMAND_ID_V7),
    goodsReceiptId: RECEIPT_ID,
    action: 'resume',
    reason: null,
  });
});

it('APP-FA09 TC2 while a pause is being sent the button is off with its reason and a second press sends nothing', async () => {
  const pending = held();
  const { calls } = await renderRunning({
    receipts: [receiptReply(runningUnloading), receiptReply(pausedUnloading)],
    posts: [pending.answer],
  });
  await pauseForBreak();
  await waitFor(() =>
    expect(stateOf('floor.receive.pause')).toMatchObject({
      disabled: true,
    }),
  );
  expect(
    screen.getByText(translate('floor.receive.off.sending'), { includeHiddenElements: true }),
  ).toBeTruthy();
  await press('floor.receive.pause');
  expect(postsTo(calls)).toHaveLength(1);
  pending.release(pausedOk());
  expect(
    await screen.findByRole('button', { name: translate('floor.receive.resume') }),
  ).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(1);
});

it('APP-FA09 TC2 a pause with an unknown outcome is sent again with the same body and commandId, with no new reason asked', async () => {
  const { calls } = await renderRunning({
    receipts: [receiptReply(runningUnloading), receiptReply(pausedUnloading)],
    posts: [networkFailure, pausedOk],
  });
  await pauseForBreak();
  expect(await screen.findByText(translate('floor.receive.action.unknown'))).toBeTruthy();
  expect(stateOf('floor.receive.pauseAgain')).toMatchObject({ disabled: false });
  await press('floor.receive.pauseAgain');
  expect(
    await screen.findByRole('button', { name: translate('floor.receive.resume') }),
  ).toBeTruthy();
  const [first, second] = postsTo(calls);
  expect(postsTo(calls)).toHaveLength(2);
  expect(screen.queryByText(translate('floor.receive.pauseWhy'))).toBeNull();
  expect(bodyOf(second)).toEqual(bodyOf(first));
});

it('APP-FA09 TC2 a refused send frees the command: the next intent has a new commandId', async () => {
  const { calls } = await renderRunning({
    receipts: [receiptReply(runningUnloading)],
    posts: [unloadingRefusal(), pausedOk],
  });
  await pauseForBreak();
  expect(await screen.findByText(REFUSAL)).toBeTruthy();
  await waitFor(() => expect(stateOf('floor.receive.pause')).toMatchObject({ disabled: false }));
  await pauseForBreak();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  const [first, second] = postsTo(calls);
  expect(bodyOf(second).commandId).not.toBe(bodyOf(first).commandId);
});

it('#1077 TC7 a pause that was already saved shows the paused delivery, says so and is not sent again', async () => {
  const alreadySaved = () =>
    answer(409, { code: 'idempotency_conflict', message: 'Used already.' });
  const { calls } = await renderRunning({
    receipts: [receiptReply(runningUnloading), receiptReply(pausedUnloading)],
    posts: [networkFailure, alreadySaved],
  });
  await pauseForBreak();
  await screen.findByText(translate('floor.receive.action.unknown'));

  await press('floor.receive.pauseAgain');

  expect(await screen.findByText(translate('floor.send.alreadySaved'))).toBeTruthy();
  expect(
    await screen.findByRole('button', { name: translate('floor.receive.resume') }),
  ).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(2);
});

it('APP-FA09 TC2 Pause is off with its reason while offline and when the delivery is not being unloaded', async () => {
  serverAnswers({ receipts: [receiptReply(runningUnloading)] });
  const { setConnection } = await renderReceive('offline');
  await screen.findByText('74 / 120');
  expect(stateOf('floor.receive.pause')).toMatchObject({
    disabled: true,
  });
  expect(
    screen.getByText(translate('floor.off.needsNetwork'), { includeHiddenElements: true }),
  ).toBeTruthy();
  await setConnection('online');
  expect(stateOf('floor.receive.pause')).toMatchObject({
    disabled: false,
  });
});

it('APP-FA09 TC2 a delivery whose unloading has not started cannot be paused', async () => {
  serverAnswers({
    receipts: [receiptReply({ ...pausedUnloading, state: 'not_started', workedSeconds: 0 })],
  });
  await renderReceive();
  await screen.findByText('74 / 120');
  expect(stateOf('floor.receive.resume')).toMatchObject({
    disabled: true,
  });
  expect(
    screen.getByText(translate('floor.receive.off.notUnloading'), { includeHiddenElements: true }),
  ).toBeTruthy();
});

it('APP-FA09 TC2 the button stays off with the sending reason until the receipt has been read again', async () => {
  const reread = held();
  const { calls } = await renderRunning({
    receipts: [receiptReply(runningUnloading), reread.answer],
    posts: [pausedOk],
  });
  await pauseForBreak();
  await waitFor(() => expect(receiptReadsOf(calls)).toHaveLength(2));
  expect(postsTo(calls)).toHaveLength(1);
  expect(stateOf('floor.receive.pause')).toMatchObject({ disabled: true });
  expect(screen.getAllByText(translate('floor.receive.off.sending'))).toHaveLength(1);
  await press('floor.receive.pause');
  expect(screen.queryByText(translate('floor.receive.pauseWhy'))).toBeNull();
  reread.release(receiptReply(pausedUnloading)());
  expect(
    await screen.findByRole('button', { name: translate('floor.receive.resume') }),
  ).toBeTruthy();
  expect(stateOf('floor.receive.resume')).toMatchObject({ disabled: false });
  expect(screen.queryByText(translate('floor.receive.off.sending'))).toBeNull();
});

describe('a receipt that could not be read again after the send', () => {
  async function pauseWithFailedReread(afterPause: () => Promise<Response>) {
    const calls = serverAnswers({
      receipts: [receiptReply(runningUnloading), afterPause, receiptReply(pausedUnloading)],
      posts: [pausedOk],
    });
    const view = await renderReceive();
    await screen.findByText('74 / 120');
    await scanCode('R-0074');
    await screen.findByText('92.4 M · 31.2 KG · lot L-2292');
    await pauseForBreak();
    return { calls, view };
  }

  it('APP-FA09 TC2 keeps the scan card and the progress, says the action was saved, and Try again heals it', async () => {
    await pauseWithFailedReread(() => answer(500, { code: 'failed', message: 'No.' }));
    expect(await screen.findByText(translate('floor.receive.rereadFailed.saved'))).toBeTruthy();
    expect(screen.getByText('74 / 120')).toBeTruthy();
    expect(screen.getByText('92.4 M · 31.2 KG · lot L-2292')).toBeTruthy();
    expect(stateOf('floor.receive.pause')).toMatchObject({ disabled: true });
    expect(screen.getAllByText(translate('floor.receive.off.stale'))).toHaveLength(1);
    await press('floor.receive.tryAgain');
    expect(
      await screen.findByRole('button', { name: translate('floor.receive.resume') }),
    ).toBeTruthy();
    expect(screen.queryByText(translate('floor.receive.rereadFailed.saved'))).toBeNull();
    expect(screen.queryByText(translate('floor.receive.off.stale'))).toBeNull();
    expect(screen.getByText('92.4 M · 31.2 KG · lot L-2292')).toBeTruthy();
  });

  it('APP-FA09 TC2 reads the receipt again when the connection returns after a network failure', async () => {
    const { calls, view } = await pauseWithFailedReread(networkFailure);
    expect(await screen.findByText(translate('floor.receive.rereadFailed.saved'))).toBeTruthy();
    expect(receiptReadsOf(calls)).toHaveLength(2);
    await view.setConnection('offline');
    await view.setConnection('online');
    expect(
      await screen.findByRole('button', { name: translate('floor.receive.resume') }),
    ).toBeTruthy();
  });
});

it('APP-FA09 TC2 a refused send whose receipt then cannot be read does not say the action was saved', async () => {
  await renderRunning({
    receipts: [
      receiptReply(runningUnloading),
      () => answer(500, { code: 'failed', message: 'No.' }),
    ],
    posts: [unloadingRefusal()],
  });
  await pauseForBreak();
  expect(await screen.findByText(translate('floor.receive.rereadFailed'))).toBeTruthy();
  expect(screen.queryByText(translate('floor.receive.rereadFailed.saved'))).toBeNull();
  expect(screen.getByText(REFUSAL)).toBeTruthy();
});

describe('the reason of a pause is stored in one language', () => {
  it('APP-FA09 TC2 sends the English words of the reason chosen on a screen in another language', async () => {
    expect(translate('floor.receive.pauseReason.break', undefined, 'hi')).not.toBe('Break');
    const calls = serverAnswers({
      receipts: [receiptReply(runningUnloading), receiptReply(pausedUnloading)],
      posts: [pausedOk],
    });
    await renderReceive('online', 'hi');
    await screen.findByText('74 / 120');
    await press('floor.receive.pause', 'hi');
    await press('floor.receive.pauseReason.break', 'hi');
    await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
    expect(bodyOf(postsTo(calls)[0])).toMatchObject({ action: 'pause', reason: 'Break' });
  });
});

const LONGEST_REASON = 'x'.repeat(purchasingLimits.reasonLength);

describe('a pause for a reason the worker types', () => {
  const reasonField = () => screen.getByLabelText(translate('floor.receive.pauseReason.typed'));

  async function renderWithOtherOpen() {
    const rendered = await renderRunning({
      receipts: [receiptReply(runningUnloading), receiptReply(pausedUnloading)],
      posts: [pausedOk],
    });
    await press('floor.receive.pause');
    await press('floor.receive.pauseReason.other');
    return rendered;
  }

  it('#902 TC2 Other opens the reason field and sends nothing yet', async () => {
    const { calls } = await renderWithOtherOpen();
    expect(reasonField().props.maxLength).toBe(purchasingLimits.reasonLength);
    expect(postsTo(calls)).toHaveLength(0);
  });

  it('#902 TC2 the typed reason is sent as written, without the spaces around it', async () => {
    const { calls } = await renderWithOtherOpen();
    await fireEvent.changeText(reasonField(), '  बारिश, Dock 4 is wet ');
    await press('floor.receive.pauseReason.send');
    expect(
      await screen.findByRole('button', { name: translate('floor.receive.resume') }),
    ).toBeTruthy();
    expect(postsTo(calls)).toHaveLength(1);
    expect(bodyOf(postsTo(calls)[0])).toMatchObject({
      action: 'pause',
      reason: 'बारिश, Dock 4 is wet',
    });
  });

  it.each(['', '   '])(
    '#902 TC2 the empty reason "%s" is not sent and the field says why',
    async (blank) => {
      const { calls } = await renderWithOtherOpen();
      await fireEvent.changeText(reasonField(), blank);
      await press('floor.receive.pauseReason.send');
      expect(screen.getByRole('alert')).toHaveTextContent(
        translate('floor.receive.pauseReason.empty'),
      );
      expect(postsTo(calls)).toHaveLength(0);
      await fireEvent.changeText(reasonField(), 'Rain');
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('#902 TC2 a second blank send is read out too', async () => {
    await renderWithOtherOpen();
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();
    await press('floor.receive.pauseReason.send');
    await press('floor.receive.pauseReason.send');
    const emptyError = translate('floor.receive.pauseReason.empty');
    expect(announce.mock.calls).toEqual([[emptyError], [emptyError]]);
  });

  it.each([
    ['of 200 characters', LONGEST_REASON, LONGEST_REASON],
    ['of 200 characters with the spaces around it', ` ${'x'.repeat(198)} `, 'x'.repeat(198)],
  ])('#902 TC2 a reason %s is sent', async (_length, typed, sent) => {
    const { calls } = await renderWithOtherOpen();
    await fireEvent.changeText(reasonField(), typed);
    await press('floor.receive.pauseReason.send');
    await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
    expect(bodyOf(postsTo(calls)[0])).toMatchObject({ reason: sent });
  });

  it.each(['floor.receive.pauseReason.send', 'floor.receive.keepUnloading'] as const)(
    '#902 TC2 the scan field has the focus again after %s closes the reasons',
    async (closingButton) => {
      await renderWithOtherOpen();
      await fireEvent.changeText(reasonField(), 'Rain');
      const focus = jest.spyOn(TextInput.prototype, 'focus').mockClear();
      await press(closingButton);
      expect(screen.queryByLabelText(translate('floor.receive.pauseReason.typed'))).toBeNull();
      expect(focus.mock.contexts.map((field) => field.props.accessibilityLabel)).toEqual([
        translate('floor.dock.label'),
      ]);
    },
  );

  it('#902 TC2 the scan field takes the focus back when the connection drops with the reason field open', async () => {
    const { view } = await renderWithOtherOpen();
    const focus = jest.spyOn(TextInput.prototype, 'focus').mockClear();
    await view.setConnection('offline');
    expect(focus).toHaveBeenCalledTimes(1);
    await view.setConnection('online');
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('#902 TC2 the reasons and a dropped connection leave the focus alone while no reason is typed', async () => {
    const { view } = await renderRunning({ receipts: [receiptReply(runningUnloading)] });
    const focus = jest.spyOn(TextInput.prototype, 'focus').mockClear();
    await press('floor.receive.pause');
    await view.setConnection('offline');
    await view.setConnection('online');
    expect(focus).not.toHaveBeenCalled();
  });

  it('#902 TC2 the typed reason is still there after the connection drops and returns', async () => {
    const { view } = await renderWithOtherOpen();
    await fireEvent.changeText(reasonField(), 'Rain');
    await view.setConnection('offline');
    expect(screen.queryByLabelText(translate('floor.receive.pauseReason.typed'))).toBeNull();
    await view.setConnection('online');
    expect(reasonField().props.value).toBe('Rain');
  });

  it('#902 TC2 a pause asked for again starts without the reason typed before', async () => {
    await renderWithOtherOpen();
    await fireEvent.changeText(reasonField(), 'Rain');
    await press('floor.receive.keepUnloading');
    await press('floor.receive.pause');
    expect(screen.queryByLabelText(translate('floor.receive.pauseReason.typed'))).toBeNull();
    await press('floor.receive.pauseReason.other');
    expect(reasonField().props.value).toBe('');
  });

  it.each([
    ['floor.receive.pauseReason.break', 'Break'],
    ['floor.receive.pauseReason.waiting', 'Waiting for the dock'],
    ['floor.receive.pauseReason.equipment', 'Equipment problem'],
  ] as const)(
    '#902 TC3 the fixed reason %s is sent with one press, also with the field open',
    async (reasonKey, reason) => {
      const { calls } = await renderWithOtherOpen();
      await fireEvent.changeText(reasonField(), 'Rain');
      await press(reasonKey);
      await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
      expect(bodyOf(postsTo(calls)[0])).toMatchObject({ action: 'pause', reason });
    },
  );
});

it('APP-FA09 TC2 a send with no answer is kept while the screen is open, also when it shows another delivery in between', async () => {
  const { calls, view } = await renderRunning({
    receipts: [receiptReply(runningUnloading), receiptReply(pausedUnloading)],
    posts: [networkFailure, pausedOk],
  });
  await pauseForBreak();
  await screen.findByText(translate('floor.receive.action.unknown'));
  await view.showReceipt(OTHER_RECEIPT_ID);
  expect(await screen.findByText(translate('floor.receive.detail.failed'))).toBeTruthy();
  await view.showReceipt(RECEIPT_ID);
  await screen.findByText('74 / 120');
  expect(screen.getByText(translate('floor.receive.action.unknown'))).toBeTruthy();
  await press('floor.receive.pauseAgain');
  expect(
    await screen.findByRole('button', { name: translate('floor.receive.resume') }),
  ).toBeTruthy();
  const [first, second] = postsTo(calls);
  expect(postsTo(calls)).toHaveLength(2);
  expect(bodyOf(second)).toEqual(bodyOf(first));
});

it('APP-FA09 TC2 Pause sits in the header as the mockup draws it, and its reason is a line in the content when it is off', async () => {
  serverAnswers({ receipts: [receiptReply(runningUnloading)] });
  await renderReceive('offline');
  await screen.findByText('74 / 120');
  expect(screen.getByText('II')).toBeTruthy();
  expect(screen.getAllByText(translate('floor.off.needsNetwork')).length).toBeGreaterThan(0);
});

it('APP-FA09 TC2 a retry the server refuses frees the command: the next pause asks for a reason and has a new id', async () => {
  const { calls } = await renderRunning({
    receipts: [receiptReply(runningUnloading)],
    posts: [networkFailure, unloadingRefusal(), pausedOk],
  });
  await pauseForBreak();
  await screen.findByText(translate('floor.receive.action.unknown'));
  await press('floor.receive.pauseAgain');
  await screen.findByText(REFUSAL);
  await pauseForBreak();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(3));
  const [first, second, third] = postsTo(calls).map(bodyOf);
  expect(second).toEqual(first);
  expect(third?.['commandId']).not.toBe(first?.['commandId']);
  expect(third).toMatchObject({ action: 'pause', reason: 'Break' });
});
