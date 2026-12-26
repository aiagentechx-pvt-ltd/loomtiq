import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { inFieldApp, networkFailure, reply } from '../testing/field-app-frame';
import { GrantedScreens } from './granted-screens';

const dispenseButton = () =>
  screen.queryByRole('button', { name: translate('production.dispense.title') });

async function renderWith(answerMenu: () => Promise<Response>) {
  const fetchMenu = jest.fn(answerMenu);
  globalThis.fetch = fetchMenu;
  const open = jest.fn();
  await render(inFieldApp(<GrantedScreens open={open} />));
  await waitFor(() => expect(fetchMenu).toHaveBeenCalledTimes(1));
  return open;
}

const granted = (module: string, menu: string, actions: string[]) => () =>
  reply({ menus: [{ module, menu, group: 'transaction', actions }] });

it('#1526 TC6 the menu opens dispensing for a person who may dispense', async () => {
  const open = await renderWith(granted('production', 'dispensing', ['save']));
  await waitFor(() => expect(dispenseButton()).toBeTruthy());
  await fireEvent.press(screen.getByRole('button'));
  expect(open).toHaveBeenCalledWith({ name: 'dispense' });
});

it.each([
  { who: 'without a right in production', answerMenu: granted('inventory', 'stock', ['view']) },
  {
    who: 'who may only accept a deviation',
    answerMenu: granted('production', 'dispensing', ['approve']),
  },
  { who: 'whose rights could not be read', answerMenu: networkFailure },
])('#1526 TC6 the menu is as before for a person $who', async ({ answerMenu }) => {
  await renderWith(answerMenu);
  expect(dispenseButton()).toBeNull();
});
