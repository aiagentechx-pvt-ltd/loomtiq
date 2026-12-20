import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { loomtiqTheme } from '@loomtiq/tokens';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { StatusTag } from './status-tag';

it('MUI-FA02 TC4 the tag carries its text for a screen reader, in its tone colours', async () => {
  await render(
    <MobileUiProvider>
      <StatusTag tone="amber" text="Flagged" />
    </MobileUiProvider>,
  );
  const word = screen.getByText('Flagged');
  expect(word.props.accessibilityElementsHidden).toBeUndefined();
  expect(word.props.importantForAccessibility).toBeUndefined();
  const amber = loomtiqTheme.light.tones.amber;
  expect(StyleSheet.flatten(word.props.style)).toMatchObject({ color: amber.strong });
  expect(StyleSheet.flatten(word.parent?.props.style)).toMatchObject({
    backgroundColor: amber.soft,
    borderColor: amber.border,
  });
});
