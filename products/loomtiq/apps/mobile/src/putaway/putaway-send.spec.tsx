import { act, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import {
  DEVICE_DAY_TIMERS,
  BIN_ID,
  BUSINESS_DATE,
  COMMAND_ID_V7,
  FIRST_UNIT_ID,
  OTHER_BIN_ID,
  OTHER_BIN_PATH,
  REFUSAL,
  answer,
  bodyOf,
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
  scannedText,
  secondUnit,
  serverAnswers,
} from './putaway-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

beforeEach(() => jest.useFakeTimers(DEVICE_DAY_TIMERS));
afterEach(() => jest.useRealTimers());

const text = (key: Parameters<typeof translate>[0]) => translate(key);
const reasonOf = (key: Parameters<typeof translate>[0]) =>
  screen.queryByText(translate(key), { includeHiddenElements: true });

/** The server saved an earlier send with this id. */
const alreadySaved = () =>
  Promise.resolve(answer(409, { code: 'idempotency_conflict', message: 'Used already.' }));

/** Opens the screen on the first unit, with the unit and the bin scanned. */
async function readyToConfirm(server: Parameters<typeof serverAnswers>[0]) {
  const calls = serverAnswers(server);
  const view = await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  return { calls, ...view };
}

it('APP-FA07 TC3 the unit and the bin confirmed send one POST with the line, the context date and a v7 id, then the next unit', async () => {
  const { calls } = await readyToConfirm({
    queues: [page([firstUnit, secondUnit]), page([secondUnit])],
    posts: [putAwayDone],
  });
  await pressConfirm();
  await waitFor(() => expect(screen.getByText('PAL-0189')).toBeTruthy());
  const posts = postsTo(calls);
  expect(posts).toHaveLength(1);
  expect(String(posts[0]?.url)).toContain('/v1/inventory/movements/put-away-handling-units');
  const body = bodyOf(posts[0]);
  expect(body['lines']).toEqual([{ handlingUnitId: FIRST_UNIT_ID, toLocationId: BIN_ID }]);
  expect(body['businessDate']).toBe(BUSINESS_DATE);
  expect(String(body['commandId'])).toMatch(COMMAND_ID_V7);
  expect(
    screen.getByText(translate('floor.putaway.title', { position: 1, total: 1 })),
  ).toBeTruthy();
});

it('APP-FA07 TC3 while the POST runs Confirm is off with its reason and a press, a second press or a scan sends and reads nothing', async () => {
  const slow = held();
  const { calls } = await readyToConfirm({ queues: [page([firstUnit])], posts: [slow.answer] });
  const scansBefore = readsOf(calls, '/inventory/scan').length;
  await pressConfirm();
  expect(
    await screen.findAllByText(text('floor.putaway.off.sending'), { includeHiddenElements: true }),
  ).not.toHaveLength(0);
  await pressConfirm();
  await scanCode(OTHER_BIN_PATH);
  expect(postsTo(calls)).toHaveLength(1);
  expect(readsOf(calls, '/inventory/scan')).toHaveLength(scansBefore);
  expect(
    screen.getAllByText(text('floor.putaway.off.sending'), { includeHiddenElements: true }).length,
  ).toBeGreaterThan(1);
  await act(async () => slow.release(putAwayDone()));
});

it('APP-FA07 TC4 after a network failure the retry sends the same commandId', async () => {
  const { calls } = await readyToConfirm({
    queues: [page([firstUnit])],
    posts: [networkFailure, putAwayDone],
  });
  await pressConfirm();
  expect(await screen.findByText(text('floor.putaway.sendFailed'))).toBeTruthy();
  await pressConfirm();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(first?.['commandId']).toBe(second?.['commandId']);
});

it('APP-FA07 TC4 when the outcome is unknown the bin is locked: a scan of another bin is refused with its reason and sends nothing', async () => {
  const { calls } = await readyToConfirm({
    queues: [page([firstUnit])],
    posts: [networkFailure, putAwayDone],
  });
  await pressConfirm();
  await screen.findByText(text('floor.putaway.sendFailed'));
  const scansBefore = readsOf(calls, '/inventory/scan').length;
  await scanCode(OTHER_BIN_PATH);
  expect(await screen.findByText(text('floor.putaway.locked'))).toBeTruthy();
  expect(readsOf(calls, '/inventory/scan')).toHaveLength(scansBefore);
  expect(screen.getByText(scannedText('F-B07-03'))).toBeTruthy();
  await pressConfirm();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second).toEqual(first);
  expect(second?.['lines']).toEqual([{ handlingUnitId: FIRST_UNIT_ID, toLocationId: BIN_ID }]);
});

it('APP-FA07 TC4 a retry that is answered frees the lock: a unit still in the queue starts clean', async () => {
  await readyToConfirm({
    queues: [page([firstUnit])],
    posts: [networkFailure, putAwayDone],
  });
  await pressConfirm();
  await screen.findByText(text('floor.putaway.sendFailed'));
  await pressConfirm();
  await waitFor(() => expect(screen.queryByText(scannedText('F-B07-03'))).toBeNull());
  await scanUnitAndBin('PAL-0188', OTHER_BIN_PATH);
  expect(screen.queryByText(text('floor.putaway.locked'))).toBeNull();
});

it.each([
  ['401', 'floor.putaway.signedOut'],
  ['403', 'floor.putaway.forbidden'],
] as const)(
  'APP-FA07 TC4 a retry turned away with %s keeps the lock, because the first send may have been applied',
  async (status, words) => {
    const { calls } = await readyToConfirm({
      queues: [page([firstUnit])],
      posts: [networkFailure, () => answer(Number(status), {}), putAwayDone],
    });
    await pressConfirm();
    await screen.findByText(text('floor.putaway.sendFailed'));
    await pressConfirm();
    await screen.findByText(text(words));
    await scanCode(OTHER_BIN_PATH);
    expect(await screen.findByText(text('floor.putaway.locked'))).toBeTruthy();
    await pressConfirm();
    await waitFor(() => expect(postsTo(calls)).toHaveLength(3));
    const [first, , third] = postsTo(calls).map(bodyOf);
    expect(third).toEqual(first);
  },
);

it('APP-FA07 TC4 after a definite refusal another bin is a new intent with a new commandId', async () => {
  const { calls } = await readyToConfirm({
    queues: [page([firstUnit])],
    posts: [
      () => Promise.resolve(answer(422, { code: 'route_not_allowed', message: REFUSAL })),
      putAwayDone,
    ],
  });
  await pressConfirm();
  await screen.findByText(REFUSAL);
  await scanCode(OTHER_BIN_PATH);
  await screen.findByText(scannedText('F-B07-04'));
  await pressConfirm();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(first?.['commandId']).not.toBe(second?.['commandId']);
  expect(second?.['lines']).toEqual([
    { handlingUnitId: FIRST_UNIT_ID, toLocationId: OTHER_BIN_ID },
  ]);
});

it('APP-FA07 TC5 a 422 route_not_allowed shows its message and keeps the steps', async () => {
  await readyToConfirm({
    queues: [page([firstUnit, secondUnit])],
    posts: [() => Promise.resolve(answer(422, { code: 'route_not_allowed', message: REFUSAL }))],
  });
  await pressConfirm();
  expect(await screen.findByText(REFUSAL)).toBeTruthy();
  expect(screen.getByText(scannedText('PAL-0188'))).toBeTruthy();
  expect(screen.getByText(scannedText('F-B07-03'))).toBeTruthy();
});

it('APP-FA07 TC5 a 409 shows its message too', async () => {
  await readyToConfirm({
    queues: [page([firstUnit])],
    posts: [() => Promise.resolve(answer(409, { code: 'WRITE-003', message: REFUSAL }))],
  });
  await pressConfirm();
  expect(await screen.findByText(REFUSAL)).toBeTruthy();
});

it('#1077 TC7 a put-away that was already saved moves on to the next unit, says so and sends nothing more', async () => {
  const { calls } = await readyToConfirm({
    queues: [page([firstUnit, secondUnit]), page([secondUnit])],
    posts: [networkFailure, alreadySaved],
  });
  await pressConfirm();
  await screen.findByText(text('floor.putaway.sendFailed'));

  await pressConfirm();

  expect(await screen.findByText('PAL-0189')).toBeTruthy();
  expect(screen.getByText(text('floor.send.alreadySaved'))).toBeTruthy();
  expect(screen.queryByText(text('floor.putaway.done'))).toBeNull();
  expect(postsTo(calls)).toHaveLength(2);
});

it('#1077 TC7 a unit still in the queue after its put-away was already saved starts again with clean steps', async () => {
  await readyToConfirm({ queues: [page([firstUnit])], posts: [networkFailure, alreadySaved] });
  await pressConfirm();
  await screen.findByText(text('floor.putaway.sendFailed'));

  await pressConfirm();

  expect(await screen.findByText(text('floor.send.alreadySaved'))).toBeTruthy();
  expect(screen.queryByText(scannedText('F-B07-03'))).toBeNull();
});

it('APP-FA07 TC5 a 400 shows the sentence of its first field, not the general text', async () => {
  const general = 'The request is not valid.';
  await readyToConfirm({
    queues: [page([firstUnit])],
    posts: [
      () =>
        Promise.resolve(
          answer(400, {
            code: 'WRITE-001',
            message: general,
            fields: [{ field: 'lines[0].toLocationId', message: REFUSAL }],
          }),
        ),
    ],
  });
  await pressConfirm();
  expect(await screen.findByText(REFUSAL)).toBeTruthy();
  expect(screen.queryByText(general)).toBeNull();
});

it('APP-FA07 TC5 a 401 says to sign in again', async () => {
  await readyToConfirm({
    queues: [page([firstUnit])],
    posts: [() => Promise.resolve(answer(401, {}))],
  });
  await pressConfirm();
  expect(await screen.findByText(text('floor.putaway.signedOut'))).toBeTruthy();
});

it('APP-FA07 TC5 a 403 says the person may not put stock away', async () => {
  await readyToConfirm({
    queues: [page([firstUnit])],
    posts: [() => Promise.resolve(answer(403, {}))],
  });
  await pressConfirm();
  expect(await screen.findByText(text('floor.putaway.forbidden'))).toBeTruthy();
});

it.each([
  ['a 500', () => Promise.resolve(answer(500, {}))],
  ['a reply that is not the put-away result', () => Promise.resolve(reply({ unexpected: true }))],
])(
  'APP-FA07 TC5 %s says the result is not known and keeps the id for a retry',
  async (_name, bad) => {
    const { calls } = await readyToConfirm({
      queues: [page([firstUnit])],
      posts: [bad, putAwayDone],
    });
    await pressConfirm();
    const words = await screen.findByText(text('floor.putaway.sendFailed'));
    expect(words).toBeTruthy();
    expect(text('floor.putaway.sendFailed')).not.toMatch(/did not reach/i);
    await pressConfirm();
    await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
    const [first, second] = postsTo(calls).map(bodyOf);
    expect(second?.['commandId']).toBe(first?.['commandId']);
  },
);

it('#420 TC7 a send that lost a deadlock keeps its commandId for the next press', async () => {
  const conflict = { code: 'write_conflict_retry', message: REFUSAL };
  const { calls } = await readyToConfirm({
    queues: [page([firstUnit])],
    posts: [() => Promise.resolve(answer(409, conflict)), putAwayDone],
  });
  await pressConfirm();
  await screen.findByText(text('floor.putaway.sendFailed'));
  await pressConfirm();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second?.['commandId']).toBe(first?.['commandId']);
});

it('APP-FA07 TC6 offline turns Confirm off with the network reason', async () => {
  const { calls, setConnection } = await readyToConfirm({ queues: [page([firstUnit])] });
  await setConnection('offline');
  expect(reasonOf('floor.off.needsNetwork')).toBeTruthy();
  await pressConfirm();
  expect(postsTo(calls)).toHaveLength(0);
});

it('APP-FA07 TC3 the bin sent is the bin shown: a scan answer still on its way when Confirm is pressed is dropped', async () => {
  const lateBin = held();
  const slowPost = held();
  const { calls } = await readyToConfirm({
    queues: [page([firstUnit])],
    posts: [slowPost.answer],
    scans: { [OTHER_BIN_PATH]: lateBin.answer },
  });
  await scanCode(OTHER_BIN_PATH);
  await pressConfirm();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  await act(async () =>
    lateBin.release(
      reply({
        scanned: OTHER_BIN_PATH,
        gs1Elements: null,
        references: [{ kind: 'location', locationId: OTHER_BIN_ID, path: OTHER_BIN_PATH }],
      }),
    ),
  );
  expect(bodyOf(postsTo(calls)[0])['lines']).toEqual([
    { handlingUnitId: FIRST_UNIT_ID, toLocationId: BIN_ID },
  ]);
  expect(screen.getByText(scannedText('F-B07-03'))).toBeTruthy();
  expect(screen.queryByText(scannedText('F-B07-04'))).toBeNull();
  await act(async () => slowPost.release(putAwayDone()));
});
