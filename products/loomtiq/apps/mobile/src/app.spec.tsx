import { render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { App } from './app';

it('F03 TC3 the root screen renders its title from the catalogue', async () => {
  await render(<App />);
  expect(screen.getByText(translate('shell.header.brand'))).toBeTruthy();
});
