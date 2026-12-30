import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { gateCommandErrors, type GatePassRegisterRow } from '@loomtiq/contracts';
import { translate, type MessageKey } from '@loomtiq/i18n';
import { scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import { DEVICE_DAY_TIMERS } from '../putaway/putaway-test-kit';
import {
  COMMAND_ID_V7,
  answer,
  bodyOf,
  networkFailure,
  postsTo,
  reply,
  scanCode,
} from '../testing/field-app-frame';
import {
  INBOUND_CODE,
  NOW,
  RECEIPT_ID,
  gateServer,
  inboundRoute,
  passRow,
  renderPass,
} from './gate-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));
jest.mock('@loomtiq/mobile-ui', () => {
  const kit = jest.requireActual<typeof import('@loomtiq/mobile-ui')>('@loomtiq/mobile-ui');
  return { ...kit, scanAccepted: jest.fn(), scanRefused: jest.fn() };
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ ...DEVICE_DAY_TIMERS, now: new Date(NOW) });
});
afterEach(() => jest.useRealTimers());

const GATE_IN_AT = '2026-12-21T05:42:00.000Z';
const recorded = () =>
  reply({
    commandId: '0190a3c4-0000-7000-8000-000000000001',
    gateVisitId: '0190a3c4-0000-7000-8000-000000000301',
    gateInAt: GATE_IN_AT,
    gateOutAt: null,
  });
const press = (key: MessageKey) => fireEvent.press(screen.getByText(translate(key)));
const gateInButton = () => screen.findByText(translate('floor.gate.check.gateIn'));

/** The pass with the checks ready, on a server that knows whether its vehicle is on site. */
async function openedPass(posts: (() => Promise<Response>)[], pass = passRow()) {
  const rows: GatePassRegisterRow[] = [pass];
  const calls = gateServer({ rows, posts });
  await renderPass(inboundRoute);
  await gateInButton();
  await screen.findByText('120');
  return {
    calls,
    vehicleCameIn: () => {
      rows[0] = { ...pass, state: 'on_site', gateInAt: GATE_IN_AT };
    },
  };
}

it('#1850 TC1 records a gate-in with its checks and the seal that was scanned', async () => {
  const { calls, vehicleCameIn } = await openedPass([recorded]);
  await scanCode('sl-220931');
  expect(scanAccepted).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Seal sl-220931 matches the pass')).toBeTruthy();
  await press('floor.gate.check.key.seal_intact');
  await press('floor.gate.check.key.documents_present');
  vehicleCameIn();
  await press('floor.gate.check.gateIn');
  expect(await screen.findByText('At gate · 0 min')).toBeTruthy();
  const [sent] = postsTo(calls);
  expect(sent?.url).toContain('/v1/gate/visits');
  expect(bodyOf(sent)).toMatchObject({
    commandId: expect.stringMatching(COMMAND_ID_V7),
    businessDate: '2026-12-21',
    vehicleRef: 'TRK-4471',
    driverName: 'Rahul',
    expectedReceiptIds: [RECEIPT_ID],
    details: {
      sealRef: 'sl-220931',
      checks: [
        { key: 'seal_intact', passed: true },
        { key: 'documents_present', passed: true },
        { key: 'vehicle_clean', passed: false },
        { key: 'driver_ready', passed: false },
      ],
    },
  });
  expect(screen.queryByText(translate('floor.gate.check.key.seal_intact'))).toBeNull();
});

it('#1850 TC1 sends no answer to checks that nobody touched', async () => {
  const { calls } = await openedPass([recorded]);
  await press('floor.gate.check.gateIn');
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['details']).toMatchObject({ sealRef: null, checks: [] });
});

it('#1850 TC2 shows a seal that differs beside the one on the pass, and its check cannot be ticked', async () => {
  const { calls } = await openedPass([recorded]);
  await press('floor.gate.check.key.seal_intact');
  await scanCode('SL-9');
  expect(screen.getByText('Seal SL-9 on the vehicle, SL-220931 on the pass')).toBeTruthy();
  expect(scanRefused).toHaveBeenCalledTimes(1);
  const check = screen.getByRole('checkbox', {
    name: translate('floor.gate.check.key.seal_intact'),
  });
  expect(check.props.accessibilityState).toEqual({ checked: false, disabled: true });
  await press('floor.gate.check.gateIn');
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['details']).toMatchObject({
    sealRef: 'SL-9',
    checks: expect.arrayContaining([{ key: 'seal_intact', passed: false }]),
  });
});

it.each([
  ['the QR of a pass', INBOUND_CODE],
  ['a text longer than a seal number', 'X'.repeat(41)],
])('#1850 TC2 does not take %s for a seal', async (_name, code) => {
  await openedPass([]);
  await scanCode(code);
  expect(screen.getByText(translate('floor.gate.check.notASeal'))).toBeTruthy();
  expect(scanRefused).toHaveBeenCalledTimes(1);
});

it('#1850 TC3 refuses a second gate-in in words, and shows the vehicle that is on site', async () => {
  const { expectedReceiptOnSite } = gateCommandErrors;
  const { vehicleCameIn } = await openedPass([() => answer(409, expectedReceiptOnSite)]);
  vehicleCameIn();
  await press('floor.gate.check.gateIn');
  expect(await screen.findByText(expectedReceiptOnSite.message)).toBeTruthy();
  expect(await screen.findByText('At gate · 0 min')).toBeTruthy();
});

it('#1850 TC4 records a repeated gate-in once: the lost one goes again as it was', async () => {
  const { calls } = await openedPass([networkFailure, recorded]);
  await press('floor.gate.check.key.vehicle_clean');
  await press('floor.gate.check.gateIn');
  expect(await screen.findByText(translate('floor.receive.action.unknown'))).toBeTruthy();
  // Nothing may change under a gate-in whose answer is not known.
  await press('floor.gate.check.key.driver_ready');
  await press('floor.gate.check.gateIn');
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second).toEqual(first);
});

it('#1850 TC4 a guard who leaves and comes back sends the same gate-in again', async () => {
  const calls = gateServer({ posts: [networkFailure, recorded] });
  const { leave } = await renderPass(inboundRoute);
  await gateInButton();
  await screen.findByText('120');
  await press('floor.gate.check.gateIn');
  await screen.findByText(translate('floor.receive.action.unknown'));
  await leave();
  await renderPass(inboundRoute);
  await gateInButton();
  expect(screen.getByText(translate('floor.receive.action.unknown'))).toBeTruthy();
  await press('floor.gate.check.gateIn');
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second).toEqual(first);
});

it('#1850 TC3 a person who may not record a gate-in is told so', async () => {
  await openedPass([() => answer(403, {})]);
  await press('floor.gate.check.gateIn');
  expect(await screen.findByText(translate('floor.gate.check.forbidden'))).toBeTruthy();
});

it('#1850 TC5 says what waits: hold, reject, the plate photo, RFID and the weighbridge', async () => {
  await openedPass([]);
  const offReasonOf = (key: MessageKey, role: 'button' | 'checkbox') =>
    screen.getByRole(role, { name: translate(key), disabled: true }).props.accessibilityHint;
  const notBuilt = translate('floor.off.notBuilt');
  const noHardware = translate('floor.off.noHardware');
  expect(offReasonOf('floor.gate.check.hold', 'button')).toBe(notBuilt);
  expect(offReasonOf('floor.gate.check.reject', 'button')).toBe(notBuilt);
  expect(offReasonOf('floor.gate.check.platePhoto', 'checkbox')).toBe(notBuilt);
  expect(offReasonOf('floor.gate.check.rfid', 'checkbox')).toBe(noHardware);
  expect(offReasonOf('floor.gate.check.weighbridge', 'checkbox')).toBe(noHardware);
});
