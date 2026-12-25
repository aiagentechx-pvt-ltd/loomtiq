import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { FieldApiError, FieldApiErrorKind, PROBE_TIMEOUT_MS } from '@loomtiq/mobile-kit';
import { CONNECTION_CHECK_SECONDS, useConnection } from './use-connection';

const API = 'http://localhost:3000';

let appStateChanges: Array<(state: AppStateStatus) => void> = [];

beforeEach(() => {
  jest.useFakeTimers();
  appStateChanges = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, onChange) => {
    appStateChanges.push(onChange);
    return {
      remove: () => {
        appStateChanges = appStateChanges.filter((registered) => registered !== onChange);
      },
    };
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

function healthAnswers(ok: boolean): jest.MockedFunction<typeof fetch> {
  return jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>().mockResolvedValue({
    ok,
  } as Response);
}

/** A server that never answers: only the probe's own timeout ends the request. */
function silentServer(): jest.MockedFunction<typeof fetch> {
  return jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>().mockImplementation(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      }),
  );
}

it('APP-FA02 TC1 when /health answers the connection is Online', async () => {
  const fetchImpl = healthAnswers(true);
  const { result } = await renderHook(() => useConnection(API, fetchImpl));
  await act(async () => undefined);
  expect(fetchImpl).toHaveBeenCalledWith(`${API}/health`, expect.anything());
  expect(result.current.connection).toBe('online');
});

it('APP-FA02 TC1 when /health times out the connection turns Offline after being Online', async () => {
  const fetchImpl = healthAnswers(true);
  const { result } = await renderHook(() => useConnection(API, fetchImpl));
  await act(async () => undefined);
  expect(result.current.connection).toBe('online');
  fetchImpl.mockImplementation(silentServer());
  await act(async () => jest.advanceTimersByTime(CONNECTION_CHECK_SECONDS * 1000));
  expect(result.current.connection).toBe('online');
  await act(async () => jest.advanceTimersByTime(PROBE_TIMEOUT_MS));
  expect(result.current.connection).toBe('offline');
});

it('APP-FA02 extra a slow check that ends after a successful call does not undo it', async () => {
  const fetchImpl = silentServer();
  const { result } = await renderHook(() => useConnection(API, fetchImpl));
  await act(async () => result.current.report.callSucceeded());
  await act(async () => jest.advanceTimersByTime(PROBE_TIMEOUT_MS));
  expect(result.current.connection).toBe('online');
});

it('APP-FA02 extra a slow check that ends after a server refusal does not undo it', async () => {
  const fetchImpl = silentServer();
  const { result } = await renderHook(() => useConnection(API, fetchImpl));
  await act(async () =>
    result.current.report.callFailed(
      new FieldApiError(FieldApiErrorKind.forbidden, 'Not allowed.', { status: 403 }),
    ),
  );
  await act(async () => jest.advanceTimersByTime(PROBE_TIMEOUT_MS));
  expect(result.current.connection).toBe('online');
});

it('APP-FA02 extra an older check that answers after a newer one does not undo it', async () => {
  let answerFirstCheck: (response: Response) => void = () => undefined;
  const fetchImpl = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>();
  fetchImpl.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answerFirstCheck = resolve;
      }),
  );
  fetchImpl.mockResolvedValue({ ok: true } as Response);
  const { result } = await renderHook(() => useConnection(API, fetchImpl));
  await act(async () => appStateChanges.forEach((onChange) => onChange('active')));
  expect(result.current.connection).toBe('online');
  await act(async () => answerFirstCheck({ ok: false } as Response));
  expect(result.current.connection).toBe('online');
});

it('APP-FA02 TC1 the check repeats every interval and the connection follows the answer', async () => {
  const fetchImpl = healthAnswers(true);
  const { result } = await renderHook(() => useConnection(API, fetchImpl));
  await act(async () => undefined);
  expect(result.current.connection).toBe('online');

  fetchImpl.mockRejectedValue(new TypeError('Network request failed'));
  await act(async () => jest.advanceTimersByTime(CONNECTION_CHECK_SECONDS * 1000));
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  expect(result.current.connection).toBe('offline');
});

it('APP-FA02 TC1 the interval stops when the screen goes away', async () => {
  const fetchImpl = healthAnswers(true);
  const { unmount } = await renderHook(() => useConnection(API, fetchImpl));
  await act(async () => undefined);
  await unmount();
  await act(async () => jest.advanceTimersByTime(CONNECTION_CHECK_SECONDS * 3000));
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(appStateChanges).toHaveLength(0);
});

it('APP-FA02 TC2 a call that cannot reach the server turns Offline without waiting for a check', async () => {
  const fetchImpl = healthAnswers(true);
  const { result } = await renderHook(() => useConnection(API, fetchImpl));
  await act(async () => undefined);
  expect(result.current.connection).toBe('online');

  await act(async () =>
    result.current.report.callFailed(
      new FieldApiError(FieldApiErrorKind.unreachable, 'The server could not be reached.'),
    ),
  );
  expect(result.current.connection).toBe('offline');

  await act(async () => result.current.report.callSucceeded());
  expect(result.current.connection).toBe('online');
});

it('APP-FA02 TC2 a refusal from the server does not turn the connection Offline', async () => {
  const fetchImpl = healthAnswers(true);
  const { result } = await renderHook(() => useConnection(API, fetchImpl));
  await act(async () => undefined);
  await act(async () =>
    result.current.report.callFailed(
      new FieldApiError(FieldApiErrorKind.forbidden, 'Not allowed.', { status: 403 }),
    ),
  );
  expect(result.current.connection).toBe('online');
});

it('#1778 a file refused on the device before any call leaves the connection Offline', async () => {
  const fetchImpl = healthAnswers(false);
  const { result } = await renderHook(() => useConnection(API, fetchImpl));
  await act(async () => undefined);
  await act(async () =>
    result.current.report.callFailed(
      new FieldApiError(FieldApiErrorKind.refused, 'The file is too large.', {
        code: 'file_too_large',
      }),
    ),
  );
  expect(result.current.connection).toBe('offline');
});

it('APP-FA02 TC3 when the app returns to the foreground a check runs', async () => {
  const fetchImpl = healthAnswers(true);
  await renderHook(() => useConnection(API, fetchImpl));
  await act(async () => undefined);
  expect(fetchImpl).toHaveBeenCalledTimes(1);

  await act(async () => appStateChanges.forEach((onChange) => onChange('background')));
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  await act(async () => appStateChanges.forEach((onChange) => onChange('active')));
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});
