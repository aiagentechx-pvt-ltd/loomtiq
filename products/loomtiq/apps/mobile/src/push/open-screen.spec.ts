import { routeForScreen } from './open-screen';

it('PUSH-T03 TC3 a tap naming the home screen opens home', () => {
  expect(routeForScreen('home')).toBe('home');
});

it('PUSH-T03 TC3 a tap naming a screen the app does not have opens home', () => {
  expect(routeForScreen('gate-pass')).toBe('home');
});

it('PUSH-T03 TC3 a tap naming no screen opens home', () => {
  expect(routeForScreen(undefined)).toBe('home');
});
