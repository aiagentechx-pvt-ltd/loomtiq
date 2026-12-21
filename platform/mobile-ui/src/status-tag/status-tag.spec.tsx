import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { translate } from '@loomtiq/i18n';
import { loomtiqTheme } from '@loomtiq/tokens';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { StatusTag } from './status-tag';

const WORD_KEY = 'floor.home.receive';
const word = translate(WORD_KEY);

it('MUI-FA02 TC4 the tag carries its catalogue words for a screen reader, on one line, in its tone colours', async () => {
  await render(
    <MobileUiProvider>
      <StatusTag tone="amber" labelKey={WORD_KEY} />
    </MobileUiProvider>,
  );
  const text = screen.getByText(word);
  expect(text.props.accessibilityElementsHidden).toBeUndefined();
  expect(text.props.importantForAccessibility).toBeUndefined();
  expect(text.props.numberOfLines).toBe(1);
  const amber = loomtiqTheme.light.tones.amber;
  expect(StyleSheet.flatten(text.props.style)).toMatchObject({ color: amber.strong });
  const pill = StyleSheet.flatten(text.parent?.props.style);
  expect(pill).toMatchObject({ backgroundColor: amber.soft });
  expect(pill.borderWidth).toBeUndefined();
});

it('MUI-FA02 extra a neutral tag is grey: the muted fill with secondary text', async () => {
  await render(
    <MobileUiProvider>
      <StatusTag tone="neutral" labelKey={WORD_KEY} />
    </MobileUiProvider>,
  );
  const text = screen.getByText(word);
  const { muted, secondary } = loomtiqTheme.light;
  expect(StyleSheet.flatten(text.props.style)).toMatchObject({ color: secondary });
  expect(StyleSheet.flatten(text.parent?.props.style)).toMatchObject({ backgroundColor: muted });
});
