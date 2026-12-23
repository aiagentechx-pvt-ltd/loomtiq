import { AccessibilityInfo, BackHandler } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { translate, type MessageKey } from '@loomtiq/i18n';
import { SignInErrorCode } from '@loomtiq/mobile-kit';
import {
  BADGE,
  DEVICE_CODE,
  PIN,
  deviceIs,
  enrolled,
  enterPin,
  homeOf,
  neverEnrolledStore,
  openLauncher,
  pressHardwareBack,
  refusal,
  revoked,
  sessionHolding,
  shows,
} from '../testing/floor-sign-in-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => ({ BarcodeCamera: () => null }));

const buttonOf = (key: MessageKey) => screen.queryByText(translate(key));

async function openCodeForm() {
  await fireEvent.press(await shows('floor.signIn.pinAction'));
}

async function typeCode(code: string) {
  await fireEvent.changeText(screen.getByLabelText(translate('floor.codePin.label')), code);
  await fireEvent.press(await shows('floor.codePin.continue'));
}

beforeEach(() => deviceIs(enrolled));
afterEach(() => jest.restoreAllMocks());

it('#650 TC1 on an enrolled device a typed employee ID and a PIN sign the person in', async () => {
  const session = sessionHolding();
  const signInOnDevice = jest.spyOn(session, 'signInOnDevice');
  await openLauncher(session);
  await openCodeForm();
  await typeCode(' EMP-0042 ');
  expect(
    await screen.findByText(translate('floor.pin.signingInAs', { name: 'EMP-0042' })),
  ).toBeTruthy();
  await enterPin(PIN);
  expect(await homeOf('E0042')).toBeTruthy();
  expect(signInOnDevice.mock.calls).toEqual([
    [{ deviceCredential: DEVICE_CODE, person: { employeeCode: 'EMP-0042' }, pin: PIN }],
  ]);
});

it('#650 TC1 a text that is no employee ID is not sent on, and each press says so', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  await openLauncher(sessionHolding());
  await openCodeForm();
  await typeCode('');
  await typeCode('two words');
  expect(await shows('floor.codePin.invalid')).toBeTruthy();
  const spoken = announce.mock.calls.filter(
    ([text]) => text === translate('floor.codePin.invalid'),
  );
  expect(spoken).toHaveLength(2);
  expect(screen.queryByText(translate('floor.pin.title'))).toBeNull();
});

it('#650 TC1 a badge scanned into the field works, and its secret is not shown on the PIN step', async () => {
  const session = sessionHolding();
  const signInOnDevice = jest.spyOn(session, 'signInOnDevice');
  await openLauncher(session);
  await openCodeForm();
  await typeCode(BADGE);
  await shows('floor.pin.title');
  expect(screen.queryByText(new RegExp(BADGE))).toBeNull();
  await enterPin(PIN);
  await homeOf('E0042');
  expect(signInOnDevice.mock.calls[0]?.[0].person).toEqual({ badgeToken: BADGE });
});

it('#650 TC1 a badge scanned behind typed text is not taken for an employee ID', async () => {
  await openLauncher(sessionHolding());
  await openCodeForm();
  await typeCode(`EMP-00${BADGE}`);
  expect(await shows('floor.codePin.invalid')).toBeTruthy();
  expect(screen.queryByText(translate('floor.pin.title'))).toBeNull();
});

it('#650 TC1 Back goes from the form to the launcher', async () => {
  const backHandlers = jest.spyOn(BackHandler, 'addEventListener');
  await openLauncher(sessionHolding());
  await openCodeForm();
  await fireEvent.press(await screen.findByLabelText(translate('floor.frame.back')));
  await openCodeForm();
  await shows('floor.codePin.continue');
  await pressHardwareBack(backHandlers.mock.lastCall?.[1]);
  expect(await shows('floor.signIn.scanTitle')).toBeTruthy();
});

it('#650 TC2 when the policy takes no typed employee ID, an enrolled device has no button at all', async () => {
  deviceIs(() => enrolled({ codePinAllowed: false }));
  await openLauncher(sessionHolding());
  await screen.findByTestId('scan-catcher', { includeHiddenElements: true });
  expect(buttonOf('floor.signIn.pinAction')).toBeNull();
  expect(buttonOf('floor.signIn.passwordAction')).toBeNull();
});

it('#650 TC2 while it is not known whether the device is enrolled there is no password button', async () => {
  let answerRead: (answer: Response) => void = () => undefined;
  deviceIs(() => new Promise<Response>((resolve) => (answerRead = resolve)));
  await openLauncher(sessionHolding());
  await shows('floor.signIn.scanTitle');
  expect(buttonOf('floor.signIn.passwordAction')).toBeNull();

  await act(async () => answerRead(new Response('', { status: 503 })));
  expect(await shows('floor.device.notRead')).toBeTruthy();
  expect(buttonOf('floor.signIn.passwordAction')).toBeNull();
  expect(buttonOf('floor.signIn.pinAction')).toBeNull();
});

it('#650 TC3 a device that is not enrolled has the password button', async () => {
  await openLauncher(sessionHolding(), { deviceStore: neverEnrolledStore });
  expect(await shows('floor.signIn.passwordAction')).toBeTruthy();
  expect(buttonOf('floor.signIn.pinAction')).toBeNull();
});

it('#650 TC3 a device whose enrolment was taken away has the password button', async () => {
  deviceIs(revoked);
  await openLauncher(sessionHolding());
  expect(await shows('floor.signIn.passwordAction')).toBeTruthy();
});

it('#650 TC3 a device whose device code cannot be read has the password button', async () => {
  const read = async () => {
    throw new Error('secure storage is locked');
  };
  await openLauncher(sessionHolding(), { deviceStore: { ...neverEnrolledStore, read } });
  expect(await shows('floor.signIn.passwordAction')).toBeTruthy();
});

it('#650 TC3 an enrolment found while the password page is open turns no other way in on', async () => {
  const session = sessionHolding();
  let failPassword: () => void = () => undefined;
  jest
    .spyOn(session, 'signIn')
    .mockReturnValue(
      new Promise((_resolve, reject) => (failPassword = () => reject(refusal('browser-closed')))),
    );
  let answerStore: (saved: { secret: string }) => void = () => undefined;
  const read = jest
    .fn<Promise<{ secret: string } | null>, []>()
    // Once as the app starts, once as the launcher shows.
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(null)
    .mockReturnValue(new Promise((resolve) => (answerStore = resolve)));
  await openLauncher(session, { deviceStore: { ...neverEnrolledStore, read } });
  // The enrolment screen and back: the device is read again.
  await fireEvent.press(await shows('floor.device.enrol'));
  await fireEvent.press(await screen.findByLabelText(translate('floor.frame.back')));
  await fireEvent.press(await shows('floor.signIn.passwordAction'));
  await act(async () => answerStore({ secret: DEVICE_CODE }));
  expect(await shows('shell.signIn.signingIn')).toBeTruthy();
  expect(screen.queryByTestId('scan-catcher', { includeHiddenElements: true })).toBeNull();

  await act(async () => failPassword());
  expect(await shows('floor.signIn.pinAction')).toBeTruthy();
});

it('#650 TC4 a sign-in with a typed employee ID that is refused gets the one neutral message', async () => {
  const session = sessionHolding();
  jest.spyOn(session, 'signInOnDevice').mockRejectedValue(refusal(SignInErrorCode.invalidLogin));
  await openLauncher(session);
  await openCodeForm();
  await typeCode('EMP-9999');
  await shows('floor.pin.title');
  await enterPin(PIN);
  expect(await shows('floor.pin.wrong')).toBeTruthy();
});
