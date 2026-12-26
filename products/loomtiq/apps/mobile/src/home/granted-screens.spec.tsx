import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import {
  answer,
  held,
  inFieldApp,
  networkFailure,
  readsOf,
  reply,
  type Call,
} from '../testing/field-app-frame';
import { GrantedScreens } from './granted-screens';

const dispenseButton = () =>
  screen.queryByRole('button', { name: translate('production.dispense.title') });

/** Renders the menu's screens and lets the answer be handled before the test looks. */
async function renderWith(orders: () => Promise<Response>) {
  const calls: Call[] = [];
  const read = held();
  globalThis.fetch = (url) => {
    calls.push({ url: String(url), method: 'GET', body: undefined });
    return read.answer();
  };
  const open = jest.fn();
  await render(inFieldApp(<GrantedScreens open={open} />));
  await act(async () => read.release(orders()));
  expect(readsOf(calls, '/v1/production/orders')).toHaveLength(1);
  return open;
}

it('#1526 TC6 the menu opens dispensing for a person who sees production orders', async () => {
  const open = await renderWith(() => reply({ rows: [], nextPageToken: null }));
  expect(dispenseButton()).toBeTruthy();
  await fireEvent.press(screen.getByRole('button'));
  expect(open).toHaveBeenCalledWith({ name: 'dispense' });
});

it.each([
  { why: 'refuses them', orders: () => answer(403, { code: 'AUTH-005', message: 'No.' }) },
  { why: 'cannot be reached', orders: networkFailure },
])('#1526 TC6 the menu is as before when the server $why', async ({ orders }) => {
  await renderWith(orders);
  expect(dispenseButton()).toBeNull();
});
