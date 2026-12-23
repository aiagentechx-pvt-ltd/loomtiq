import { act, renderHook } from '@testing-library/react-native';
import type { DeviceCredentialStore, FloorDevice } from '@loomtiq/mobile-kit';
import { useFloorDevice } from './use-floor-device';

const store: DeviceCredentialStore = {
  read: async () => ({ secret: 'device-code-of-the-gate-handheld' }),
  write: async () => undefined,
  clear: async () => undefined,
};

const device: FloorDevice = {
  locationLabel: null,
  branchId: 'branch-1',
  pinLength: 4,
  codePinAllowed: true,
  idleMinutes: 5,
  absoluteHours: 12,
  warnSeconds: 60,
  recent: [],
};
const accepted = () => new Response(JSON.stringify(device));
const refused = () => new Response(JSON.stringify({ code: 'INVALID_DEVICE' }), { status: 401 });

const renderFloorDevice = () =>
  renderHook(() => useFloorDevice({ store, issuer: 'http://localhost:4000' }));

afterEach(() => jest.restoreAllMocks());

it('#645 TC4 an enrolled device stays enrolled when a later read gets no answer', async () => {
  jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(accepted())
    .mockRejectedValueOnce(new TypeError('Network request failed'));
  const { result } = await renderFloorDevice();
  await act(() => result.current.readAgain());
  await act(() => result.current.readAgain());
  expect(result.current.state).toEqual({ name: 'enrolled', device });
});

it('#645 TC2 a slow read of the old device code does not undo a new enrolment', async () => {
  let answerOldRead: (answer: Response) => void = () => undefined;
  jest
    .spyOn(globalThis, 'fetch')
    .mockReturnValue(new Promise((resolve) => (answerOldRead = resolve)));
  const { result } = await renderFloorDevice();
  let oldRead: Promise<unknown> = Promise.resolve();
  await act(async () => {
    oldRead = result.current.readAgain();
  });
  await act(async () => result.current.keepEnrolment(device));
  await act(async () => {
    answerOldRead(refused());
    await oldRead;
  });
  expect(result.current.state).toEqual({ name: 'enrolled', device });
});
