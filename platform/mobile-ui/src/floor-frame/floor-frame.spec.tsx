import { fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { FloorFrame } from './floor-frame';

it('F03b-1 TC3 the frame title and status come from catalogue keys', async () => {
  await render(
    <MobileUiProvider>
      <FloorFrame titleKey="shell.header.brand" statusKey="shell.connection.online">
        {null}
      </FloorFrame>
    </MobileUiProvider>,
  );
  expect(screen.getByText(translate('shell.header.brand'))).toBeTruthy();
  expect(screen.getByText(translate('shell.connection.online'))).toBeTruthy();
});

it('F03b-1 a bottom action runs when pressed', async () => {
  const onPress = jest.fn();
  await render(
    <MobileUiProvider>
      <FloorFrame
        titleKey="shell.header.brand"
        statusKey="shell.connection.online"
        actions={[{ labelKey: 'scanResult.undo', onPress }]}
      >
        {null}
      </FloorFrame>
    </MobileUiProvider>,
  );
  await fireEvent.press(screen.getByText(translate('scanResult.undo')));
  expect(onPress).toHaveBeenCalledTimes(1);
});
