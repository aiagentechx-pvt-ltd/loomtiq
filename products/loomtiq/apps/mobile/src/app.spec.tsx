import { fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { App } from './app';

it('F03 TC3 the root screen renders its title from the catalogue', async () => {
  await render(<App />);
  expect(screen.getByText(translate('shell.header.brand'))).toBeTruthy();
});

it('F03b-1 the last typed code shows under the scan dock', async () => {
  await render(<App />);
  const field = screen.getByLabelText(translate('scan.label'));
  await fireEvent.changeText(field, 'PKG-0042');
  await fireEvent(field, 'submitEditing');
  expect(screen.getByText(/PKG-0042/)).toBeTruthy();
});
