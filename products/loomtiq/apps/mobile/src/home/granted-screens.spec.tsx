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

const SCREENS = [
  { titleKey: 'production.dispense.title', route: { name: 'dispense' } },
  { titleKey: 'production.pack.title', route: { name: 'packOutput' } },
] as const;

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

it.each(SCREENS)(
  '#1526 TC6 and #1527 TC6 the menu opens $route.name for a person who sees production orders',
  async ({ titleKey, route }) => {
    const open = await renderWith(() => reply({ rows: [], nextPageToken: null }));
    await fireEvent.press(screen.getByRole('button', { name: translate(titleKey) }));
    expect(open).toHaveBeenCalledWith(route);
  },
);

it.each([
  { why: 'refuses them', orders: () => answer(403, { code: 'AUTH-005', message: 'No.' }) },
  { why: 'cannot be reached', orders: networkFailure },
])('#1526 TC6 the menu is as before when the server $why', async ({ orders }) => {
  await renderWith(orders);
  expect(screen.queryAllByRole('button')).toHaveLength(0);
});
