import { fireEvent, screen } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import { translate } from '@loomtiq/i18n';
import {
  DEVICE_CODE,
  PIN,
  deviceIs,
  enrolled,
  enterPin,
  homeOf,
  openLauncher,
  scanBadge,
  sessionHolding,
  shows,
} from '../testing/floor-sign-in-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => ({ BarcodeCamera: () => null }));

const RAVI = { userId: 'user-ravi', displayName: 'Ravi Kumar', initials: 'RK' };
const MEENA = { userId: 'user-meena', displayName: 'Meena S', initials: 'MS' };

const recentHeading = () => screen.queryByText(translate('floor.recent.title'));
const pressTile = async (name: string) =>
  fireEvent.press(await screen.findByRole('button', { name }));

beforeEach(() => deviceIs(() => enrolled({ recent: [RAVI, MEENA] })));
afterEach(() => jest.restoreAllMocks());

it('#649 TC1 the launcher shows a tile with initials and name for each person the service lists', async () => {
  await openLauncher(sessionHolding());
  expect(await screen.findByRole('button', { name: 'Ravi Kumar' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Meena S' })).toBeTruthy();
  expect(screen.getByText('RK')).toBeTruthy();
  expect(screen.getByText('MS')).toBeTruthy();
  expect(recentHeading()).toBeTruthy();
});

it('#649 TC2 a tile opens the PIN step for that person and signs them in', async () => {
  const session = sessionHolding();
  const signInOnDevice = jest.spyOn(session, 'signInOnDevice');
  await openLauncher(session);
  await pressTile('Meena S');
  expect(
    await screen.findByText(translate('floor.pin.signingInAs', { name: 'Meena S' })),
  ).toBeTruthy();
  await enterPin(PIN);
  expect(await homeOf('E0042')).toBeTruthy();
  expect(signInOnDevice.mock.calls).toEqual([
    [{ deviceCredential: DEVICE_CODE, person: { userId: 'user-meena' }, pin: PIN }],
  ]);
});

it('#649 TC2 the PIN step after a badge names nobody, also after a tile was tried', async () => {
  await openLauncher(sessionHolding());
  await pressTile('Meena S');
  await shows('floor.pin.title');
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.back')));
  await scanBadge();
  await shows('floor.pin.title');
  expect(screen.queryByText(/Meena S/)).toBeNull();
});

it('#649 TC2 the tiles are off while the password page is open', async () => {
  const session = sessionHolding();
  jest.spyOn(session, 'signIn').mockReturnValue(new Promise(() => undefined));
  await openLauncher(session);
  await screen.findByRole('button', { name: 'Meena S' });
  await fireEvent.press(await shows('floor.signIn.passwordAction'));
  expect(screen.queryByRole('button', { name: 'Meena S' })).toBeNull();
  expect(
    screen.getByText(translate('floor.signIn.off.recent'), { includeHiddenElements: true }),
  ).toBeTruthy();
});

it('#649 TC3 with nobody to show there are no tiles and no heading, also while the password page is open', async () => {
  deviceIs(() => enrolled({ recent: [] }));
  const session = sessionHolding();
  jest.spyOn(session, 'signIn').mockReturnValue(new Promise(() => undefined));
  await openLauncher(session);
  await screen.findByTestId('scan-catcher', { includeHiddenElements: true });
  expect(recentHeading()).toBeNull();

  await fireEvent.press(await shows('floor.signIn.passwordAction'));
  expect(await shows('shell.signIn.signingIn')).toBeTruthy();
  expect(recentHeading()).toBeNull();
});

it('#649 TC4 showing the people and signing one in writes nothing on the device', async () => {
  const write = jest.fn(async () => undefined);
  const keep = jest.spyOn(SecureStore, 'setItemAsync');
  await openLauncher(sessionHolding(), {
    deviceStore: {
      read: async () => ({ secret: DEVICE_CODE }),
      write,
      clear: async () => undefined,
    },
  });
  await pressTile('Ravi Kumar');
  await shows('floor.pin.title');
  await enterPin(PIN);
  await homeOf('E0042');
  expect(write).not.toHaveBeenCalled();
  expect(keep).not.toHaveBeenCalled();
});
