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
  expect(
    screen.getByText(translate('floor.signIn.off.tapRow'), { includeHiddenElements: true }),
  ).toBeTruthy();
});

it('MUI-FA03 TC2 a button with no action is turned off as not built yet, and the line is not read twice', async () => {
  await render(
    <MobileUiProvider>
      <FieldButton labelKey="floor.signIn.passwordAction" />
    </MobileUiProvider>,
  );
  const button = screen.getByRole('button', { name: label });
  expect(button.props.accessibilityState).toEqual({ disabled: true });
  expect(button.props.accessibilityHint).toBe(translate('floor.off.notBuilt'));
  const reason = screen.getByText(translate('floor.off.notBuilt'), { includeHiddenElements: true });
  expect(reason.props.importantForAccessibility).toBe('no-hide-descendants');
  expect(reason.props.accessibilityElementsHidden).toBe(true);
});

it('#2039 TC10 a button can name what it acts on', async () => {
  await render(
    <MobileUiProvider>
      <FieldButton
        labelKey="floor.home.noMatch"
        labelValues={{ code: 'R-0054' }}
        onPress={() => undefined}
      />
    </MobileUiProvider>,
  );
  expect(
    screen.getByRole('button', { name: translate('floor.home.noMatch', { code: 'R-0054' }) }),
  ).toBeTruthy();
});
