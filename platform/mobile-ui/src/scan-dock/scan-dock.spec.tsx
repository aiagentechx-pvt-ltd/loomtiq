import { Pressable, Text, TextInput } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { translate, type MessageKey } from '@loomtiq/i18n';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { ScanDock, type ScanDockProps } from './scan-dock';

async function renderDock(onScan: (code: string) => void, extra: Partial<ScanDockProps> = {}) {
  await render(
    <MobileUiProvider>
      <ScanDock onScan={onScan} {...extra} />
    </MobileUiProvider>,
  );
  return screen.getByLabelText(translate('floor.dock.label'));
}

function modeButton(key: MessageKey) {
  return screen.getByRole('button', { name: translate(key) });
}

it('MUI-FA05 TC1 F03b-1 TC1 a typed code and Enter give the trimmed code once and clear the field', async () => {
  const onScan = jest.fn();
  const field = await renderDock(onScan);

  await fireEvent.changeText(field, '  PKG-0042 ');
  await fireEvent(field, 'submitEditing');

  expect(onScan).toHaveBeenCalledTimes(1);
  expect(onScan).toHaveBeenCalledWith('PKG-0042');
  expect(field.props.value).toBe('');
});

it('MUI-FA05 TC1 F03b-1 TC1 the field keeps focus after Enter and holds the soft keyboard down', async () => {
  const field = await renderDock(jest.fn());

  expect(field.props.autoFocus).toBe(true);
  expect(field.props.submitBehavior).toBe('submit');
  expect(field.props.showSoftInputOnFocus).toBe(false);
});

it('#902 TC2 the field takes the focus again when the refocus key changes, and only then', async () => {
  const dockWith = (refocusKey: string, lastCode?: string) => (
    <MobileUiProvider>
      <ScanDock onScan={jest.fn()} refocusKey={refocusKey} lastCode={lastCode} />
    </MobileUiProvider>
  );
  const view = await render(dockWith('typing'));
  const focus = jest.spyOn(TextInput.prototype, 'focus').mockClear();
  await view.rerender(dockWith('typing', 'PKG-0042'));
  expect(focus).not.toHaveBeenCalled();
  await view.rerender(dockWith('scanning', 'PKG-0042'));
  expect(focus).toHaveBeenCalledTimes(1);
});

it('MUI-FA05 TC1 F03b-1 TC2 a blank Enter does nothing', async () => {
  const onScan = jest.fn();
  const field = await renderDock(onScan);

  await fireEvent.changeText(field, '   ');
  await fireEvent(field, 'submitEditing');

  expect(onScan).not.toHaveBeenCalled();
});

it('MUI-FA05 TC2 Type raises the soft keyboard and Scanner holds it down', async () => {
  await renderDock(jest.fn());

  await fireEvent.press(modeButton('floor.dock.mode.type'));
  expect(screen.getByLabelText(translate('floor.dock.label')).props.showSoftInputOnFocus).toBe(
    true,
  );

  await fireEvent.press(modeButton('floor.dock.mode.scanner'));
  expect(screen.getByLabelText(translate('floor.dock.label')).props.showSoftInputOnFocus).toBe(
    false,
  );
});

it('MUI-FA05 TC3 a code from the camera calls onScan once and the mode returns to Scanner', async () => {
  const onScan = jest.fn();
  await renderDock(onScan, {
    camera: (onCode) => (
      <Pressable
        onPress={() => {
          onCode(' ROLL-7 ');
          onCode(' ROLL-7 ');
        }}
      >
        <Text>camera preview</Text>
      </Pressable>
    ),
  });
  expect(screen.queryByText('camera preview')).toBeNull();

  await fireEvent.press(modeButton('floor.dock.mode.camera'));
  expect(screen.getByText(translate('floor.dock.device.cameraOn'))).toBeTruthy();
  await fireEvent.press(screen.getByText('camera preview'));

  expect(onScan).toHaveBeenCalledTimes(1);
  expect(onScan).toHaveBeenCalledWith('ROLL-7');
  expect(screen.queryByText('camera preview')).toBeNull();
  expect(screen.getByText(translate('floor.dock.device.tapField'))).toBeTruthy();
});

it('MUI-FA05 TC4 Camera without a camera and RFID are turned off with their reasons', async () => {
  await renderDock(jest.fn());

  const camera = modeButton('floor.dock.mode.camera');
  expect(camera.props.accessibilityState.disabled).toBe(true);
  expect(camera.props.accessibilityHint).toBe(translate('floor.off.notBuilt'));
  const rfid = modeButton('floor.dock.mode.rfid');
  expect(rfid.props.accessibilityState.disabled).toBe(true);
  expect(rfid.props.accessibilityHint).toBe(translate('floor.dock.off.rfid'));
  expect(modeButton('floor.dock.mode.type').props.accessibilityState.disabled).toBe(false);
});

it('MUI-FA05 TC5 the offline queue shows turned off without a count and the count with one', async () => {
  await renderDock(jest.fn());
  expect(screen.getByText(translate('floor.dock.off.offlineQueue'))).toBeTruthy();
  await screen.unmount();

  await renderDock(jest.fn(), { offlineCount: 3 });
  expect(screen.getByText('Offline queue: 3')).toBeTruthy();
});

it('MUI-FA05 TC6 the submit button sends the typed code like Enter', async () => {
  const onScan = jest.fn();
  const field = await renderDock(onScan);

  await fireEvent.changeText(field, ' LOT-9 ');
  await fireEvent.press(screen.getByRole('button', { name: translate('floor.dock.submit') }));

  expect(onScan).toHaveBeenCalledTimes(1);
  expect(onScan).toHaveBeenCalledWith('LOT-9');
});
