import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import {
  BIN_ID,
  BUSINESS_DATE,
  DEVICE_DAY_TIMERS,
  FIRST_UNIT_ID,
  NEXT_BUSINESS_DATE,
  OTHER_BIN_PATH,
  bodyOf,
  contextOf,
  pressConfirm,
  firstUnit,
  held,
  networkFailure,
  page,
  postsTo,
  putAwayDone,
  readsOf,
  renderPutaway,
  reply,
  scanCode,
  scanUnitAndBin,
  serverAnswers,
} from './putaway-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

beforeEach(() => jest.useFakeTimers(DEVICE_DAY_TIMERS));
afterEach(() => jest.useRealTimers());

const reasonOf = (key: Parameters<typeof translate>[0]) =>
  screen.queryByText(translate(key), { includeHiddenElements: true });

it('APP-FA07 TC6 while the branch date is being read Confirm is off with its reason, then it is on', async () => {
  const slow = held();
  const calls = serverAnswers({
    queues: [page([firstUnit])],
    businessDates: [slow.answer, BUSINESS_DATE],
    posts: [putAwayDone],
  });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  expect(reasonOf('floor.putaway.off.dateLoading')).toBeTruthy();
  await pressConfirm();
  expect(postsTo(calls)).toHaveLength(0);
  slow.release(
    reply({
      company: null,
      division: null,
      branch: null,
      employee: { code: 'E0042', name: 'Ravi' },
      lastSignInAt: null,
      businessDate: BUSINESS_DATE,
    }),
  );
  await waitFor(() => expect(reasonOf('floor.putaway.off.dateLoading')).toBeNull());
  await pressConfirm();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
});

it('APP-FA07 TC6 a branch date that could not be read says so, and Try again reads it again', async () => {
  const calls = serverAnswers({
    queues: [page([firstUnit])],
    businessDates: [networkFailure, BUSINESS_DATE],
    posts: [putAwayDone],
  });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await waitFor(() => expect(reasonOf('floor.putaway.off.dateFailed')).toBeTruthy());
  expect(reasonOf('floor.putaway.off.noBranchDate')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: translate('floor.putaway.tryAgain') }));
  await waitFor(() => expect(reasonOf('floor.putaway.off.dateFailed')).toBeNull());
  await pressConfirm();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['businessDate']).toBe(BUSINESS_DATE);
});

it('APP-FA07 TC6 a person with no branch date has Confirm turned off with its own reason', async () => {
  const calls = serverAnswers({ queues: [page([firstUnit])], businessDates: [null] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await waitFor(() => expect(reasonOf('floor.putaway.off.noBranchDate')).toBeTruthy());
  await pressConfirm();
  expect(postsTo(calls)).toHaveLength(0);
});

it('APP-FA07 TC3 the date posted is the branch date of the context, never the device day', async () => {
  const calls = serverAnswers({ queues: [page([firstUnit])], posts: [putAwayDone] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await waitFor(() => expect(reasonOf('floor.putaway.off.dateLoading')).toBeNull());
  await pressConfirm();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(new Date().toISOString().slice(0, 10)).not.toBe(BUSINESS_DATE);
  expect(bodyOf(postsTo(calls)[0])['businessDate']).toBe(BUSINESS_DATE);
});

it('APP-FA07 TC3 the working context is read again with every queue read, so a shift across midnight posts the new date', async () => {
  const calls = serverAnswers({
    queues: [page([firstUnit])],
    businessDates: [BUSINESS_DATE, NEXT_BUSINESS_DATE],
    posts: [putAwayDone],
  });
  const { setConnection } = await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await setConnection('offline');
  await setConnection('online');
  await waitFor(() => expect(readsOf(calls, '/auth/context')).toHaveLength(2));
  await waitFor(() => expect(readsOf(calls, '/put-away-queue')).toHaveLength(2));
  await pressConfirm();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['businessDate']).toBe(NEXT_BUSINESS_DATE);
});

it('APP-FA07 TC4 a retry after an unknown outcome sends the same body, with the date it first had', async () => {
  const calls = serverAnswers({
    queues: [page([firstUnit])],
    businessDates: [BUSINESS_DATE, BUSINESS_DATE, NEXT_BUSINESS_DATE],
    posts: [networkFailure, putAwayDone],
  });
  const { setConnection } = await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await waitFor(() => expect(reasonOf('floor.putaway.off.dateLoading')).toBeNull());
  await pressConfirm();
  await screen.findByText(translate('floor.putaway.sendFailed'));
  await setConnection('offline');
  await setConnection('online');
  await waitFor(() => expect(readsOf(calls, '/auth/context')).toHaveLength(3));
  await pressConfirm();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second).toEqual(first);
  expect(second?.['businessDate']).toBe(BUSINESS_DATE);
});

/** The screen with its unit and bin scanned, while the branch date was `BUSINESS_DATE`. */
async function readyToConfirm(server: Omit<Parameters<typeof serverAnswers>[0], 'queues'>) {
  const calls = serverAnswers({ queues: [page([firstUnit])], ...server });
  const view = await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await waitFor(() => expect(reasonOf('floor.putaway.off.dateLoading')).toBeNull());
  return { calls, ...view };
}

it('#1978 TC1 a put-away confirmed after midnight on a screen opened before it carries the new date', async () => {
  const { calls } = await readyToConfirm({
    businessDates: [BUSINESS_DATE, NEXT_BUSINESS_DATE],
    posts: [putAwayDone],
  });
  await pressConfirm();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['businessDate']).toBe(NEXT_BUSINESS_DATE);
});

it('#1978 TC3 a put-away without an answer from before midnight goes again after it with its first id and date', async () => {
  const { calls } = await readyToConfirm({
    businessDates: [BUSINESS_DATE, BUSINESS_DATE, NEXT_BUSINESS_DATE],
    posts: [networkFailure, putAwayDone],
  });
  await pressConfirm();
  await screen.findByText(translate('floor.putaway.sendFailed'));
  await pressConfirm();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second).toEqual(first);
  expect(first?.['businessDate']).toBe(BUSINESS_DATE);
});

it('#1978 TC4 when the date cannot be read at the confirm nothing is sent, until Try again reads it', async () => {
  const { calls } = await readyToConfirm({
    businessDates: [BUSINESS_DATE, networkFailure, NEXT_BUSINESS_DATE],
    posts: [putAwayDone],
  });
  await pressConfirm();
  await waitFor(() => expect(reasonOf('floor.putaway.off.dateFailed')).toBeTruthy());
  expect(postsTo(calls)).toHaveLength(0);
  await fireEvent.press(screen.getByRole('button', { name: translate('floor.putaway.tryAgain') }));
  await waitFor(() => expect(reasonOf('floor.putaway.off.dateFailed')).toBeNull());
  await pressConfirm();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['businessDate']).toBe(NEXT_BUSINESS_DATE);
});

it('#1978 TC4 when the person has no branch date any more at the confirm nothing is sent', async () => {
  const { calls } = await readyToConfirm({ businessDates: [BUSINESS_DATE, null] });
  await pressConfirm();
  await waitFor(() => expect(reasonOf('floor.putaway.off.noBranchDate')).toBeTruthy());
  expect(postsTo(calls)).toHaveLength(0);
});

it('#1978 TC5 a device clock that moves to another day does not change the date of the put-away', async () => {
  const { calls } = await readyToConfirm({ posts: [putAwayDone] });
  jest.setSystemTime(new Date('2027-01-05T09:30:00.000Z'));
  await pressConfirm();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['businessDate']).toBe(BUSINESS_DATE);
});

it('#1978 TC1 a second press and a scan while the date is read change nothing, and one put-away is sent', async () => {
  const slow = held();
  const { calls } = await readyToConfirm({
    businessDates: [BUSINESS_DATE, slow.answer],
    posts: [putAwayDone],
  });
  await pressConfirm();
  await pressConfirm();
  await scanCode(OTHER_BIN_PATH);
  expect(readsOf(calls, '/auth/context')).toHaveLength(2);
  slow.release(reply(contextOf(NEXT_BUSINESS_DATE)));
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['lines']).toEqual([
    { handlingUnitId: FIRST_UNIT_ID, toLocationId: BIN_ID },
  ]);
});

it('#1978 TC4 a put-away whose screen is left while the date is read is not sent', async () => {
  const slow = held();
  const { calls, back } = await readyToConfirm({ businessDates: [BUSINESS_DATE, slow.answer] });
  await pressConfirm();
  await back();
  await act(async () => slow.release(reply(contextOf(NEXT_BUSINESS_DATE))));
  expect(postsTo(calls)).toHaveLength(0);
});
