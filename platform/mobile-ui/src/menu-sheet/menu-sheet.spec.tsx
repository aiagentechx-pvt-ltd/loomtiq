import { fireEvent, render, screen } from '@testing-library/react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { FieldButton } from '../field-button/field-button';
import { MenuSheet } from './menu-sheet';

function renderSheet(visible: boolean, onClose: () => void) {
  return render(
    <MobileUiProvider>
      <MenuSheet visible={visible} onClose={onClose} titleKey="shell.nav.menu">
        <FieldButton labelKey="floor.frame.back" onPress={jest.fn()} />
      </MenuSheet>
    </MobileUiProvider>,
  );
}

it('MUI-FA07 TC2 a visible sheet shows its title and children', async () => {
  await renderSheet(true, jest.fn());
  expect(screen.getByText('Menu')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
});

it('MUI-FA07 TC2 a backdrop press calls onClose once', async () => {
  const onClose = jest.fn();
  await renderSheet(true, onClose);
  await fireEvent.press(screen.getByTestId('menu-sheet-backdrop', { includeHiddenElements: true }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('MUI-FA07 TC2 the Android Back button calls onClose', async () => {
  const onClose = jest.fn();
  await renderSheet(true, onClose);
  await fireEvent(screen.root, 'requestClose');
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('MUI-FA07 TC2 a hidden sheet shows nothing', async () => {
  await renderSheet(false, jest.fn());
  expect(screen.queryByText('Menu')).toBeNull();
});

it('MUI-FA07 TC2 the screen-reader escape gesture calls onClose', async () => {
  const onClose = jest.fn();
  await renderSheet(true, onClose);
  await fireEvent(screen.getByTestId('menu-sheet'), 'accessibilityEscape');
  expect(onClose).toHaveBeenCalledTimes(1);
});
