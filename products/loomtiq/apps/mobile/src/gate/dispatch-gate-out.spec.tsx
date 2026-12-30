import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { dispatchErrors, type GatePassRegisterRow } from '@loomtiq/contracts';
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
  DISPATCH_ID,
  NOW,
  gateServer,
  outboundRoute,
  outboundRow,
  renderPass,
} from './gate-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

beforeEach(() => jest.useFakeTimers({ ...DEVICE_DAY_TIMERS, now: new Date(NOW) }));
afterEach(() => jest.useRealTimers());

const shipped = () =>
  reply({
    commandId: '0190a3c4-0000-7000-8000-000000000001',
    dispatchId: DISPATCH_ID,
    shipMovementIds: ['0190a3c4-0000-7000-8000-000000000401'],
    shippedAt: NOW,
  });
const press = (key: MessageKey) => fireEvent.press(screen.getByText(translate(key)));

/** The pass of a ready dispatch, on a server that knows whether it left. */
async function openedDispatch(posts: (() => Promise<Response>)[]) {
  const rows: GatePassRegisterRow[] = [outboundRow()];
  const calls = gateServer({ rows, posts });
  const { leave } = await renderPass(outboundRoute);
  await screen.findByText(translate('floor.gate.out.confirm'));
  await screen.findByText('44');
  return {
    calls,
    leave,
    dispatchLeft: () => {
      rows[0] = outboundRow({ state: 'left', gateOutAt: NOW });
    },
  };
}

it('#1851 TC1 ships a dispatch once, and the pass says that it left', async () => {
  const slow = held();
  const { calls, dispatchLeft } = await openedDispatch([slow.answer]);
  await press('floor.gate.out.confirm');
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  await press('floor.gate.out.confirm');
  dispatchLeft();
  await act(async () => slow.release(shipped()));
  expect(await screen.findByText('Left 11:12')).toBeTruthy();
  expect(screen.queryByText(translate('floor.gate.out.confirm'))).toBeNull();
  expect(postsTo(calls)).toHaveLength(1);
  expect(postsTo(calls)[0]?.url).toContain('/v1/shipping/dispatches/gate-out');
  expect(bodyOf(postsTo(calls)[0])).toEqual({
    commandId: expect.stringMatching(COMMAND_ID_V7),
    businessDate: '2026-12-21',
    dispatchId: DISPATCH_ID,
  });
});

it('#1851 TC1 a gate-out that was saved stays said, without its button, when the pass cannot be read again', async () => {
  let isDown = false;
  const calls = gateServer({
    posts: [shipped],
    register: () =>
      isDown ? answer(500, {}) : reply({ rows: [outboundRow()], nextPageToken: null }),
  });
  await renderPass(outboundRoute);
  await screen.findByText(translate('floor.gate.out.confirm'));
  await screen.findByText('44');
  isDown = true;
  await press('floor.gate.out.confirm');
  expect(await screen.findByText(translate('floor.gate.out.recorded'))).toBeTruthy();
  expect(screen.queryByText(translate('floor.gate.out.confirm'))).toBeNull();
  expect(postsTo(calls)).toHaveLength(1);
});

it('#1851 TC2 names the refused unit, and the next confirm is a new command', async () => {
  const { code, message } = dispatchErrors.dispatchUnitChanged;
  const named = `${message} (DS-0019: unit R-0054)`;
  const refused = () =>
    answer(409, { code, message, fields: [{ field: 'dispatchId', message: named }] });
  const { calls } = await openedDispatch([refused, shipped]);
  await press('floor.gate.out.confirm');
  expect(await screen.findByText(named)).toBeTruthy();
  await press('floor.gate.out.confirm');
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second?.['commandId']).not.toBe(first?.['commandId']);
});

it('#1851 TC3 posts a repeated gate-out once: the lost one goes again as it was, also after leaving', async () => {
  const { calls, leave } = await openedDispatch([networkFailure, networkFailure, shipped]);
  await press('floor.gate.out.confirm');
  expect(await screen.findByText(translate('floor.receive.action.unknown'))).toBeTruthy();
  await press('floor.gate.out.confirm');
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  await leave();
  await renderPass(outboundRoute);
  await screen.findByText(translate('floor.gate.out.confirm'));
  await press('floor.gate.out.confirm');
  await waitFor(() => expect(postsTo(calls)).toHaveLength(3));
  const [first, second, third] = postsTo(calls).map(bodyOf);
  expect(second).toEqual(first);
  expect(third).toEqual(first);
});

it('#1851 TC2 a person who may not record a gate-out is told so', async () => {
  await openedDispatch([() => answer(403, {})]);
  await press('floor.gate.out.confirm');
  expect(await screen.findByText(translate('floor.gate.out.forbidden'))).toBeTruthy();
});

it('#1851 TC1 a cancelled pass offers no gate-out', async () => {
  gateServer({ rows: [outboundRow({ state: 'cancelled' })] });
  await renderPass(outboundRoute);
  expect(await screen.findByText(translate('floor.gate.tag.cancelled'))).toBeTruthy();
  expect(screen.queryByText(translate('floor.gate.out.confirm'))).toBeNull();
});

it('#1851 TC3 a gate-out that was saved although its answer was lost asks for no second press', async () => {
  const { calls, leave, dispatchLeft } = await openedDispatch([networkFailure]);
  await press('floor.gate.out.confirm');
  await screen.findByText(translate('floor.receive.action.unknown'));
  dispatchLeft();
  await leave();
  await renderPass(outboundRoute);
  expect(await screen.findByText('Left 11:12')).toBeTruthy();
  expect(screen.queryByText(translate('floor.receive.action.unknown'))).toBeNull();
  expect(postsTo(calls)).toHaveLength(1);
});
