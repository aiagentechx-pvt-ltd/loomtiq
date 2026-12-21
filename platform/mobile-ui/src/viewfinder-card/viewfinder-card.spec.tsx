import { act, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet, Text } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { translate } from '@loomtiq/i18n';
import { loomtiqTheme } from '@loomtiq/tokens';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { ViewfinderCard } from './viewfinder-card';

async function renderCard(reduceMotion: boolean, camera?: string, offReasonKey?: MessageKey) {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduceMotion);
  await render(
    <MobileUiProvider>
      <ViewfinderCard offReasonKey={offReasonKey}>
        {camera ? <Text>{camera}</Text> : null}
      </ViewfinderCard>
    </MobileUiProvider>,
  );
  await act(async () => undefined);
}

afterEach(() => jest.restoreAllMocks());

it('MUI-02 TC1 the card draws the scan title, the frame and the hint', async () => {
  await renderCard(true);
  expect(screen.getByText('Scan your ID badge')).toBeTruthy();
  expect(
    screen.getByText('Hold the QR on your badge inside the frame. No password needed.'),
  ).toBeTruthy();
  expect(screen.getByTestId('viewfinder-frame')).toBeTruthy();
  expect(StyleSheet.flatten(screen.getByTestId('viewfinder-view').props.style).height).toBe(150);
});

it('MUI-02 TC2 what the card holds shows inside the view', async () => {
  await renderCard(true, 'Camera preview');
  const view = within(screen.getByTestId('viewfinder-view'));
  expect(view.getByText('Camera preview')).toBeTruthy();
  expect(view.getByTestId('viewfinder-frame')).toBeTruthy();
});

it('MUI-02 TC3 the line stays still when the system reduces motion and moves otherwise', async () => {
  await renderCard(true);
  const stillLine = StyleSheet.flatten(screen.getByTestId('viewfinder-line').props.style);
  expect(stillLine.transform).toBeUndefined();
  expect(stillLine.top).toBe('50%');
  await screen.unmount();

  await renderCard(false);
  const movingLine = StyleSheet.flatten(screen.getByTestId('viewfinder-line').props.style);
  expect(movingLine.transform).toBeDefined();
});

it('MUI-FA06 TC1 a turned-off card keeps the line still, shows its reason and reads as disabled', async () => {
  await renderCard(false, undefined, 'floor.signIn.off.badgeCard');
  const line = StyleSheet.flatten(screen.getByTestId('viewfinder-line').props.style);
  expect(line.transform).toBeUndefined();
  const reason = translate('floor.signIn.off.badgeCard');
  const card = screen.getByTestId('viewfinder-card');
  expect(card.props.accessibilityState).toEqual({ disabled: true });
  expect(card.props.accessibilityHint).toBe(reason);
  expect(card.props.accessibilityLabel).toBe('Scan your ID badge');
});

it('MUI-FA06 TC2 a card with no reason is active, ungrouped and shows no reason', async () => {
  await renderCard(true);
  const card = screen.getByTestId('viewfinder-card');
  expect(card.props.accessible).toBe(false);
  expect(card.props.accessibilityState).toEqual({ disabled: false });
  expect(card.props.accessibilityHint).toBeUndefined();
  expect(
    screen.queryByText(translate('floor.signIn.off.badgeCard'), { includeHiddenElements: true }),
  ).toBeNull();
});

it('MUI-FA06 TC3 the reason line sits outside the accessible element and is hidden from it', async () => {
  await renderCard(true, undefined, 'floor.signIn.off.badgeCard');
  const card = screen.getByTestId('viewfinder-card');
  const reasonText = translate('floor.signIn.off.badgeCard');
  expect(within(card).queryByText(reasonText, { includeHiddenElements: true })).toBeNull();
  const reason = screen.getByText(reasonText, { includeHiddenElements: true });
  expect(reason.props.importantForAccessibility).toBe('no-hide-descendants');
  expect(reason.props.accessibilityElementsHidden).toBe(true);
});

it('MUI-FA06 TC4 a turned-off card is drawn muted and does not draw the camera', async () => {
  await renderCard(true, 'Camera preview', 'floor.signIn.off.badgeCard');
  expect(screen.queryByText('Camera preview')).toBeNull();
  const title = screen.getByText('Scan your ID badge');
  expect(StyleSheet.flatten(title.props.style).color).toBe(loomtiqTheme.light.disabled);
  const frame = StyleSheet.flatten(screen.getByTestId('viewfinder-frame').props.style);
  expect(frame.borderColor).toBe(loomtiqTheme.light.disabled);
});
