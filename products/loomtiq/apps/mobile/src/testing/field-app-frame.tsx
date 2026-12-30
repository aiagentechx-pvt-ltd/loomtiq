import type { ReactElement } from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import type { Reachability, SignInSession } from '@loomtiq/mobile-kit';
import { MobileUiProvider } from '@loomtiq/mobile-ui';
import { FieldApiProvider } from '../api/field-api-context';
import type { AppRoute, ScreenProps } from '../navigation/routes';

/** What every screen spec shares: the frame a screen is drawn in, and a fake server's building blocks. */
const session: SignInSession = {
  accessToken: () => Promise.resolve('token'),
  signOut: () => Promise.resolve({ signedOut: true, revokeFailed: false }),
  reportActivity: () => Promise.resolve(),
  signIn: () => Promise.resolve(),
  signInOnDevice: () => Promise.resolve({ kind: 'signed-in' }),
  setPinOnDevice: () => Promise.resolve(),
};

export const COMMAND_ID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const answer = (status: number, body: unknown): Promise<Response> =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
export const reply = (body: unknown): Promise<Response> => answer(200, { ['data']: body });
export const networkFailure = (): Promise<Response> =>
  Promise.reject(new TypeError('Network request failed'));

/** A call the test answers by hand, whenever it likes. */
export function held() {
  let release: (response: Promise<Response>) => void = () => undefined;
  const response = new Promise<Response>((resolve) => {
    release = (answerNow) => resolve(answerNow);
  });
  return { answer: () => response, release };
}

export interface Call {
  url: string;
  method: string;
  body: string | undefined;
}

export const lastOr = <T,>(list: T[], index: number): T | undefined =>
  list[Math.min(index, list.length - 1)];

export const postsTo = (calls: Call[]) => calls.filter((call) => call.method === 'POST');
/** The reads (GET) whose address holds this part. */
export const readsOf = (calls: Call[], part: string) =>
  calls.filter((call) => call.method !== 'POST' && call.url.includes(part));
export function bodyOf(call: Call | undefined): Record<string, unknown> {
  const parsed: unknown = JSON.parse(call?.body ?? '{}');
  return typeof parsed === 'object' && parsed !== null
    ? Object.fromEntries(Object.entries(parsed))
    : {};
}

/** The props every screen gets, for the route it is drawn for. */
export function screenPropsFor(route: AppRoute, connection: Reachability): ScreenProps {
  return {
    route,
    push: () => undefined,
    back: () => undefined,
    backTo: () => undefined,
    person: { employeeCode: 'E0042' },
    device: { deviceUnitCode: 'P03', deviceGateName: 'Main gate' },
    connection,
    onSignOut: () => undefined,
  };
}

// One client for the whole test: a rerender with a new one would read again.
const settings = { apiBaseUrl: 'http://localhost:3000' };
const report = { callSucceeded: () => undefined, callFailed: () => undefined };

/** The providers a screen needs: the kit's theme, in a language, and the field API for the fake server. */
export function inFieldApp(element: ReactElement, locale?: string) {
  return (
    <MobileUiProvider initialLocale={locale}>
      <FieldApiProvider
        session={session}
        settings={settings}
        report={report}
        onSessionRefused={() => undefined}
      >
        {element}
      </FieldApiProvider>
    </MobileUiProvider>
  );
}

export async function scanCode(code: string) {
  await fireEvent.changeText(screen.getByLabelText(translate('floor.dock.label')), code);
  await fireEvent.press(screen.getByLabelText(translate('floor.dock.submit')));
}
