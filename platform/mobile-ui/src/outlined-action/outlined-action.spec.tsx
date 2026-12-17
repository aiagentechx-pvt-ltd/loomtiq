import { fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { OutlinedAction } from './outlined-action';

it('F05b-2 TC3 the action reads its catalogue label and runs when pressed', async () => {
  const onPress = jest.fn();
  await render(
    <MobileUiProvider>
      <OutlinedAction labelKey="floor.signIn.passwordAction" onPress={onPress} />
    </MobileUiProvider>,
  );
  await fireEvent.press(
    screen.getByRole('button', { name: translate('floor.signIn.passwordAction') }),
  );
  expect(onPress).toHaveBeenCalledTimes(1);
});
