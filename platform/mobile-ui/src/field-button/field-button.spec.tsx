import { fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { FieldButton } from './field-button';

const label = translate('floor.signIn.passwordAction');

it('MUI-FA03 TC1 a press on an active button calls onPress once', async () => {
  const onPress = jest.fn();
  await render(
    <MobileUiProvider>
      <FieldButton labelKey="floor.signIn.passwordAction" tone="primary" onPress={onPress} />
    </MobileUiProvider>,
  );
  await fireEvent.press(screen.getByRole('button', { name: label }));
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('MUI-FA03 TC2 a turned-off button ignores a press and shows its reason', async () => {
  const onPress = jest.fn();
  await render(
    <MobileUiProvider>
      <FieldButton
        labelKey="floor.signIn.passwordAction"
        offReasonKey="floor.signIn.off.tapRow"
        onPress={onPress}
      />
    </MobileUiProvider>,
  );
  const button = screen.getByRole('button', { name: label });
  await fireEvent.press(button);
  expect(onPress).not.toHaveBeenCalled();
  expect(button.props.accessibilityState).toEqual({ disabled: true });
  expect(button.props.accessibilityHint).toBe(translate('floor.signIn.off.tapRow'));
  expect(screen.getByText(translate('floor.signIn.off.tapRow'))).toBeTruthy();
});
