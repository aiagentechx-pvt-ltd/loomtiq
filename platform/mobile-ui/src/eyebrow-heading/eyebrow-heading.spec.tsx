import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { loomtiqTheme } from '@loomtiq/tokens';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { EyebrowHeading } from './eyebrow-heading';

it('MUI-FA07 TC2 an eyebrow heading is a capitalised secondary-colour header with its words from the catalogue', async () => {
  await render(
    <MobileUiProvider>
      <EyebrowHeading messageKey="shell.nav.menu" />
    </MobileUiProvider>,
  );
  const heading = screen.getByRole('header', { name: 'Menu' });
  const style = StyleSheet.flatten(heading.props.style);
  expect(style.fontSize).toBe(11);
  expect(style.letterSpacing).toBe(0.77);
  expect(style.textTransform).toBe('uppercase');
  expect(style.color).toBe(loomtiqTheme.light.secondary);
});
