import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { gateStopErrors } from '@loomtiq/contracts';
import { translate, type MessageKey } from '@loomtiq/i18n';
import { DEVICE_DAY_TIMERS } from '../putaway/putaway-test-kit';
import {
  COMMAND_ID_V7,
  answer,
  bodyOf,
  held,
  networkFailure,
  postsTo,
  reply,
} from '../testing/field-app-frame';
import {
  NOW,
  REASONS,
  RECEIPT_ID,
  gateServer,
  inboundRoute,
  renderPass,
  renderPassList,
} from './gate-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

beforeEach(() => jest.useFakeTimers({ ...DEVICE_DAY_TIMERS, now: new Date(NOW) }));
afterEach(() => jest.useRealTimers());

const HOLD = 'floor.gate.check.hold';
const REJECT = 'floor.gate.check.reject';
const SEND = 'floor.gate.stop.send';

const stopped = (status: 'held' | 'turned_away') => () =>
  reply({
    commandId: '0190a3c4-0000-7000-8000-000000000001',
    gateStopId: '0190a3c4-0000-7000-8000-000000000501',
    status,
    stoppedAt: NOW,
    decidedAt: status === 'held' ? null : NOW,
  });

const button = (key: MessageKey) => screen.getByRole('button', { name: translate(key) });
const press = (key: MessageKey) => fireEvent.press(button(key));

/** The buttons are live once the rights and the reasons were read. */
async function openedPass(server: Parameters<typeof gateServer>[0] = {}) {
  const calls = gateServer(server);
  const view = await renderPass(inboundRoute);
  await screen.findByRole('button', { name: translate(HOLD) });
  return { calls, ...view };
}

/** Opens the sheet, once it may be opened, and chooses a reason. */
async function openSheet(key: typeof HOLD | typeof REJECT, reasonCode: string) {
  await waitFor(() => expect(button(key)).toBeEnabled());
  await press(key);
  const reason = REASONS.find(({ code }) => code === reasonCode);
  await fireEvent.press(screen.getByRole('button', { name: reason?.label }));
  await waitFor(() => expect(button(SEND)).toBeEnabled());
}

it('#2038 TC1 #2038 TC7 holds the vehicle of the pass with a reason and no photo, and the list says so', async () => {
  const { calls, wentBackTo } = await openedPass({ posts: [stopped('held')] });
  await openSheet(HOLD, 'papers_missing');
  await press(SEND);
  const saved = { messageKey: 'floor.gate.stop.held', vehicle: 'TRK-4471' } as const;
  await waitFor(() => expect(wentBackTo).toEqual([{ name: 'gatePasses', saved }]));
  expect(postsTo(calls)).toHaveLength(1);
  expect(postsTo(calls)[0]?.url).toMatch(/\/v1\/gate\/stops$/);
  expect(bodyOf(postsTo(calls)[0])).toEqual({
    commandId: expect.stringMatching(COMMAND_ID_V7),
    businessDate: '2026-12-21',
    vehicleRef: 'TRK-4471',
    driverName: 'Rahul',
    expectedReceiptIds: [RECEIPT_ID],
    reasonCode: 'papers_missing',
    photoFileIds: [],
  });
});

it('#2038 TC1 the pass list says which vehicle was held', async () => {
  gateServer();
  await renderPassList('online', {
    name: 'gatePasses',
    saved: { messageKey: 'floor.gate.stop.held', vehicle: 'TRK-4471' },
  });
  expect(await screen.findByText('TRK-4471 is held at the gate')).toBeTruthy();
});

it('#2038 TC2 asks for the note a reason needs, and sends nothing until it is there', async () => {
  const { calls } = await openedPass({ posts: [stopped('held')] });
  await openSheet(HOLD, 'other');
  await press(SEND);
  expect(await screen.findByText(translate('floor.gate.stop.noteNeeded'))).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(0);
  await fireEvent.changeText(
    screen.getByLabelText(translate('floor.gate.stop.note')),
    ' Wrong gate ',
  );
  await press(SEND);
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])).toMatchObject({ reasonCode: 'other', note: 'Wrong gate' });
});

it('#2038 TC3 turns the vehicle away at once', async () => {
  const { calls, wentBackTo } = await openedPass({ posts: [stopped('turned_away')] });
  await openSheet(REJECT, 'not_expected');
  await press(SEND);
  await waitFor(() => expect(wentBackTo).toHaveLength(1));
  expect(postsTo(calls)[0]?.url).toMatch(/\/v1\/gate\/stops\/turn-away$/);
  expect(bodyOf(postsTo(calls)[0])).toMatchObject({
    vehicleRef: 'TRK-4471',
    reasonCode: 'not_expected',
  });
});

it.each([
  [['view', 'save'], HOLD, REJECT],
  [['view', 'edit'], REJECT, HOLD],
] as const)(
  '#2038 TC4 a guard with %p sees only that button',
  async (stopActions, shown, hidden) => {
    gateServer({ stopActions });
    await renderPass(inboundRoute);
    expect(await screen.findByRole('button', { name: translate(shown) })).toBeTruthy();
    expect(screen.queryByRole('button', { name: translate(hidden) })).toBeNull();
  },
);

it('#2038 TC5 #2038 TC10 says in words that the delivery is already held', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  const { code, message } = gateStopErrors.expectedReceiptHeld;
  await openedPass({ posts: [() => answer(409, { code, message })] });
  await openSheet(HOLD, 'papers_missing');
  await press(SEND);
  expect(await screen.findByText('This delivery is already held')).toBeTruthy();
  expect(announce).toHaveBeenLastCalledWith('This delivery is already held');
});

it('#2038 TC6 sends a hold with no answer again as it was, also after leaving the pass', async () => {
  const { calls, leave } = await openedPass({
    posts: [networkFailure, networkFailure, stopped('held')],
  });
  await openSheet(HOLD, 'papers_missing');
  await press(SEND);
  expect(await screen.findByText(translate('floor.receive.action.unknown'))).toBeTruthy();
  expect(screen.queryByText(translate('floor.gate.stop.chooseReason'))).toBeNull();
  await press(SEND);
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  await leave();
  const { wentBackTo } = await renderPass(inboundRoute);
  await screen.findByText('Papers missing');
  await press(SEND);
  await waitFor(() => expect(wentBackTo).toHaveLength(1));
  const [first, second, third] = postsTo(calls).map(bodyOf);
  expect(second).toEqual(first);
  expect(third).toEqual(first);
});

it('#2038 TC6 a hold sent again after leaving can get another reason when it is refused', async () => {
  const { code, message } = gateStopErrors.stopReasonUnknown;
  const { leave } = await openedPass({
    posts: [networkFailure, () => answer(400, { code, message })],
  });
  await openSheet(HOLD, 'papers_missing');
  await press(SEND);
  await screen.findByText(translate('floor.receive.action.unknown'));
  await leave();
  await renderPass(inboundRoute);
  await screen.findByText('Papers missing');
  await press(SEND);
  expect(await screen.findByText(message)).toBeTruthy();
  expect(await screen.findByRole('button', { name: 'Not expected' })).toBeTruthy();
});

it('#2038 TC1 an answer that comes after the guard left takes them nowhere', async () => {
  const slow = held();
  const { leave, wentBackTo } = await openedPass({ posts: [slow.answer] });
  await openSheet(HOLD, 'papers_missing');
  await press(SEND);
  await leave();
  await act(async () => slow.release(stopped('held')()));
  expect(wentBackTo).toEqual([]);
});

it.each([
  ['the reasons', 'reasons', 'floor.gate.stop.off.failed'],
  ['the rights', 'menu', 'floor.gate.stop.off.rights'],
] as const)(
  '#2038 TC8 says when %s could not be read, and reads them again',
  async (_, part, off) => {
    let isDown = true;
    const server: Parameters<typeof gateServer>[0] = {};
    gateServer(server);
    const working = globalThis.fetch;
    globalThis.fetch = (input, init) =>
      isDown && String(input).includes(part) ? answer(500, {}) : working(input, init);
    await renderPass(inboundRoute);
    await screen.findByRole('button', { name: translate('floor.receive.tryAgain') });
    const reason = translate(off);
    expect(button(HOLD)).toBeDisabled();
    expect(button(REJECT)).toBeDisabled();
    expect(screen.getAllByText(reason, { includeHiddenElements: true })).toHaveLength(2);
    isDown = false;
    await press('floor.receive.tryAgain');
    await waitFor(() => expect(button(HOLD)).toBeEnabled());
  },
);

it('#2038 TC8 a person who may not see the reasons is told so, with nothing to try again', async () => {
  gateServer({ reasons: () => answer(403, {}) });
  await renderPass(inboundRoute);
  const reason = translate('floor.gate.stop.off.forbidden');
  expect(await screen.findAllByText(reason, { includeHiddenElements: true })).toHaveLength(2);
  expect(screen.queryByText(translate('floor.receive.tryAgain'))).toBeNull();
});

it('#2038 TC10 the note and the button of the sheet have names, and Back closes it', async () => {
  await openedPass();
  await openSheet(HOLD, 'papers_missing');
  expect(screen.getByLabelText(translate('floor.gate.stop.note'))).toBeTruthy();
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.back')));
  expect(await screen.findByRole('button', { name: translate(REJECT) })).toBeTruthy();
});
