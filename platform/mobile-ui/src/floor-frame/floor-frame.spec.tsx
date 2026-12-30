import type { ComponentProps } from 'react';
import { StyleSheet, Text } from 'react-native';
import type { ReactTestInstance } from 'react-test-renderer';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { FloorFrame } from './floor-frame';

it('F03b-1 TC3 MUI-FA01 TC6 the frame title and status come from catalogue keys', async () => {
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

it('F03b-1 MUI-FA01 TC6 a bottom action runs when pressed', async () => {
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

function renderFrame(props: Partial<ComponentProps<typeof FloorFrame>>) {
  return render(
    <MobileUiProvider>
      <FloorFrame titleKey="shell.header.brand" {...props}>
        <Text>content</Text>
      </FloorFrame>
    </MobileUiProvider>,
  );
}

it('MUI-FA01 TC1 the status strip shows the place on the left and the connection on the right', async () => {
  await renderFrame({ placeText: 'Unit P03 \u00b7 Main gate', connection: 'online' });
  expect(screen.getByText('Unit P03 \u00b7 Main gate')).toBeTruthy();
  expect(screen.getByText(translate('shell.connection.online'))).toBeTruthy();
});

it('MUI-FA01 TC2 a back button named from the catalogue calls onPress', async () => {
  const onPress = jest.fn();
  await renderFrame({ leading: { kind: 'back', onPress } });
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.back')));
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('MUI-FA01 TC3 the title and subtitle fill in their values', async () => {
  await renderFrame({
    titleKey: 'shell.home.greeting.morning',
    titleValues: { name: 'Ravi' },
    subtitleKey: 'floor.header.subtitle',
    subtitleValues: { unit: 'P03', gate: 'Main gate' },
  });
  expect(screen.getByText('Good morning, Ravi')).toBeTruthy();
  expect(screen.getByText('Unit P03 \u00b7 Main gate \u00b7 Shared device')).toBeTruthy();
});

it('MUI-FA01 TC4 a trailing button with an off reason is not pressable and reads the reason', async () => {
  const onPress = jest.fn();
  await renderFrame({
    trailing: {
      labelKey: 'floor.frame.notifications',
      count: 3,
      onPress,
      offReasonKey: 'floor.off.withApprovals',
    },
  });
  const button = screen.getByLabelText(translate('floor.frame.notifications'));
  expect(button.props.accessibilityState).toMatchObject({ disabled: true });
  expect(button.props.accessibilityHint).toBe(translate('floor.off.withApprovals'));
  await fireEvent.press(button);
  expect(onPress).not.toHaveBeenCalled();
});

it('MUI-FA01 TC4 a trailing button without an off reason shows its count and is pressable', async () => {
  const onPress = jest.fn();
  await renderFrame({ trailing: { labelKey: 'floor.frame.notifications', count: 3, onPress } });
  const button = screen.getByLabelText(translate('floor.frame.notifications'));
  await fireEvent.press(button);
  expect(screen.getByText('3')).toBeTruthy();
  expect(button.props.accessibilityValue).toEqual({ text: '3' });
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('MUI-FA01 TC4 a trailing button with neither an action nor a reason is off and still says why', async () => {
  await renderFrame({ trailing: { labelKey: 'floor.frame.notifications', count: 3 } });
  const button = screen.getByLabelText(translate('floor.frame.notifications'));
  expect(button.props.accessibilityState).toEqual({ disabled: true });
  expect(button.props.accessibilityHint).toBe(translate('floor.off.notBuilt'));
});

it('MUI-FA01 TC4 a trailing pause glyph is drawn as the mockup draws it and runs onPress', async () => {
  const onPress = jest.fn();
  await renderFrame({ trailing: { labelKey: 'floor.receive.pause', glyph: 'pause', onPress } });
  const button = screen.getByLabelText(translate('floor.receive.pause'));
  expect(screen.getByText('II')).toBeTruthy();
  expect(button.props.accessibilityState).toMatchObject({ disabled: false });
  expect(StyleSheet.flatten(button.props.style)).toMatchObject({ width: 44, height: 44 });
  await fireEvent.press(button);
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('MUI-FA01 TC4 a trailing resume glyph is a play triangle', async () => {
  await renderFrame({
    trailing: { labelKey: 'floor.receive.resume', glyph: 'resume', onPress: jest.fn() },
  });
  expect(screen.getByText('\u25b6\ufe0e')).toBeTruthy();
  expect(screen.queryByText('II')).toBeNull();
});

it('MUI-FA01 TC4 a trailing glyph with an off reason is not pressable and reads the reason', async () => {
  const onPress = jest.fn();
  await renderFrame({
    trailing: {
      labelKey: 'floor.receive.pause',
      glyph: 'pause',
      onPress,
      offReasonKey: 'floor.receive.off.sending',
    },
  });
  const button = screen.getByLabelText(translate('floor.receive.pause'));
  expect(button.props.accessibilityState).toMatchObject({ disabled: true });
  expect(button.props.accessibilityHint).toBe(translate('floor.receive.off.sending'));
  await fireEvent.press(button);
  expect(onPress).not.toHaveBeenCalled();
});

function isInsideScrollArea(element: ReactTestInstance | null): boolean {
  if (element === null) return false;
  return element.type === 'RCTScrollView' || isInsideScrollArea(element.parent);
}

it('MUI-FA01 TC5 the dock draws below the content and outside the scroll area', async () => {
  await renderFrame({ dock: <Text>dock</Text> });
  expect(isInsideScrollArea(screen.getByText('content'))).toBe(true);
  expect(isInsideScrollArea(screen.getByText('dock'))).toBe(false);
});
