import { fireEvent, screen } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import { translate, type MessageKey } from '@loomtiq/i18n';
import { SignInErrorCode, type SignInError } from '@loomtiq/mobile-kit';
import {
  DEVICE_CODE,
  PIN,
  deviceIs,
  emptyDots,
  enrolled,
  enterPin,
  pressHardwareBack,
  homeOf,
  openLauncher,
  refusal,
  revoked,
  sessionHolding,
  shows,
  signInWithPin,
} from '../testing/floor-sign-in-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => ({ BarcodeCamera: () => null }));

const NEW_PIN = '7305';
const TICKET = 'change-ticket';

/** The kit's session with every call watched, so a test can change its answers. */
function sessionOf(holder?: string) {
  const session = sessionHolding(holder);
  jest.spyOn(session, 'signIn');
  jest.spyOn(session, 'accessToken');
  jest.spyOn(session, 'signOut');
  jest.spyOn(session, 'signInOnDevice');
  jest.spyOn(session, 'setPinOnDevice');
  return jest.mocked(session);
}

beforeEach(() => deviceIs(enrolled));
afterEach(() => jest.restoreAllMocks());

/** Signs in with a temporary PIN and waits for the set-PIN step. */
async function openSetPinStep(session: ReturnType<typeof sessionOf>) {
  session.signInOnDevice.mockResolvedValue({ kind: 'must-change-pin', changeTicket: TICKET });
  await openLauncher(session);
  await signInWithPin();
  await shows('floor.enrol.title');
}

async function chooseNewPin() {
  await enterPin(NEW_PIN);
  await shows('floor.enrol.confirm');
  await enterPin(NEW_PIN);
}

it('#647 TC4 after a temporary PIN the person sets their own, enters it again and is signed in', async () => {
  const session = sessionOf();
  await openSetPinStep(session);
  await chooseNewPin();
  expect(await homeOf('E0042')).toBeTruthy();
  expect(session.setPinOnDevice.mock.calls).toEqual([
    [{ deviceCredential: DEVICE_CODE, changeTicket: TICKET, newPin: NEW_PIN }],
  ]);
});

it('#647 TC4 two PINs that differ start the choice over and send nothing', async () => {
  const session = sessionOf();
  await openSetPinStep(session);
  await enterPin(NEW_PIN);
  await shows('floor.enrol.confirm');
  await enterPin(PIN);
  expect(await shows('floor.enrol.mismatch')).toBeTruthy();
  expect(screen.getByText(translate('floor.enrol.hint'))).toBeTruthy();
  expect(session.setPinOnDevice).not.toHaveBeenCalled();
});

it.each<[SignInError['code'], MessageKey]>([
  [SignInErrorCode.pinTooSimple, 'floor.enrol.tooSimple'],
  [SignInErrorCode.pinSameAsTemporary, 'floor.enrol.sameAsTemporary'],
  [SignInErrorCode.pinChangeRefused, 'floor.enrol.refused'],
  [SignInErrorCode.accessNotActive, 'floor.pin.notActive'],
  [SignInErrorCode.providerFailed, 'floor.enrol.notSaved'],
])(
  '#647 TC4 a new PIN refused as %s says why and can be chosen again',
  async (code, messageKey) => {
    const session = sessionOf();
    await openSetPinStep(session);
    session.setPinOnDevice.mockRejectedValueOnce(refusal(code));
    await chooseNewPin();
    expect(await shows(messageKey)).toBeTruthy();

    await chooseNewPin();
    expect(await homeOf('E0042')).toBeTruthy();
  },
);

it('#647 TC4 when the PIN length changed, the pad takes the new length', async () => {
  const session = sessionOf();
  await openSetPinStep(session);
  deviceIs(() => enrolled({ pinLength: 6 }));
  session.setPinOnDevice.mockRejectedValueOnce(refusal(SignInErrorCode.pinWrongLength));
  await chooseNewPin();
  expect(await shows('floor.enrol.wrongLength')).toBeTruthy();
  expect(emptyDots()).toHaveLength(6);
});

it('#647 TC4 when no clear answer comes, the person is told the PIN may be set and is not asked for another', async () => {
  const session = sessionOf();
  await openSetPinStep(session);
  session.setPinOnDevice.mockRejectedValue(refusal(SignInErrorCode.pinResultUnknown));
  await chooseNewPin();
  expect(await shows('floor.enrol.maybeSet')).toBeTruthy();
  expect(emptyDots()).toHaveLength(0);
  await fireEvent.press(screen.getByText(translate('floor.device.done')));
  expect(await shows('floor.signIn.scanTitle')).toBeTruthy();
});

it('#647 TC4 leaving the set-PIN step asks first, because the temporary PIN is used up', async () => {
  await openSetPinStep(sessionOf());
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.back')));
  await fireEvent.press(await shows('floor.enrol.stay'));
  expect(screen.queryByText(translate('floor.enrol.leaveHint'))).toBeNull();
  expect(screen.getByText(translate('floor.enrol.title'))).toBeTruthy();

  await fireEvent.press(screen.getByLabelText(translate('floor.frame.back')));
  await fireEvent.press(await shows('floor.enrol.leave'));
  expect(await shows('floor.signIn.scanTitle')).toBeTruthy();
});

it('#647 TC4 a PIN that is set, with a sign-in that then fails, is not asked for again', async () => {
  const session = sessionOf();
  await openSetPinStep(session);
  session.accessToken.mockRejectedValue(refusal(SignInErrorCode.providerFailed));
  await chooseNewPin();
  expect(await shows('floor.enrol.maybeSet')).toBeTruthy();
});

it('#647 TC4 there is no way to leave while the new PIN is sent', async () => {
  const backHandlers = jest.spyOn(BackHandler, 'addEventListener');
  const session = sessionOf();
  await openSetPinStep(session);
  session.setPinOnDevice.mockReturnValue(new Promise(() => undefined));
  await enterPin(NEW_PIN);
  await shows('floor.enrol.confirm');
  // The sheet is open when the second entry completes and the call starts.
  await pressHardwareBack(backHandlers.mock.lastCall?.[1]);
  await shows('floor.enrol.leave');
  await enterPin(NEW_PIN);
  expect(session.setPinOnDevice).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(translate('floor.enrol.leave'))).toBeNull();
  await pressHardwareBack(backHandlers.mock.lastCall?.[1]);
  expect(screen.queryByText(translate('floor.enrol.leave'))).toBeNull();
});

it('#647 TC4 the question to leave does not come back over the message that the PIN may be set', async () => {
  const session = sessionOf();
  await openSetPinStep(session);
  session.setPinOnDevice.mockRejectedValue(refusal(SignInErrorCode.pinResultUnknown));
  await enterPin(NEW_PIN);
  await shows('floor.enrol.confirm');
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.back')));
  await enterPin(NEW_PIN);
  expect(await shows('floor.enrol.maybeSet')).toBeTruthy();
  expect(screen.queryByText(translate('floor.enrol.leave'))).toBeNull();
});

it('#647 TC4 a device found revoked while the PIN is chosen goes back to the launcher', async () => {
  const session = sessionOf();
  await openSetPinStep(session);
  deviceIs(revoked);
  session.setPinOnDevice.mockRejectedValue(refusal(SignInErrorCode.pinWrongLength));
  await chooseNewPin();
  expect(await shows('floor.device.noLongerEnrolled')).toBeTruthy();
});
