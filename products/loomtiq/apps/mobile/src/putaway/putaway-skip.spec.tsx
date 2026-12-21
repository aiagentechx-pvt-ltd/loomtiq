import { act, fireEvent, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import {
  DEVICE_DAY_TIMERS,
  REFUSAL,
  answer,
  pressConfirm,
  firstUnit,
  fourthUnit,
  held,
  networkFailure,
  page,
  putAwayDone,
  readsOf,
  renderPutaway,
  scanUnitAndBin,
  scannedText,
  secondUnit,
  serverAnswers,
  thirdUnit,
} from './putaway-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

beforeEach(() => jest.useFakeTimers(DEVICE_DAY_TIMERS));
afterEach(() => jest.useRealTimers());

const titleOf = (position: number, total: number) =>
  translate('floor.putaway.title', { position, total });
const skipButton = () => screen.getByRole('button', { name: translate('floor.putaway.skip') });
const skip = () => fireEvent.press(skipButton());

it('APP-FA07 TC5 "Skip this unit" is there from the start and goes on to the next unit', async () => {
  serverAnswers({ queues: [page([firstUnit, secondUnit])] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await skip();
  expect(await screen.findByText('PAL-0189')).toBeTruthy();
  expect(screen.getByText(titleOf(2, 2))).toBeTruthy();
});

it('APP-FA07 TC5 skipping reads the queue again, so a unit somebody else moved leaves the list and the count', async () => {
  const calls = serverAnswers({
    queues: [page([firstUnit, secondUnit, thirdUnit]), page([secondUnit, thirdUnit])],
  });
  await renderPutaway();
  await screen.findByText(titleOf(1, 3));
  await skip();
  expect(await screen.findByText(titleOf(1, 2))).toBeTruthy();
  expect(screen.getByText('PAL-0189')).toBeTruthy();
  expect(readsOf(calls, '/put-away-queue')).toHaveLength(2);
});

it('APP-FA07 TC5 skipping clears the refusal text and the steps of the unit left', async () => {
  serverAnswers({
    queues: [page([firstUnit, secondUnit])],
    posts: [() => Promise.resolve(answer(422, { code: 'route_not_allowed', message: REFUSAL }))],
  });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await pressConfirm();
  await screen.findByText(REFUSAL);
  await skip();
  await screen.findByText('PAL-0189');
  expect(screen.queryByText(REFUSAL)).toBeNull();
  expect(screen.queryByText(scannedText('PAL-0188'))).toBeNull();
  expect(screen.getByText(translate('floor.putaway.scanUnit', { code: 'PAL-0189' }))).toBeTruthy();
});

it('APP-FA07 TC5 with one unit, skipping clears its steps and its notice and shows it again', async () => {
  serverAnswers({
    queues: [page([firstUnit])],
    posts: [() => Promise.resolve(answer(422, { code: 'route_not_allowed', message: REFUSAL }))],
  });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await pressConfirm();
  await screen.findByText(REFUSAL);
  await skip();
  expect(
    await screen.findByText(translate('floor.putaway.scanUnit', { code: 'PAL-0188' })),
  ).toBeTruthy();
  expect(screen.queryByText(REFUSAL)).toBeNull();
  expect(screen.queryByText(scannedText('PAL-0188'))).toBeNull();
  expect(screen.queryByText(scannedText('F-B07-03'))).toBeNull();
});

it('APP-FA07 TC5 skipping every unit now in the queue starts the round again at the first', async () => {
  serverAnswers({ queues: [page([firstUnit, secondUnit])] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await skip();
  await screen.findByText('PAL-0189');
  await skip();
  expect(await screen.findByText('PAL-0188')).toBeTruthy();
  expect(screen.getByText(titleOf(1, 2))).toBeTruthy();
});

it('APP-FA07 TC5 with A, B, C and D and A gone after a re-read, skipping C offers D, not B', async () => {
  serverAnswers({
    queues: [
      page([firstUnit, secondUnit, thirdUnit, fourthUnit]),
      page([secondUnit, thirdUnit, fourthUnit]),
    ],
  });
  await renderPutaway();
  await screen.findByText(titleOf(1, 4));
  await skip();
  await screen.findByText(titleOf(1, 3));
  expect(screen.getByText('PAL-0189')).toBeTruthy();
  await skip();
  await screen.findByText('PAL-0190');
  await skip();
  expect(await screen.findByText('PAL-0191')).toBeTruthy();
  expect(screen.getByText(titleOf(3, 3))).toBeTruthy();
});

it('APP-FA07 TC5 Skip is off with its reason while a put-away is being sent', async () => {
  const slow = held();
  serverAnswers({ queues: [page([firstUnit, secondUnit])], posts: [slow.answer] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await pressConfirm();
  await fireEvent.press(skipButton());
  expect(screen.getByText('PAL-0188')).toBeTruthy();
  expect(screen.queryByText('PAL-0189')).toBeNull();
  expect(
    screen.getAllByText(translate('floor.putaway.off.sending'), { includeHiddenElements: true })
      .length,
  ).toBeGreaterThan(1);
  await act(async () => slow.release(putAwayDone()));
});

it('APP-FA07 TC4 a unit skipped with an unknown result says so again when it comes back', async () => {
  serverAnswers({ queues: [page([firstUnit])], posts: [networkFailure] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await pressConfirm();
  await screen.findByText(translate('floor.putaway.sendFailed'));
  await skip();
  expect(await screen.findByText(translate('floor.putaway.sendFailed'))).toBeTruthy();
  expect(screen.getByText(scannedText('F-B07-03'))).toBeTruthy();
});

it('APP-FA07 TC4 a unit that left the queue and came back starts clean', async () => {
  serverAnswers({
    queues: [page([firstUnit, secondUnit]), page([secondUnit]), page([firstUnit, secondUnit])],
    posts: [networkFailure],
  });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await pressConfirm();
  await screen.findByText(translate('floor.putaway.sendFailed'));
  await skip();
  await screen.findByText(titleOf(1, 1));
  await skip();
  await screen.findByText('PAL-0188');
  expect(screen.queryByText(translate('floor.putaway.sendFailed'))).toBeNull();
  await scanUnitAndBin();
  expect(screen.queryByText(translate('floor.putaway.locked'))).toBeNull();
});
