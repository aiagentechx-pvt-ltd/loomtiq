import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { SplitRow } from './split-row';

it('APP-FA05 a split row puts one part at the left and one at the right of the same line', async () => {
  await render(
    <MobileUiProvider>
      <SplitRow left={<Text>R-0054</Text>} right={<Text>Available</Text>} testID="split" />
    </MobileUiProvider>,
  );
  expect(screen.getByText('R-0054')).toBeTruthy();
  expect(screen.getByText('Available')).toBeTruthy();
  expect(StyleSheet.flatten(screen.getByTestId('split').props.style)).toMatchObject({
    flexDirection: 'row',
    justifyContent: 'space-between',
  });
});

it('APP-FA05 a split row with nothing at the right still draws its left part', async () => {
  await render(
    <MobileUiProvider>
      <SplitRow left={<Text>R-0054</Text>} />
    </MobileUiProvider>,
  );
  expect(screen.getByText('R-0054')).toBeTruthy();
});

it('APP-FA06 the left part shrinks so a long text wraps and the right part stays on screen', async () => {
  await render(
    <MobileUiProvider>
      <SplitRow left={<Text>A very long item name</Text>} right={<Text>Available</Text>} />
    </MobileUiProvider>,
  );
  const leftPart = screen.getByText('A very long item name').parent;
  expect(StyleSheet.flatten(leftPart?.props.style)).toMatchObject({ flexShrink: 1 });
});
