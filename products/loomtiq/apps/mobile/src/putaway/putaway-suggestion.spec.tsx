import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { Vibration } from 'react-native';
import {
  BIN_ID,
  BIN_PATH,
  DEVICE_DAY_TIMERS,
  FIRST_UNIT_ID,
  OTHER_BIN_ID,
  OTHER_BIN_PATH,
  answer,
  firstUnit,
  held,
  outlineOfCard,
  page,
  pressConfirm,
  readsOf,
  renderPutaway,
  reply,
  scanCode,
  scanUnitAndBin,
  scannedText,
  serverAnswers,
  suggestionFor,
} from './putaway-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));
/** The pattern of a refused scan (see scan-feedback.ts): a warning uses it too. */
const REFUSED_PATTERN = [0, 200, 120, 200];
const refusedPulses = () =>
  jest
    .mocked(Vibration.vibrate)
    .mock.calls.filter(([pattern]) => String(pattern) === String(REFUSED_PATTERN));

beforeEach(() => {
  jest.useFakeTimers(DEVICE_DAY_TIMERS);
  jest.spyOn(Vibration, 'vibrate').mockClear();
});
afterEach(() => {
  jest.useRealTimers();
});

const suggestedHere = suggestionFor(FIRST_UNIT_ID, { id: BIN_ID, path: BIN_PATH });
const suggestedOther = suggestionFor(FIRST_UNIT_ID, { id: OTHER_BIN_ID, path: OTHER_BIN_PATH });
const differentWords = (path: string) => translate('floor.putaway.suggest.different', { path });
const binFullButton = () =>
  screen.getByRole('button', { name: translate('floor.putaway.binFull') });

it('RCK-11 TC1 a suggestion shows the place and its zone words, and the card stays plain until a bin is scanned', async () => {
  serverAnswers({ queues: [page([firstUnit])], suggestions: [[suggestedHere]] });
  await renderPutaway();
  expect((await screen.findAllByText('F-B07-03')).length).toBeGreaterThan(0);
  const zoneWords = [
    translate('floor.putaway.suggest.zone', { zone: 'fast' }),
    translate('floor.putaway.suggest.reason.zone_matches_status'),
    translate('floor.putaway.suggest.reason.has_room'),
  ].join(' · ');
  expect(screen.getByText(zoneWords)).toBeTruthy();
  expect(outlineOfCard('floor.putaway.putIn')).toBe(1);
});

it('RCK-11 TC2 the suggested bin scanned goes to Confirm without a warning', async () => {
  serverAnswers({ queues: [page([firstUnit])], suggestions: [[suggestedHere]] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await screen.findAllByText('F-B07-03');
  await scanUnitAndBin();
  expect(screen.getByRole('button', { name: translate('floor.putaway.confirmDrop') })).toBeTruthy();
  expect(screen.queryByText(differentWords(BIN_PATH), { exact: false })).toBeNull();
  expect(refusedPulses()).toHaveLength(0);
  expect(outlineOfCard('floor.putaway.putIn')).toBe(2);
});

it('RCK-11 TC3 another bin warns with the suggested path, vibrates and still allows Confirm', async () => {
  serverAnswers({ queues: [page([firstUnit])], suggestions: [[suggestedOther]] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await screen.findAllByText('F-B07-04');
  await scanUnitAndBin('PAL-0188', BIN_PATH);
  expect(screen.getByText(differentWords(OTHER_BIN_PATH))).toBeTruthy();
  expect(refusedPulses()).toHaveLength(1);
  expect(screen.getByRole('button', { name: translate('floor.putaway.confirmDrop') })).toBeTruthy();
});

it('#935 TC3 the warning about another bin stands between the suggested bin and the steps', async () => {
  serverAnswers({ queues: [page([firstUnit])], suggestions: [[suggestedOther]] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await screen.findAllByText('F-B07-04');
  await scanUnitAndBin('PAL-0188', BIN_PATH);
  const drawn = JSON.stringify(screen.toJSON());
  const suggestedAt = drawn.indexOf(translate('floor.putaway.putIn'));
  const warningAt = drawn.indexOf(differentWords(OTHER_BIN_PATH));
  const stepsAt = drawn.indexOf(translate('floor.putaway.scanned', { code: 'PAL-0188' }));
  expect(suggestedAt).toBeGreaterThan(-1);
  expect(warningAt).toBeGreaterThan(suggestedAt);
  expect(stepsAt).toBeGreaterThan(warningAt);
});

it('RCK-11 TC4 Bin full asks again without the shown bin and shows the new suggestion', async () => {
  const calls = serverAnswers({
    queues: [page([firstUnit])],
    suggestions: [[suggestedHere], [suggestedOther]],
  });
  await renderPutaway();
  await screen.findAllByText('F-B07-03');
  await fireEvent.press(binFullButton());
  expect((await screen.findAllByText('F-B07-04')).length).toBeGreaterThan(0);
  const reads = readsOf(calls, '/put-away-suggestions');
  expect(reads).toHaveLength(2);
  expect(reads[0]?.url).not.toContain('without');
  expect(reads[1]?.url).toContain(`without=${BIN_ID}`);
});

it('RCK-11 TC4 an older suggestion read that answers late never replaces the newer one', async () => {
  const older = held();
  serverAnswers({
    queues: [page([firstUnit])],
    suggestions: [older.answer, [suggestedOther]],
  });
  const { setConnection } = await renderPutaway();
  await screen.findByText('PAL-0188');
  await setConnection('offline');
  await setConnection('online');
  expect((await screen.findAllByText('F-B07-04')).length).toBeGreaterThan(0);
  await act(async () => older.release(reply([suggestedHere])));
  expect(screen.queryByText('F-B07-03', { exact: false })).toBeNull();
});

it('RCK-11 TC5 a refused send with place_zone_mismatch shows the server text and the unit stays unlocked', async () => {
  const refusal = 'The zone of this place does not take stock in this status.';
  serverAnswers({
    queues: [page([firstUnit])],
    suggestions: [[suggestedOther]],
    posts: [() => Promise.resolve(answer(422, { code: 'place_zone_mismatch', message: refusal }))],
  });
  await renderPutaway();
  await screen.findAllByText('F-B07-04');
  await scanUnitAndBin('PAL-0188', BIN_PATH);
  await pressConfirm();
  expect(await screen.findByText(refusal)).toBeTruthy();
  await scanCode(OTHER_BIN_PATH);
  await screen.findByText(scannedText('F-B07-04'));
  expect(screen.queryByText(translate('floor.putaway.locked'))).toBeNull();
  expect(screen.getByRole('button', { name: translate('floor.putaway.confirmDrop') })).toBeTruthy();
});

it('RCK-11 TC6 with no network the suggestion is not read, the card says so, and a scan still needs the network', async () => {
  const calls = serverAnswers({ queues: [page([firstUnit])], suggestions: [[suggestedHere]] });
  await renderPutaway('offline');
  await screen.findByText('PAL-0188');
  expect(screen.getAllByText(translate('floor.putaway.suggest.offline')).length).toBeGreaterThan(0);
  expect(readsOf(calls, '/put-away-suggestions')).toHaveLength(0);
  await scanCode('PAL-0188');
  expect(await screen.findByText(translate('floor.off.needsNetwork'))).toBeTruthy();
  expect(refusedPulses()).toHaveLength(1);
  await waitFor(() => expect(readsOf(calls, '/inventory/scan')).toHaveLength(0));
});
