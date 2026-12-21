import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { loomtiqTheme } from '@loomtiq/tokens';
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

it('MUI-FA06 TC1 a turned-off row ignores a press, shows its reason and reads as disabled', async () => {
  const onPress = jest.fn();
  await render(
    <MobileUiProvider>
      <TapCardRow onPress={onPress} offReasonKey="floor.signIn.off.tapRow" />
    </MobileUiProvider>,
  );
  const row = screen.getByRole('button');
  await fireEvent.press(row);
  expect(onPress).not.toHaveBeenCalled();
  expect(row.props.accessibilityState).toEqual({ disabled: true });
  const reason = translate('floor.signIn.off.tapRow');
  expect(row.props.accessibilityHint).toBe(reason);
  expect(screen.getByText(reason, { includeHiddenElements: true })).toBeTruthy();
});

it('MUI-FA06 TC2 a row with an action and no reason is active, ungrouped and shows no reason', async () => {
  await render(
    <MobileUiProvider>
      <TapCardRow onPress={jest.fn()} />
    </MobileUiProvider>,
  );
  const row = screen.getByRole('button');
  expect(row.props.accessibilityState).toEqual({ disabled: false });
  expect(row.props.accessibilityHint).toBeUndefined();
  expect(
    screen.queryByText(translate('floor.off.notBuilt'), { includeHiddenElements: true }),
  ).toBeNull();
  expect(
    screen.queryByText(translate('floor.signIn.off.tapRow'), { includeHiddenElements: true }),
  ).toBeNull();
});

it('MUI-FA06 TC3 a row with no action is turned off as not built yet, and the line is not read twice', async () => {
  await render(
    <MobileUiProvider>
      <TapCardRow />
    </MobileUiProvider>,
  );
  const row = screen.getByRole('button');
  expect(row.props.accessibilityState).toEqual({ disabled: true });
  expect(row.props.accessibilityHint).toBe(translate('floor.off.notBuilt'));
  const reason = screen.getByText(translate('floor.off.notBuilt'), { includeHiddenElements: true });
  expect(reason.props.importantForAccessibility).toBe('no-hide-descendants');
  expect(reason.props.accessibilityElementsHidden).toBe(true);
});

it('MUI-FA06 TC4 a turned-off row draws its title in the disabled colour', async () => {
  await render(
    <MobileUiProvider>
      <TapCardRow offReasonKey="floor.signIn.off.tapRow" />
    </MobileUiProvider>,
  );
  const title = screen.getByText('Or tap your ID card');
  expect(StyleSheet.flatten(title.props.style).color).toBe(loomtiqTheme.light.disabled);
});
