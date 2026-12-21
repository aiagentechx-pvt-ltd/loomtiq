import { render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { App } from './app';

it('F03 TC3 the root screen renders its title from the catalogue', async () => {
  await render(<App />);
  expect(await screen.findByText(translate('shell.header.brand'))).toBeTruthy();
});

it('F05b TC3 a missing issuer setting shows a start-up error naming it', async () => {
  await render(<App />);
  expect(await screen.findByText(translate('floor.startup.title'))).toBeTruthy();
  expect(
    screen.getByText(translate('floor.startup.setting', { setting: 'EXPO_PUBLIC_IAM_ISSUER' })),
  ).toBeTruthy();
});
