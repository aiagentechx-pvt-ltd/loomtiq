// What the sign-in step specs share. Like the other test kits it is typechecked with the app, without
// Jest's types: each spec mocks `@loomtiq/mobile-kit/device` and watches the session itself.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { translate, type MessageKey } from '@loomtiq/i18n';
import {
  SignInError,
  SignInErrorCode,
  type DeviceCredentialStore,
  type DeviceSignInResult,
  type PushRegistration,
  type SignInSession,
} from '@loomtiq/mobile-kit';
import { MobileUiProvider } from '@loomtiq/mobile-ui';
import { FieldSession } from '../sign-in/field-session';

export const DEVICE_CODE = 'device-code-of-the-gate-handheld';
export const BADGE = 'lq1.V2hhdCBhIHNlY3JldCB0b2tlbiE';
export const PIN = '4827';

const settings = {
  iamIssuer: 'http://localhost:4000',
  iamNativeClientId: 'loomtiq-field',
  iamRedirectUri: 'com.loomtiq.field:/oauth/callback',
  iamApiAudience: 'loomtiq-api',
  deviceUnitCode: 'P03',
  deviceGateName: 'Main gate',
  deviceIdleMinutes: 10,
  apiBaseUrl: 'http://localhost:3000',
};

const deviceAnswer = {
  locationLabel: 'Fabric store door',
  branchId: 'branch-1',
  pinLength: 4,
  codePinAllowed: true,
  idleMinutes: 5,
  absoluteHours: 12,
  warnSeconds: 60,
  recent: [],
};

const signedOut = () => new SignInError(SignInErrorCode.signedOut, 'signed out');
export const refusal = (code: SignInError['code'], retryAfterSeconds?: number) =>
  new SignInError(code, 'refused', retryAfterSeconds);

export function accessTokenFor(employeeCode: string): string {
  return `header.${btoa(JSON.stringify({ login_id: employeeCode }))}.signature`;
}

/** A sign-in session whose vault holds the token of `holder`, or none. */
export function sessionHolding(holder?: string): SignInSession {
  let signedInAs = holder;
  return {
    signIn: async () => undefined,
    accessToken: async () => {
      if (signedInAs === undefined) {
        throw signedOut();
      }
      return accessTokenFor(signedInAs);
    },
    signOut: async () => {
      signedInAs = undefined;
      return { signedOut: true, revokeFailed: false };
    },
    signInOnDevice: async (): Promise<DeviceSignInResult> => {
      signedInAs = 'E0042';
      return { kind: 'signed-in' };
    },
    reportActivity: async () => undefined,
    setPinOnDevice: async () => {
      signedInAs = 'E0042';
    },
  };
}

/** The device read answers with `device`; every other call is the strip's `/health`. */
export function deviceIs(device: () => Response | Promise<Response>) {
  globalThis.fetch = async (address) =>
    String(address).endsWith('/floor/device') ? device() : new Response('{}');
}

export const enrolled = (changes = {}) =>
  new Response(JSON.stringify({ ...deviceAnswer, ...changes }));
export const revoked = () =>
  new Response(JSON.stringify({ code: 'INVALID_DEVICE' }), { status: 401 });

export const quietPush = (): PushRegistration => ({
  start: async () => undefined,
  stop: async () => undefined,
});

const enrolledStore: DeviceCredentialStore = {
  read: async () => ({ secret: DEVICE_CODE }),
  write: async () => undefined,
  clear: async () => undefined,
};

export const neverEnrolledStore: DeviceCredentialStore = {
  ...enrolledStore,
  read: async () => null,
};

export async function openLauncher(
  session: SignInSession,
  {
    push = quietPush(),
    deviceStore = enrolledStore,
  }: { push?: PushRegistration; deviceStore?: DeviceCredentialStore } = {},
) {
  await render(
    <MobileUiProvider>
      <FieldSession
        session={session}
        settings={settings}
        deviceStore={deviceStore}
        openPush={() => push}
      />
    </MobileUiProvider>,
  );
}

export async function scanBadge() {
  const catcher = await screen.findByTestId('scan-catcher', { includeHiddenElements: true });
  await fireEvent(catcher, 'submitEditing', { nativeEvent: { text: BADGE } });
}

export async function enterPin(pin: string) {
  for (const digit of pin) {
    await fireEvent.press(screen.getByRole('button', { name: digit }));
  }
}

type ShownText = ReturnType<typeof screen.getByText>;
export const shows = (key: MessageKey): Promise<ShownText> => screen.findByText(translate(key));
export const emptyDots = (): ShownText[] => screen.queryAllByTestId('pin-dot-empty');
/** The home's greeting at any time of day, so no spec depends on the hour it runs. */
export const greetingOf = (employeeCode: string): RegExp =>
  new RegExp(`^Good (morning|afternoon|evening), ${employeeCode}$`);
export const homeOf = (employeeCode: string): Promise<ShownText> =>
  screen.findByText(greetingOf(employeeCode));

/** Scans the badge and enters the PIN. */
export async function signInWithPin() {
  await scanBadge();
  await shows('floor.pin.title');
  await enterPin(PIN);
}

/** Presses Android Back: `listener` is the handler the shown screen added last. */
export async function pressHardwareBack(listener: (() => unknown) | undefined) {
  if (listener === undefined) {
    throw new Error('No screen has taken over the Back button.');
  }
  await act(async () => {
    listener();
  });
}
