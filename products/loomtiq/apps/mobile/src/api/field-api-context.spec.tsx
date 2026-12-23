import { act, render, renderHook, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { z } from 'zod';
import type { FieldApi, SignInSession } from '@loomtiq/mobile-kit';
import { useConnection } from '../connection/use-connection';
import { FieldApiProvider, useFieldApi } from './field-api-context';

const settings = { apiBaseUrl: 'http://localhost:3000' };

const session: SignInSession = {
  signIn: jest.fn().mockResolvedValue(undefined),
  accessToken: jest.fn().mockResolvedValue('token'),
  signOut: jest.fn().mockResolvedValue({ signedOut: true, revokeFailed: false }),
};

const answerSchema = z.object({ name: z.string() });

let api: FieldApi | undefined;

function ScreenThatCallsTheApi() {
  api = useFieldApi();
  return null;
}

function Tree() {
  const { connection, report } = useConnection(settings.apiBaseUrl);
  return (
    <FieldApiProvider
      session={session}
      settings={settings}
      report={report}
      onSessionRefused={() => undefined}
    >
      <ScreenThatCallsTheApi />
      <Text>{connection}</Text>
    </FieldApiProvider>
  );
}

/** `/health` answers; the screen call gets what `callAnswer` gives. */
function serverWhoseCallsAnswer(callAnswer: () => Promise<Response>) {
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation((url) =>
      String(url).endsWith('/health') ? Promise.resolve({ ok: true } as Response) : callAnswer(),
    );
}

afterEach(() => jest.restoreAllMocks());

it('APP-FA02 TC2 a screen call that cannot reach the server turns Offline at once', async () => {
  serverWhoseCallsAnswer(() => Promise.reject(new TypeError('Network request failed')));
  await render(<Tree />);
  await act(async () => undefined);
  expect(screen.getByText('online')).toBeTruthy();

  await act(async () => {
    await api?.read('/things', answerSchema).catch(() => undefined);
  });
  expect(screen.getByText('offline')).toBeTruthy();
});

it('APP-FA02 TC2 a screen call that succeeds turns Offline back to Online', async () => {
  jest.spyOn(globalThis, 'fetch').mockImplementation((url) =>
    String(url).endsWith('/health')
      ? Promise.reject(new TypeError('Network request failed'))
      : Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ ['data']: { name: 'Roll 7' } }),
        } as Response),
  );
  await render(<Tree />);
  await act(async () => undefined);
  expect(screen.getByText('offline')).toBeTruthy();

  await act(async () => {
    await api?.read('/things', answerSchema);
  });
  expect(screen.getByText('online')).toBeTruthy();
});

it('APP-FA02 using the api outside its provider names the missing provider', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await expect(renderHook(() => useFieldApi())).rejects.toThrow('FieldApiProvider');
});
