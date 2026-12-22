import * as builtRoutes from '../navigation/built-routes';
import { routeForScreen } from './open-screen';

afterEach(() => jest.restoreAllMocks());

it('PUSH-T03 TC3 a tap naming the home screen opens home', () => {
  expect(routeForScreen('home')).toEqual({ name: 'home' });
});

it('PUSH-T03 TC3 a tap naming a screen the app does not have opens home', () => {
  expect(routeForScreen('gate-pass')).toEqual({ name: 'home' });
});

it('PUSH-T03 TC3 a tap naming no screen opens home', () => {
  expect(routeForScreen(undefined)).toEqual({ name: 'home' });
});

it('APP-FA01 TC4 taps naming screens that are not built yet open home', () => {
  expect(routeForScreen('quality.worklist')).toEqual({ name: 'home' });
  expect(routeForScreen('inventory.count-review')).toEqual({ name: 'home' });
});

it('APP-FA01 TC4 a tap naming a screen whose route is not built opens home', () => {
  jest.spyOn(builtRoutes, 'isBuilt').mockReturnValue(false);
  expect(routeForScreen('gate.arrivals')).toEqual({ name: 'home' });
});

it('APP-FA08 TC3 a tap naming gate.arrivals opens the delivery picker', () => {
  expect(routeForScreen('gate.arrivals')).toEqual({ name: 'receive' });
});

it('APP-FA08 TC3 each tap gets its own route object', () => {
  expect(routeForScreen('gate.arrivals')).not.toBe(routeForScreen('gate.arrivals'));
});
