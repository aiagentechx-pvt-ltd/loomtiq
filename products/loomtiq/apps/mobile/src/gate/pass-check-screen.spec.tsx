import { fireEvent, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { DEVICE_DAY_TIMERS } from '../putaway/putaway-test-kit';
import { answer } from '../testing/field-app-frame';
import { NOW, gateServer, inboundRoute, outboundRoute, passRow, renderPass } from './gate-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

beforeEach(() => jest.useFakeTimers({ ...DEVICE_DAY_TIMERS, now: new Date(NOW) }));
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const openTab = (name: string) => fireEvent.press(screen.getByRole('tab', { name }));

it('#1849 TC3 an opened inbound pass shows what stands on it, its packing list and its history', async () => {
  gateServer({ rows: [passRow({ state: 'on_site', gateInAt: '2026-12-21T05:30:00.000Z' })] });
  await renderPass(inboundRoute);
  expect(await screen.findByText('At gate · 12 min')).toBeTruthy();
  expect(screen.getByText('GP-0001 · Gate in')).toBeTruthy();
  for (const fact of ['TRK-4471', 'Rahul', 'ER-0001', 'PL-77134', 'SL-220931']) {
    expect(screen.getByText(fact)).toBeTruthy();
  }
  expect(await screen.findByText('120')).toBeTruthy();
  await openTab('Packing list');
  expect(screen.getByText('5400 m')).toBeTruthy();
  expect(screen.getByText('L-2291 · 120 packages')).toBeTruthy();
  await openTab('History');
  expect(screen.getByText('20 Dec, 14:30')).toBeTruthy();
  expect(screen.getByText('21 Dec, 11:00')).toBeTruthy();
});

it('#1849 TC3 an opened outbound pass shows its dispatch and the units on it', async () => {
  gateServer();
  await renderPass(outboundRoute);
  expect(await screen.findByText('GPO-0001 · Gate out')).toBeTruthy();
  expect(await screen.findByText('DS-0019')).toBeTruthy();
  expect(screen.getByText('Northern Stores')).toBeTruthy();
  expect(screen.getByText('Ready to leave')).toBeTruthy();
  expect(await screen.findByText('44')).toBeTruthy();
  await openTab('Packing list');
  expect(screen.getByText('L-2291 · R-0054')).toBeTruthy();
});

it('#1849 TC3 a guard who may not see the papers still sees the pass', async () => {
  gateServer({ inbound: () => answer(403, {}) });
  await renderPass(inboundRoute);
  expect(await screen.findByText('TRK-4471')).toBeTruthy();
  await openTab('Packing list');
  expect(await screen.findByText(translate('floor.gate.check.sheetForbidden'))).toBeTruthy();
});

it('#1849 TC3 a pass that is not in the register says so', async () => {
  gateServer({ rows: [] });
  await renderPass(inboundRoute);
  expect(await screen.findByText(translate('floor.gate.check.gone'))).toBeTruthy();
});
