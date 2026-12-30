import { act, renderHook } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import { useRouteStack } from './use-route-stack';
import { isBuilt } from './built-routes';

let backPresses: Array<() => boolean> = [];

beforeEach(() => {
  backPresses = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, onBack) => {
    backPresses.push(onBack);
    return {
      remove: () => {
        backPresses = backPresses.filter((registered) => registered !== onBack);
      },
    };
  });
});

afterEach(() => jest.restoreAllMocks());

it('APP-FA01 TC1 after a push to lookup, Back shows home', async () => {
  const { result } = await renderHook(() => useRouteStack());
  await act(async () =>
    result.current.push({ name: 'lookup', handlingUnitId: 'hu-1', code: 'HU-7' }),
  );
  expect(result.current.route).toEqual({ name: 'lookup', handlingUnitId: 'hu-1', code: 'HU-7' });

  await act(async () => {
    expect(backPresses.at(-1)?.()).toBe(true);
  });
  expect(result.current.route).toEqual({ name: 'home' });
});

it('APP-FA01 TC2 Back on home is left to Android, so the app is not trapped', async () => {
  const { result } = await renderHook(() => useRouteStack());
  expect(result.current.route).toEqual({ name: 'home' });
  expect(backPresses).toHaveLength(0);

  await act(async () => result.current.push({ name: 'receive' }));
  await act(async () => result.current.back());
  expect(backPresses).toHaveLength(0);
});

it('APP-FA01 TC2 a Back press that arrives after the stack is back at home is left to Android', async () => {
  const { result } = await renderHook(() => useRouteStack());
  await act(async () => result.current.push({ name: 'receive' }));
  const backPress = backPresses.at(-1);
  await act(async () => result.current.back());

  expect(backPress?.()).toBe(false);
});

it('#2038 TC1 going back to a route that is open closes what was opened from it, and one that is not takes the place of the newest', async () => {
  const { result } = await renderHook(() => useRouteStack());
  const pass = {
    name: 'gatePass',
    direction: 'inbound',
    number: 'GP-1',
    documentId: 'er-1',
  } as const;
  const list = { name: 'gatePasses' } as const;
  await act(async () => result.current.push(list));
  await act(async () => result.current.push(pass));
  await act(async () => result.current.backTo(list));
  expect(result.current.route).toEqual(list);
  await act(async () => result.current.back());
  expect(result.current.route).toEqual({ name: 'home' });

  await act(async () => result.current.push(pass));
  await act(async () => result.current.backTo(list));
  await act(async () => result.current.back());
  expect(result.current.route).toEqual({ name: 'home' });
});

it('APP-FA01 TC3 a reset clears the stack to home', async () => {
  const { result } = await renderHook(() => useRouteStack());
  await act(async () => result.current.push({ name: 'receive' }));
  await act(async () =>
    result.current.push({ name: 'lookup', handlingUnitId: 'hu-1', code: 'HU-7' }),
  );
  await act(async () => result.current.reset());
  expect(result.current.route).toEqual({ name: 'home' });
  expect(backPresses).toHaveLength(0);
});

it('#988 TC5 A route is built once its screen is registered, and a route with no screen is not', () => {
  expect(isBuilt('receiving')).toBe(true);
  expect(isBuilt('home')).toBe(true);
  expect(isBuilt('gate-pass')).toBe(false);
});
