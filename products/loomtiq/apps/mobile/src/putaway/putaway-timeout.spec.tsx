import { act, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { COMMAND_TIMEOUT_MS } from '@loomtiq/mobile-kit';
import {
  DEVICE_DAY_TIMERS,
  bodyOf,
  firstUnit,
  held,
  page,
  postsTo,
  pressConfirm,
  putAwayDone,
  renderPutaway,
  scanUnitAndBin,
  serverAnswers,
} from './putaway-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

const WAITS_THAT_RUN_ON_THE_TIMER = ['setTimeout', 'clearTimeout'];

beforeEach(() =>
  jest.useFakeTimers({
    now: DEVICE_DAY_TIMERS.now,
    doNotFake: DEVICE_DAY_TIMERS.doNotFake.filter(
      (timer) => !WAITS_THAT_RUN_ON_THE_TIMER.includes(timer),
    ),
  }),
);
afterEach(() => jest.useRealTimers());

it('#898 TC2 a put-away that never answers leaves the outcome unknown after the limit, and the retry sends the same commandId', async () => {
  const calls = serverAnswers({
    queues: [page([firstUnit])],
    posts: [held().answer, putAwayDone],
  });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await pressConfirm();
  await act(async () => jest.advanceTimersByTimeAsync(COMMAND_TIMEOUT_MS));
  expect(await screen.findByText(translate('floor.putaway.sendFailed'))).toBeTruthy();
  await pressConfirm();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(first?.['commandId']).toBe(second?.['commandId']);
});
