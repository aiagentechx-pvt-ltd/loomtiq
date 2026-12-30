import { fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { CheckRow } from './check-row';

const label = { name: translate('floor.home.rfidSweep') };

it('#1849 TC1 a check row says whether it is ticked and a press on it is passed on', async () => {
  const onPress = jest.fn();
  await render(
    <MobileUiProvider>
      <CheckRow labelKey="floor.home.rfidSweep" checked onPress={onPress} />
    </MobileUiProvider>,
  );
  await fireEvent.press(screen.getByRole('checkbox', { ...label, checked: true }));
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('#1849 TC1 a check that is turned off shows its reason, reads it as its hint and takes no press', async () => {
  const onPress = jest.fn();
  await render(
    <MobileUiProvider>
      <CheckRow
        labelKey="floor.home.rfidSweep"
        checked={false}
        onPress={onPress}
        offReasonKey="floor.off.noHardware"
      />
    </MobileUiProvider>,
  );
  const row = screen.getByRole('checkbox', { ...label, disabled: true });
  await fireEvent.press(row);
  expect(onPress).not.toHaveBeenCalled();
  expect(row.props.accessibilityHint).toBe(translate('floor.off.noHardware'));
  expect(screen.getByText(translate('floor.off.noHardware'))).toBeTruthy();
});
