import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { scanRefused } from '@loomtiq/mobile-ui';
import { DEVICE_DAY_TIMERS } from '../putaway/putaway-test-kit';
import { answer, networkFailure, readsOf, reply, scanCode } from '../testing/field-app-frame';
import {
  INBOUND_CODE,
  NOW,
  OUTBOUND_CODE,
  gateServer,
  inboundRoute,
  outboundRoute,
  outboundRow,
  passRow,
  renderPassList,
} from './gate-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));
jest.mock('@loomtiq/mobile-ui', () => {
  const kit = jest.requireActual<typeof import('@loomtiq/mobile-ui')>('@loomtiq/mobile-ui');
  return { ...kit, scanRefused: jest.fn() };
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ ...DEVICE_DAY_TIMERS, now: new Date(NOW) });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const onSite = (number: string, gateInAt: string) =>
  passRow({
    gatePassId: `0190a3c4-0000-7000-8000-00000000${number.slice(-4)}`,
    number,
    state: 'on_site',
    gateInAt,
  });
const leftAt = (number: string, gateOutAt: string) =>
  passRow({
    gatePassId: `0190a3c4-0000-7000-8000-00000000${number.slice(-4)}`,
    number,
    state: 'left',
    gateInAt: '2026-12-20T09:30:00.000Z',
    gateOutAt,
  });

const pressTab = (name: RegExp) => fireEvent.press(screen.getByRole('tab', { name }));

it('#1849 TC1 lists passes by tab, each with its count', async () => {
  gateServer({
    rows: [
      passRow(),
      onSite('GP-0002', '2026-12-21T05:30:00.000Z'),
      outboundRow(),
      outboundRow({
        gatePassId: '0190a3c4-0000-7000-8000-000000000203',
        number: 'GPO-0002',
        state: 'cancelled',
      }),
      // 00:10 and, the day before, 23:50 at the branch.
      leftAt('GP-0003', '2026-12-20T18:40:00.000Z'),
      leftAt('GP-0004', '2026-12-20T18:20:00.000Z'),
    ],
  });
  await renderPassList();
  expect(await screen.findByRole('tab', { name: 'Inbound 2', selected: true })).toBeTruthy();
  expect(screen.getByRole('tab', { name: 'Outbound 1' })).toBeTruthy();
  await waitFor(() => expect(screen.getByRole('tab', { name: 'Done today 1' })).toBeTruthy());
  expect(screen.getAllByText(/^GP-/).map((row) => row.props.children)).toEqual([
    'GP-0002',
    'GP-0001',
  ]);
  await pressTab(/Outbound/);
  expect(screen.getByText('GPO-0001')).toBeTruthy();
  expect(screen.queryByText('GPO-0002')).toBeNull();
  await pressTab(/Done today/);
  expect(screen.getByText('GP-0003')).toBeTruthy();
  expect(screen.getByText('Left 00:10')).toBeTruthy();
  expect(screen.queryByText('GP-0004')).toBeNull();
});

it('#1849 TC1 says that older passes are not listed when the branch has more', async () => {
  gateServer({ register: () => reply({ rows: [passRow()], nextPageToken: 'bmV4dA' }) });
  await renderPassList();
  expect(await screen.findByRole('tab', { name: 'Inbound 1+' })).toBeTruthy();
  expect(screen.getByText(translate('floor.gate.list.older'))).toBeTruthy();
});

it('#1849 TC2 shows how long a vehicle waits, the longest waiting first', async () => {
  gateServer({
    rows: [
      onSite('GP-0002', '2026-12-21T05:30:00.000Z'),
      onSite('GP-0003', '2026-12-21T04:37:00.000Z'),
    ],
  });
  await renderPassList();
  expect(await screen.findByText('At gate · 12 min')).toBeTruthy();
  expect(screen.getByText('At gate · 1 h 5 min')).toBeTruthy();
  expect(screen.getAllByText(/^GP-/)[0]?.props.children).toBe('GP-0003');
});

it('#1849 TC3 opens the pass that is pressed', async () => {
  gateServer();
  const { opened } = await renderPassList();
  await fireEvent.press(await screen.findByRole('button', { name: 'GP-0001' }));
  expect(opened).toEqual([inboundRoute]);
});

it.each([
  ['the QR of an inbound pass, in capitals', INBOUND_CODE.toUpperCase(), inboundRoute],
  ['the QR of an outbound pass', OUTBOUND_CODE, outboundRoute],
  ['a pass number', 'gp-0001', inboundRoute],
  ['a vehicle number', 'TRK-6610', outboundRoute],
])('#1849 TC3 opens a scanned pass from %s', async (_name, code, route) => {
  gateServer();
  const { opened } = await renderPassList();
  await scanCode(code);
  await waitFor(() => expect(opened).toEqual([route]));
  expect(scanRefused).not.toHaveBeenCalled();
});

it('#1849 TC3 offers the passes of a vehicle that has two, and not one that left', async () => {
  const second = passRow({
    gatePassId: '0190a3c4-0000-7000-8000-000000000204',
    number: 'GP-0002',
    document: { id: '0190a3c4-0000-7000-8000-000000000110', number: 'ER-0002' },
  });
  gateServer({ rows: [passRow(), second, leftAt('GP-0003', '2026-12-20T18:40:00.000Z')] });
  const { opened } = await renderPassList();
  await scanCode('TRK-4471');
  expect(await screen.findByText(translate('floor.gate.list.severalMatches'))).toBeTruthy();
  expect(opened).toEqual([]);
  // Once in the inbound tab and once in the card of the scan.
  expect(screen.getAllByRole('button', { name: 'GP-0002' })).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'GP-0003' })).toBeNull();
});

it.each([
  ['nothing', () => reply({ rows: [], nextPageToken: null }), 'No gate pass matches NOPE'],
  ['a refusal of rights', () => answer(403, {}), translate('floor.gate.list.scanForbidden')],
  ['no network', networkFailure, translate('floor.off.needsNetwork')],
])('#1849 TC3 refuses a scan that finds %s, in words', async (_name, register, words) => {
  gateServer({ register });
  const { opened } = await renderPassList();
  await scanCode('NOPE');
  await waitFor(() => expect(scanRefused).toHaveBeenCalledTimes(1));
  expect(screen.getAllByText(words).length).toBeGreaterThan(0);
  expect(opened).toEqual([]);
});

it('#1849 TC3 refuses the QR of a dispatch pass that the server does not know', async () => {
  gateServer({ isDispatchUnknown: true });
  const { opened } = await renderPassList();
  await scanCode(OUTBOUND_CODE);
  expect(await screen.findByText(`No gate pass matches ${OUTBOUND_CODE}`)).toBeTruthy();
  expect(opened).toEqual([]);
});

it('#1849 TC1 says why the list is empty when it cannot be read, and reads it again', async () => {
  let isRefused = true;
  const calls = gateServer({
    register: () =>
      isRefused ? answer(403, {}) : reply({ rows: [passRow()], nextPageToken: null }),
  });
  await renderPassList();
  expect(await screen.findByText(translate('floor.gate.list.forbidden'))).toBeTruthy();
  isRefused = false;
  await fireEvent.press(screen.getByText(translate('floor.receive.refresh')));
  expect(await screen.findByText('GP-0001')).toBeTruthy();
  expect(readsOf(calls, '/gate/pass-register')).toHaveLength(2);
});
