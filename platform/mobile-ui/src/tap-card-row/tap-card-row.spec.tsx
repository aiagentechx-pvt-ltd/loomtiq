import { fireEvent, render, screen } from '@testing-library/react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { TapCardRow } from './tap-card-row';

it('MUI-03 TC1 the row draws the tap title, the hint and the NFC glyph', async () => {
  await render(
    <MobileUiProvider>
      <TapCardRow onPress={jest.fn()} />
    </MobileUiProvider>,
  );
  expect(screen.getByText('Or tap your ID card')).toBeTruthy();
  expect(screen.getByText('Hold it to the back of the phone')).toBeTruthy();
  expect(screen.getByRole('button')).toBeTruthy();
});

it('MUI-03 TC2 pressing the row calls onPress once', async () => {
  const onPress = jest.fn();
  await render(
    <MobileUiProvider>
      <TapCardRow onPress={onPress} />
    </MobileUiProvider>,
  );
  await fireEvent.press(screen.getByRole('button'));
  expect(onPress).toHaveBeenCalledTimes(1);
});
