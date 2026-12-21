import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { answer, bodyOf, networkFailure, postsTo, reply } from '../testing/field-app-frame';
import {
  PACKAGES_PATH,
  receiptReadsOf,
  REFUSAL,
  stateOf,
  unloadingRefusal,
  packagesOf,
  press,
  receiptReply,
  renderReceive,
  runningUnloading,
  serverAnswers,
  unloadingResult,
} from './receive-test-kit';

// The device index loads every Expo native module; the camera is not what these tests are about.
jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

const failing = (status: number) => () => answer(status, { code: 'failed', message: 'No.' });
const refusal = unloadingRefusal;

describe('reading the delivery', () => {
  it.each([
    ['401', failing(401), 'floor.receive.action.signedOut'],
    ['403', failing(403), 'floor.receive.forbidden'],
    ['404', failing(404), 'floor.receive.detail.notFound'],
    ['400', refusal(400), 'floor.receive.detail.failed'],
    ['409', refusal(409), 'floor.receive.detail.failed'],
    ['422', refusal(422), 'floor.receive.detail.failed'],
    ['500', failing(500), 'floor.receive.detail.failed'],
    ['a network failure', networkFailure, 'floor.off.needsNetwork'],
    [
      'a reply that breaks the contract',
      () => reply({ id: 'nope' }),
      'floor.receive.detail.failed',
    ],
  ] as const)(
    'APP-FA09 a receipt read that fails with %s says why and offers Try again',
    async (_name, failure, words) => {
      serverAnswers({ receipts: [failure, receiptReply(runningUnloading)] });
      await renderReceive();
      expect(await screen.findByText(translate(words))).toBeTruthy();
      await press('floor.receive.tryAgain');
      expect(await screen.findByText('74 / 120')).toBeTruthy();
    },
  );

  it('APP-FA09 a packages read that fails keeps the screen from drawing and Try again reads it again', async () => {
    let reads = 0;
    serverAnswers({
      receipts: [receiptReply(runningUnloading)],
      packages: () => {
        reads += 1;
        return reads === 1 ? failing(500)() : reply(packagesOf());
      },
    });
    await renderReceive();
    expect(await screen.findByText(translate('floor.receive.detail.failed'))).toBeTruthy();
    expect(screen.queryByText('74 / 120')).toBeNull();
    await press('floor.receive.tryAgain');
    expect(await screen.findByText('74 / 120')).toBeTruthy();
  });

  it.each([
    ['403', 403],
    ['500', 500],
  ] as const)(
    'APP-FA09 a package types read that fails with %s does not block the screen: the type key is the label',
    async (_name, status) => {
      serverAnswers({ receipts: [receiptReply(runningUnloading)], types: failing(status) });
      await renderReceive();
      expect(
        await screen.findByText(translate('floor.receive.scanned', { type: 'roll' })),
      ).toBeTruthy();
      expect(screen.getByText('74 / 120')).toBeTruthy();
    },
  );

  it('APP-FA09 a packages read refused with 403 does not say the person may not see deliveries', async () => {
    serverAnswers({ receipts: [receiptReply(runningUnloading)], packages: failing(403) });
    await renderReceive();
    expect(await screen.findByText(translate('floor.receive.detail.failed'))).toBeTruthy();
    expect(screen.queryByText(translate('floor.receive.forbidden'))).toBeNull();
  });

  it('APP-FA09 a failed read heals by itself when the connection returns after a network failure', async () => {
    const calls = serverAnswers({ receipts: [networkFailure, receiptReply(runningUnloading)] });
    const view = await renderReceive();
    expect(await screen.findByText(translate('floor.off.needsNetwork'))).toBeTruthy();
    await view.setConnection('offline');
    await view.setConnection('online');
    expect(await screen.findByText('74 / 120')).toBeTruthy();
    expect(receiptReadsOf(calls)).toHaveLength(2);
  });

  it('APP-FA09 a failed read that is not a network failure is not read again when the connection returns', async () => {
    const calls = serverAnswers({ receipts: [failing(500), receiptReply(runningUnloading)] });
    const view = await renderReceive();
    expect(await screen.findByText(translate('floor.receive.detail.failed'))).toBeTruthy();
    await view.setConnection('offline');
    await view.setConnection('online');
    expect(receiptReadsOf(calls)).toHaveLength(1);
  });

  it('APP-FA09 a delivery with no declared package says so and has no progress bar', async () => {
    serverAnswers({
      receipts: [receiptReply(runningUnloading, 0)],
      packages: () => reply({ ...packagesOf(0) }),
    });
    await renderReceive();
    expect(await screen.findByText(translate('floor.receive.noDeclared'))).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('APP-FA09 the packages are read from the receipt named by the route', async () => {
    const calls = serverAnswers({ receipts: [receiptReply(runningUnloading)] });
    await renderReceive();
    await screen.findByText('74 / 120');
    expect(calls.some((call) => call.url.includes(PACKAGES_PATH))).toBe(true);
  });
});

describe('sending a pause', () => {
  async function pauseWith(post: () => Promise<Response>, more: (() => Promise<Response>)[] = []) {
    const calls = serverAnswers({
      receipts: [receiptReply(runningUnloading)],
      posts: [post, ...more],
    });
    await renderReceive();
    await screen.findByText('74 / 120');
    await press('floor.receive.pause');
    await press('floor.receive.pauseReason.break');
    return calls;
  }

  it.each([
    ['400 WRITE-001 with its sentence in the first field', refusal(400)],
    ['409', refusal(409)],
    ['422', refusal(422)],
  ] as const)('APP-FA09 a %s shows the server text and frees the command', async (_name, post) => {
    const calls = await pauseWith(post, [() => reply(unloadingResult('paused'))]);
    expect(await screen.findByText(REFUSAL)).toBeTruthy();
    await waitFor(() => expect(stateOf('floor.receive.pause')).toMatchObject({ disabled: false }));
    await press('floor.receive.pause');
    await press('floor.receive.pauseReason.break');
    await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
    const [first, second] = postsTo(calls);
    expect(bodyOf(second).commandId).not.toBe(bodyOf(first).commandId);
  });

  it.each([
    ['a 500', failing(500)],
    ['a 404', failing(404)],
    ['a network failure', networkFailure],
    ['a reply that breaks the contract', () => reply({ state: 'maybe' })],
  ] as const)(
    'APP-FA09 %s leaves the outcome unknown: the same body and commandId are sent again',
    async (_name, post) => {
      const calls = await pauseWith(post, [() => reply(unloadingResult('paused'))]);
      expect(await screen.findByText(translate('floor.receive.action.unknown'))).toBeTruthy();
      await press('floor.receive.pauseAgain');
      await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
      expect(bodyOf(postsTo(calls)[1])).toEqual(bodyOf(postsTo(calls)[0]));
    },
  );

  it.each([
    ['401', 'floor.receive.action.signedOut'],
    ['403', 'floor.receive.action.forbidden'],
  ] as const)(
    'APP-FA09 a %s on the retry of an unknown send does not free the command',
    async (status, words) => {
      const calls = await pauseWith(networkFailure, [
        failing(Number(status)),
        () => reply(unloadingResult('paused')),
      ]);
      await screen.findByText(translate('floor.receive.action.unknown'));
      await press('floor.receive.pauseAgain');
      expect(await screen.findByText(translate(words))).toBeTruthy();
      await press('floor.receive.pauseAgain');
      await waitFor(() => expect(postsTo(calls)).toHaveLength(3));
      const [first, second, third] = postsTo(calls);
      expect(bodyOf(second)).toEqual(bodyOf(first));
      expect(bodyOf(third)).toEqual(bodyOf(first));
    },
  );

  it.each([
    ['401', 'floor.receive.action.signedOut'],
    ['403', 'floor.receive.action.forbidden'],
  ] as const)(
    'APP-FA09 a %s on the first send says why, and the next intent has a new commandId',
    async (status, words) => {
      const calls = await pauseWith(failing(Number(status)), [
        () => reply(unloadingResult('paused')),
      ]);
      expect(await screen.findByText(translate(words))).toBeTruthy();
      await press('floor.receive.pause');
      await press('floor.receive.pauseReason.break');
      await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
      const [first, second] = postsTo(calls);
      expect(bodyOf(second).commandId).not.toBe(bodyOf(first).commandId);
    },
  );
});

it('APP-FA09 the supplier-number scan needs no network: a scan offline still finds the package', async () => {
  serverAnswers({ receipts: [receiptReply(runningUnloading)] });
  await renderReceive('offline');
  await screen.findByText('74 / 120');
  await fireEvent.changeText(screen.getByLabelText(translate('floor.dock.label')), 'SUP-0002');
  await fireEvent.press(screen.getByLabelText(translate('floor.dock.submit')));
  expect(await screen.findByText('R-0002')).toBeTruthy();
  expect(stateOf('floor.receive.pause')).toMatchObject({
    disabled: true,
  });
});
