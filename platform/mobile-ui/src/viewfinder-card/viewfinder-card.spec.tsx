import { act, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet, Text } from 'react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { ViewfinderCard } from './viewfinder-card';

async function renderCard(reduceMotion: boolean, camera?: string) {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduceMotion);
  await render(
    <MobileUiProvider>
      <ViewfinderCard>{camera ? <Text>{camera}</Text> : null}</ViewfinderCard>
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
