import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { gateCommandErrors, gateStopErrors, type GateStop } from '@loomtiq/contracts';
import { translate, type MessageKey, type MessageValues } from '@loomtiq/i18n';
import { DEVICE_DAY_TIMERS } from '../putaway/putaway-test-kit';
import {
  answer,
  bodyOf,
  networkFailure,
  postsTo,
  readsOf,
  reply,
} from '../testing/field-app-frame';
import {
  NOW,
  RECEIPT_ID,
  STOP_ID,
  gateServer,
  heldStop,
  renderHeldStop,
  renderPassList,
} from './gate-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

beforeEach(() => jest.useFakeTimers({ ...DEVICE_DAY_TIMERS, now: new Date(NOW) }));
afterEach(() => jest.useRealTimers());

const vehicle = { vehicle: 'TRK-4471' };
const button = (key: MessageKey, values?: MessageValues) =>
  screen.getByRole('button', { name: translate(key, values) });
const letIn = () => button('floor.gate.held.letIn', vehicle);
const turnAway = () => button('floor.gate.held.turnAway', vehicle);

const visitSaved = () =>
  reply({
    commandId: '0190a3c4-0000-7000-8000-000000000001',
    gateVisitId: '0190a3c4-0000-7000-8000-000000000601',
    status: 'on_site',
    gateInAt: NOW,
    gateOutAt: null,
  });
const turnedAway = () =>
  reply({
    commandId: '0190a3c4-0000-7000-8000-000000000001',
    gateStopId: STOP_ID,
    status: 'turned_away',
    stoppedAt: NOW,
    decidedAt: NOW,
  });

async function openedStop(server: Parameters<typeof gateServer>[0] = {}) {
  const calls = gateServer({ stops: [heldStop()], ...server });
  const view = await renderHeldStop();
  await screen.findByText('No transport document');
  return { calls, ...view };
}

const otherStop: GateStop = heldStop({
  id: '0190a3c4-0000-7000-8000-000000000502',
  vehicleRef: 'TRK-9001',
  expectedReceipts: [],
  reasonCode: 'not_expected',
  heldSeconds: 720,
});

it('#2039 TC1 #2039 TC2 #2039 TC10 lists the held vehicles in the order of the server, each named with its time', async () => {
  gateServer({ stops: [otherStop, heldStop()] });
  const { opened } = await renderPassList();
  await fireEvent.press(await screen.findByText('Held 2'));
  const rows = await screen.findAllByRole('button', { name: /· held/ });
  expect(rows.map((row) => row.props.accessibilityLabel)).toEqual([
    'TRK-9001 · held 12 min',
    'TRK-4471 · held 1 h 10 min',
  ]);
  expect(await screen.findByText('Papers missing')).toBeTruthy();
  await fireEvent.press(screen.getByText('TRK-4471 · held 1 h 10 min'));
  expect(opened).toEqual([{ name: 'heldStop', gateStopId: STOP_ID, vehicle: 'TRK-4471' }]);
});

it('#2039 TC3 lets the vehicle in with a gate-in that names the stop, and goes back to the list', async () => {
  const { calls, wentBackTo } = await openedStop({ posts: [visitSaved] });
  await waitFor(() => expect(letIn()).toBeEnabled());
  await fireEvent.press(letIn());
  const saved = { messageKey: 'floor.gate.held.wasLetIn', vehicle: 'TRK-4471' } as const;
  await waitFor(() => expect(wentBackTo).toEqual([{ name: 'gatePasses', saved }]));
  expect(postsTo(calls)[0]?.url).toMatch(/\/v1\/gate\/visits$/);
  expect(bodyOf(postsTo(calls)[0])).toMatchObject({
    gateStopId: STOP_ID,
    vehicleRef: 'TRK-4471',
    driverName: 'Rahul',
    expectedReceiptIds: [RECEIPT_ID],
  });
});

it('#2039 TC4 turns the held vehicle away with a reason', async () => {
  const { calls, wentBackTo } = await openedStop({ posts: [turnedAway] });
  await waitFor(() => expect(turnAway()).toBeEnabled());
  await fireEvent.press(turnAway());
  await fireEvent.press(screen.getByRole('button', { name: 'Not expected' }));
  await waitFor(() => expect(button('floor.gate.stop.send')).toBeEnabled());
  await fireEvent.press(button('floor.gate.stop.send'));
  await waitFor(() => expect(wentBackTo).toHaveLength(1));
  expect(postsTo(calls)[0]?.url).toContain(`/v1/gate/stops/${STOP_ID}/turn-away`);
  expect(bodyOf(postsTo(calls)[0])).toEqual({
    commandId: expect.any(String),
    businessDate: '2026-12-21',
    gateStopId: STOP_ID,
    reasonCode: 'not_expected',
  });
});

it('#2039 TC5 says that somebody else decided meanwhile, and goes back to a list that is read again', async () => {
  const stops = [heldStop()];
  const { code, message } = gateStopErrors.gateStopNotHeld;
  const decision = {
    decidedBy: heldStop().stoppedBy,
    decidedAt: NOW,
    reasonCode: null,
    note: null,
  };
  const { calls, wentBackTo } = await openedStop({
    stops,
    posts: [
      () => {
        stops[0] = heldStop({ status: 'let_in', decision });
        return answer(409, { code, message });
      },
    ],
  });
  await waitFor(() => expect(letIn()).toBeEnabled());
  await fireEvent.press(letIn());
  await screen.findByRole('button', { name: translate('floor.gate.held.toList') });
  expect(screen.getByText(translate('floor.gate.held.decided'))).toBeTruthy();
  expect(readsOf(calls, `/gate/stops/${STOP_ID}`)).toHaveLength(2);
  await fireEvent.press(button('floor.gate.held.toList'));
  expect(wentBackTo).toEqual([{ name: 'gatePasses' }]);
});

it('#2039 TC6 a guard who may not decide only reads the stop', async () => {
  const { calls } = await openedStop({ stopActions: ['view', 'save'] });
  await waitFor(() => expect(readsOf(calls, '/auth/menu')).toHaveLength(1));
  expect(await screen.findByText('Papers missing')).toBeTruthy();
  expect(screen.queryByText(translate('floor.gate.held.letIn', vehicle))).toBeNull();
  expect(screen.queryByText(translate('floor.gate.held.turnAway', vehicle))).toBeNull();
});

it('#2039 TC7 sends a let-in with no answer again as it was', async () => {
  const { calls, wentBackTo } = await openedStop({ posts: [networkFailure, visitSaved] });
  await waitFor(() => expect(letIn()).toBeEnabled());
  await fireEvent.press(letIn());
  expect(await screen.findByText(translate('floor.receive.action.unknown'))).toBeTruthy();
  expect(turnAway()).toBeDisabled();
  await fireEvent.press(letIn());
  await waitFor(() => expect(wentBackTo).toHaveLength(1));
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second).toEqual(first);
});

it('#2039 TC8 a person who may not see held vehicles has no such tab', async () => {
  const calls = gateServer({ stops: [heldStop()], stopActions: [] });
  await renderPassList();
  await screen.findByText('Inbound 1');
  await waitFor(() => expect(readsOf(calls, '/auth/menu')).toHaveLength(1));
  expect(screen.queryByText(/^Held/)).toBeNull();
  expect(readsOf(calls, '/gate/stops?')).toHaveLength(0);
});

it('#2039 TC9 a stop with no expected receipt is let in on the web', async () => {
  const { calls } = await openedStop({ stops: [heldStop({ expectedReceipts: [] })] });
  const off = await screen.findByRole('button', {
    name: translate('floor.gate.held.letIn', vehicle),
  });
  expect(off).toBeDisabled();
  expect(off.props.accessibilityHint).toBe(translate('floor.gate.held.letInOnWeb'));
  await fireEvent.press(off);
  expect(postsTo(calls)).toHaveLength(0);
});

const noSuch = ({ code, message }: { code: string; message: string }) => ({
  posts: [() => answer(404, { code, message })],
});

it('#2039 TC5 a vehicle of another branch cannot be let in, and nothing stays locked', async () => {
  await openedStop(noSuch(gateCommandErrors.expectedReceiptNotFound));
  await waitFor(() => expect(letIn()).toBeEnabled());
  await fireEvent.press(letIn());
  expect(await screen.findByText(translate('floor.gate.check.otherBranch'))).toBeTruthy();
  expect(turnAway()).toBeEnabled();
});

it('#2039 TC5 a vehicle of another branch cannot be turned away, and nothing stays locked', async () => {
  await openedStop(noSuch(gateStopErrors.gateStopNotFound));
  await waitFor(() => expect(turnAway()).toBeEnabled());
  await fireEvent.press(turnAway());
  await fireEvent.press(screen.getByRole('button', { name: 'Not expected' }));
  await waitFor(() => expect(button('floor.gate.stop.send')).toBeEnabled());
  await fireEvent.press(button('floor.gate.stop.send'));
  expect(await screen.findByText(translate('floor.gate.held.otherBranch'))).toBeTruthy();
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.back')));
  expect(turnAway()).toBeEnabled();
});

it('#2039 TC6 rights that could not be read turn both actions off and say so', async () => {
  await openedStop({ menu: () => answer(500, {}) });
  await screen.findByRole('button', { name: translate('floor.receive.tryAgain') });
  expect(letIn()).toBeDisabled();
  expect(turnAway()).toBeDisabled();
});

it('#2039 TC8 rights that could not be read do not hide the tab', async () => {
  gateServer({ menu: () => answer(500, {}) });
  await renderPassList();
  await fireEvent.press(await screen.findByText('Held —'));
  expect(await screen.findByText(translate('floor.gate.held.failed'))).toBeTruthy();
});
