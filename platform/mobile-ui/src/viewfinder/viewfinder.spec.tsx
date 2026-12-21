import { act, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet, Text } from 'react-native';
import { loomtiqTheme } from '@loomtiq/tokens';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { Viewfinder } from './viewfinder';

const TALL_VIEW = 220;

async function renderViewfinder(reduceMotion: boolean, height: number, camera?: string) {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduceMotion);
  await render(
    <MobileUiProvider>
      <Viewfinder height={height}>{camera ? <Text>{camera}</Text> : null}</Viewfinder>
    </MobileUiProvider>,
  );
  await act(async () => undefined);
}

afterEach(() => jest.restoreAllMocks());

it('MUI-FA04 TC2 the children fill the view under the frame, at the height given', async () => {
  await renderViewfinder(true, TALL_VIEW, 'Camera preview');
  const view = screen.getByTestId('viewfinder-view');
  expect(StyleSheet.flatten(view.props.style).height).toBe(TALL_VIEW);
  const camera = within(view).getByTestId('viewfinder-camera');
  expect(StyleSheet.flatten(camera.props.style)).toMatchObject(StyleSheet.absoluteFill);
  expect(within(camera).getByText('Camera preview')).toBeTruthy();
  const layers = view.children.flatMap((layer) =>
    typeof layer === 'string' ? [] : [layer.props.testID],
  );
  expect(layers.indexOf('viewfinder-camera')).toBeLessThan(layers.indexOf('viewfinder-frame'));
});

it('MUI-FA04 TC3 the line is still when the system reduces motion', async () => {
  await renderViewfinder(true, TALL_VIEW);
  const line = StyleSheet.flatten(screen.getByTestId('viewfinder-line').props.style);
  expect(line.transform).toBeUndefined();
  expect(line.top).toBe('50%');
});

it('MUI-FA04 TC3 the line moves when the system does not reduce motion', async () => {
  await renderViewfinder(false, TALL_VIEW);
  const line = StyleSheet.flatten(screen.getByTestId('viewfinder-line').props.style);
  expect(line.transform).toBeDefined();
});

it('MUI-FA06 TC1 a view turned off keeps the line still and draws the frame in the disabled colour', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  await render(
    <MobileUiProvider>
      <Viewfinder height={TALL_VIEW} still />
    </MobileUiProvider>,
  );
  await act(async () => undefined);
  const line = StyleSheet.flatten(screen.getByTestId('viewfinder-line').props.style);
  expect(line.transform).toBeUndefined();
  expect(line.top).toBe('50%');
  const frame = StyleSheet.flatten(screen.getByTestId('viewfinder-frame').props.style);
  expect(frame.borderColor).toBe(loomtiqTheme.light.disabled);
});
