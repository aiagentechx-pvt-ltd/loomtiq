import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { KeyGlyph } from './glyphs';

it('#988 TC7 the shaft of the key runs from its ring to the top right corner, as the mockup draws it', async () => {
  await render(
    <MobileUiProvider>
      <KeyGlyph />
    </MobileUiProvider>,
  );
  const glyph = screen.toJSON();
  const parts = glyph !== null && 'children' in glyph ? glyph.children : [];
  const styles = (parts ?? []).map((part) =>
    StyleSheet.flatten(typeof part === 'string' ? {} : part.props['style']),
  );
  const shaft = styles[1];
  // The mockup's points (11.2, 10.8) and (19.5, 2.5) on its 24px grid, drawn at 22px.
  expect(shaft.width).toBeCloseTo(12.41, 1);
  const [{ translateX }, { translateY }, { rotate }] = shaft.transform;
  expect(translateX + shaft.width / 2).toBeCloseTo(14.07, 1);
  expect(translateY + shaft.height / 2).toBeCloseTo(6.1, 1);
  expect(rotate).toBe(`${-Math.PI / 4}rad`);
});
